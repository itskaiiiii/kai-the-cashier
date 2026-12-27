"""One pull-based deployment check. Installed as a fixed copy outside the checkout."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import time
from urllib.request import Request, urlopen

STATE = Path.home() / ".local/state/kai-deploy"
BACKUPS = STATE / "backups"
PENDING = STATE / "pending.json"
DEPLOYED = STATE / "deployed"
FAILED = STATE / "failed"
DOCKER = ("sudo", "-n", "docker")
COMPOSE = (*DOCKER, "compose", "--env-file", ".env", "-f", "compose.yaml")
# Keep in sync with the Dockerfile. Nothing from the working tree enters the build.
RUNTIME = ("Dockerfile", ".dockerignore", "LICENSE", "package.json", "server.mjs",
           "lib", "public", "docs/iphone.md")
INFRA = ("compose.yaml", "Caddyfile", ".env.cloud.example", "migrations")
PROBE = """
const check = async (path, status) => {
  const res = await fetch('http://127.0.0.1:4317' + path, {signal: AbortSignal.timeout(2500)})
  if (res.status !== status) process.exit(1)
}
await check('/', 200)
await check('/api/ledger', 401)
"""


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def output(*args, timeout=60):
    return subprocess.check_output(args, text=True, timeout=timeout).strip()


def run(*args, **kwargs):
    subprocess.run(args, check=True, **kwargs)


def write(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(value + "\n")
    tmp.replace(path)


def checkout():
    require(output("git", "branch", "--show-current") == "main", "请切换到 main 分支")
    require(not output("git", "status", "--porcelain", "--untracked-files=no"), "工作区有本地修改，请先处理")
    origin = output("git", "remote", "get-url", "origin")
    match = re.fullmatch(r"https://github\.com/([\w.-]+/[\w.-]+?)(?:\.git)?/?", origin)
    require(match, "origin 需要使用公开 GitHub 仓库的 HTTPS 地址")
    return match.group(1)


def latest(repo):
    run("git", "fetch", "--quiet", "--no-tags", f"https://github.com/{repo}.git",
        "refs/heads/main:refs/remotes/origin/main", timeout=60)
    return output("git", "rev-parse", "--verify", "refs/remotes/origin/main^{commit}")


def ci_passed(repo, sha):
    url = (f"https://api.github.com/repos/{repo}/actions/workflows/ci.yml/runs"
           f"?branch=main&event=push&head_sha={sha}&per_page=1")
    with urlopen(Request(url, headers={"User-Agent": "Kai-Deploy"}), timeout=15) as response:
        runs = json.load(response)["workflow_runs"]
    if not runs:
        return False
    job = runs[0]
    return (job["event"] == "push" and job["head_branch"] == "main"
            and job["head_sha"] == sha and job["path"] == ".github/workflows/ci.yml"
            and job["head_repository"]["full_name"].lower() == repo.lower()
            and job["status"] == "completed" and job["conclusion"] == "success")


def running():
    cid = output(*COMPOSE, "ps", "-q", "kai")
    require(re.fullmatch("[0-9a-f]{12,64}", cid), "未找到正在运行的 Kai，请检查原项目目录和服务")
    # Query only the required fields. The container environment includes secrets.
    fmt = ('{{.Image}} {{.Config.Image}} {{index .Config.Labels "com.docker.compose.project"}} '
           '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}} '
           '{{index .Config.Labels "com.docker.compose.project.working_dir"}}')
    image, tag, project, volume, root = output(*DOCKER, "inspect", "-f", fmt, cid).split(maxsplit=4)
    require(Path(root).resolve() == Path.cwd(), "请在原 Compose 部署目录执行")
    name = project + "-kai"
    require(tag in (name, name + ":latest") and volume == project + "_kai_data",
            "仅支持原版 Compose 的 Kai 镜像及命名卷，请检查部署配置")
    return {"cid": cid, "image": image, "name": name, "volume": volume}


def healthy(cid):
    for _ in range(10):
        probe = subprocess.run([*DOCKER, "exec", cid, "node", "--input-type=module", "-e", PROBE],
                               timeout=12, stderr=subprocess.DEVNULL)
        if probe.returncode == 0:
            return
        time.sleep(1)
    raise RuntimeError("Kai 首页或账本登录检查失败")


def build(sha, name):
    # Build from this tested Git object only. In particular, never upload .env or local data.
    archive = subprocess.check_output(["git", "archive", sha, "--", *RUNTIME])
    run(*DOCKER, "build", "-t", name + ":candidate", "-", input=archive, timeout=900)
    return output(*DOCKER, "image", "inspect", "-f", "{{.Id}}", name + ":candidate")


def backup(cid, sha):
    pending = BACKUPS / "snapshot.part"
    target = BACKUPS / f"kai-{time.time_ns()}-{sha[:12]}.tar"
    try:
        with pending.open("wb") as stream:
            run(*DOCKER, "cp", cid + ":/data/.", "-", stdout=stream, timeout=300)
            stream.flush()
            os.fsync(stream.fileno())
        with tarfile.open(pending, "r:") as archive:
            require(any(m.isfile() and m.name.removeprefix("./") == "kai.sqlite" and m.size > 0
                        for m in archive), "备份缺少非空的 kai.sqlite")
        pending.replace(target)
    finally:
        pending.unlink(missing_ok=True)
    print("备份完成", target)
    snapshots = sorted(p for p in BACKUPS.iterdir() if re.fullmatch(r"kai-\d+-[a-f0-9]{12}\.tar", p.name))
    for old in snapshots[:-7]:
        old.unlink()


def activate(previous, image):
    run(*DOCKER, "tag", image, previous["name"] + ":latest")
    run(*COMPOSE, "up", "-d", "--no-deps", "--no-build", "--pull", "never", "--force-recreate", "kai",
        timeout=150)
    current = running()
    require(current["image"] == image and current["volume"] == previous["volume"],
            "新容器的镜像或数据卷与预期不符")
    healthy(current["cid"])


def recover():
    # Also runs on the next timer tick if the host rebooted between stop and confirmation.
    pending = json.loads(PENDING.read_text())
    previous = pending["previous"]
    config = json.loads(output(*COMPOSE, "config", "--format", "json"))
    require(config["name"] + "-kai" == previous["name"] and
            config["volumes"]["kai_data"]["name"] == previous["volume"],
            "项目或数据卷已变动，请检查后恢复")
    run(*DOCKER, "volume", "inspect", "-f", "{{.Name}}", previous["volume"])
    print("恢复上个版本，保留当前数据卷", previous["image"])
    # On backup failure the original container still exists. Restart it in place,
    # including when there is not enough disk space to create another container.
    if output(*COMPOSE, "ps", "-a", "-q", "kai") == previous["cid"]:
        run(*DOCKER, "start", previous["cid"], timeout=60)
        healthy(previous["cid"])
        run(*DOCKER, "tag", previous["image"], previous["name"] + ":latest")
    else:
        activate(previous, previous["image"])
    write(FAILED, pending["sha"])
    if pending["deployed"]:
        write(DEPLOYED, pending["deployed"])
    else:
        DEPLOYED.unlink(missing_ok=True)
    PENDING.unlink()
    print("已恢复并验证上个版本，请检查失败原因后重试")


def deploy(repo, sha, previous, deployed):
    print("构建通过测试的版本", sha)
    image = build(sha, previous["name"])
    # A newer push during the build must go through its own CI check.
    if latest(repo) != sha:
        print("main 已更新，等待下次检查")
        return
    require(checkout() == repo and running() == previous, "构建期间部署环境发生变化")
    run(*DOCKER, "tag", previous["image"], previous["name"] + ":rollback")
    write(PENDING, json.dumps({"previous": previous, "sha": sha, "deployed": deployed}))
    try:
        run(*DOCKER, "stop", "--time", "45", previous["cid"], timeout=75)
        backup(previous["cid"], sha)
        activate(previous, image)
        fast_forward(sha)
        write(DEPLOYED, sha)
        FAILED.unlink(missing_ok=True)
        PENDING.unlink()
    except BaseException:
        recover()
        raise
    print("部署成功", sha)


def fast_forward(sha):
    run("git", "merge", "--ff-only", "--no-overwrite-ignore", "--quiet", sha)


def check(preflight):
    require(Path(".env").is_file() and Path("compose.yaml").is_file(), "请在原部署目录运行")
    if PENDING.exists():
        require(not preflight, "有未完成的部署，请先运行已安装的部署服务恢复上个版本")
        recover()
        return
    repo = checkout()
    if preflight:
        run(*COMPOSE, "config", "--quiet")
        healthy(running()["cid"])
        print("已确认原服务与账本登录正常，部署来源", repo, "main")
        return

    sha = latest(repo)
    before = output("git", "rev-parse", "HEAD")
    deployed = DEPLOYED.read_text().strip() if DEPLOYED.exists() else None
    if deployed == sha and before == sha:
        return
    require(not FAILED.exists() or FAILED.read_text().strip() != sha,
            "该版本曾启动失败，已暂停重试。请推送修复或按 README 手动重试")
    run("git", "merge-base", "--is-ancestor", before, sha)
    if not ci_passed(repo, sha):
        print(sha, "尚未通过 main 推送测试，保留当前服务")
        return
    require(not output("git", "ls-tree", "--name-only", sha, "--", ".env", "data"),
            "目标提交包含受保护的本地文件")
    require(not output("git", "diff", "--name-only", before, sha, "--", *INFRA)
            and not output("git", "log", "--format=%H", "--fixed-strings", "--grep=[manual-deploy]",
                           f"{before}..{sha}"),
            "部署配置、数据库迁移或人工发布标记需要检查，请暂停自动更新并手动升级")
    if deployed:
        run("git", "merge-base", "--is-ancestor", deployed, sha)
        if not output("git", "diff", "--name-only", deployed, sha, "--", *RUNTIME):
            fast_forward(sha)
            write(DEPLOYED, sha)
            print("运行文件无变化，跳过重建", sha)
            return
    previous = running()
    healthy(previous["cid"])
    deploy(repo, sha, previous, deployed)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="只检查部署条件")
    args = parser.parse_args()
    os.umask(0o077)
    os.environ["GIT_TERMINAL_PROMPT"] = "0"
    BACKUPS.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (STATE / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        check(args.check)


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, ValueError, KeyError, OSError, subprocess.SubprocessError, tarfile.TarError) as error:
        sys.exit(f"Kai · {error}")
