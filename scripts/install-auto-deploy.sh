#!/bin/bash
# Run from the same Linux account and checkout as the existing Compose stack.
set -euo pipefail
umask 077
fail() { echo "Kai · $*" >&2; exit 1; }

[[ $# == 0 ]] || fail "请直接运行 bash scripts/install-auto-deploy.sh，无需额外参数。"
[[ $(uname -s) == Linux && -x /usr/bin/python3 ]] || fail "请在有 Python 3 的 Linux 服务器上安装。"
[[ $(id -u) != 0 ]] || fail "请用原部署用户运行安装脚本，不要在命令前加 sudo。"
systemctl show --property=Version --value >/dev/null || fail "需要正在运行的 systemd。"
cd -P -- "$(dirname -- "$0")/.."
user=$(id -un)
# These values become literal systemd directives. Reject specifiers, whitespace and escapes.
[[ $user =~ ^[a-zA-Z_][a-zA-Z0-9_-]*$ && $PWD =~ ^/[a-zA-Z0-9._/-]+$ ]] ||
  fail "用户名和项目路径仅支持英文字母、数字、点、下划线和短横线。"

/usr/bin/python3 -I -B scripts/auto-deploy.py --check

lib=/usr/local/lib/kai
units=/etc/systemd/system
marker="# Managed by Kai auto-deploy for $user in $PWD"
[[ ! -L $lib && ( ! -e $lib || -f $lib/auto-deploy.py ) ]] || fail "$lib 已被其他程序占用。"
for path in "$lib/auto-deploy.py" "$units/kai-deploy.service" "$units/kai-deploy.timer"; do
  [[ ! -L $path ]] || fail "$path 是符号链接，已停止安装。"
  if [[ -e $path ]]; then
    [[ -f $path && $(head -n 1 "$path") == "$marker" ]] || fail "$path 属于其他安装或项目。"
  elif [[ $path == "$units/"* ]] && systemctl cat "${path##*/}" >/dev/null 2>&1; then
    fail "其他位置已有同名服务 ${path##*/}。"
  fi
done

tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
# Keep a fixed copy outside the checkout. Updating main must not replace the host updater.
{ echo "$marker"; cat scripts/auto-deploy.py; } > "$tmp/auto-deploy.py"
cat > "$tmp/kai-deploy.service" <<UNIT
$marker
[Unit]
Description=Deploy tested Kai releases
Wants=network-online.target
After=network-online.target docker.service

[Service]
Type=oneshot
User=$user
WorkingDirectory=$PWD
UMask=0077
ExecStart=/usr/bin/python3 -I -B -u $lib/auto-deploy.py
TimeoutStartSec=40min
TimeoutStopSec=2min
UNIT

cat > "$tmp/kai-deploy.timer" <<UNIT
$marker
[Unit]
Description=Check for tested Kai releases every two minutes

[Timer]
OnActiveSec=15s
OnUnitInactiveSec=2min
AccuracySec=5s

[Install]
WantedBy=timers.target
UNIT

sudo install -d -m 0755 "$lib"
sudo install -m 0644 "$tmp/auto-deploy.py" "$lib/"
sudo install -m 0644 "$tmp/kai-deploy.service" "$tmp/kai-deploy.timer" "$units/"
sudo systemctl daemon-reload
sudo systemctl enable --now kai-deploy.timer
echo "已启用自动部署，首次检查约在 15 秒后，之后每次检查结束约 2 分钟再运行。"
echo "查看日志请运行 sudo journalctl -u kai-deploy.service -n 50 --no-pager"
