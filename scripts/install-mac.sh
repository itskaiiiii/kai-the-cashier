#!/bin/bash
# Native macOS installation keeps Apple Vision available to Kai.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."

fail() { echo "Kai · $*" >&2; exit 1; }
usage="用法：./scripts/install-mac.sh [--local | --tailscale]"
[[ $# -le 1 ]] || fail "$usage"
case "${1:---local}" in
  --local) mode=local ;;
  --tailscale) mode=tailscale ;;
  -h|--help)
    echo "$usage"
    echo "默认仅启动本机服务。--tailscale 同时在你的 Tailscale 私有网络内启用 HTTPS。"
    echo "重复执行会保留已有 .env 和数据，--local 不会移除之前的共享设置。"
    exit 0 ;;
  *) fail "$usage" ;;
esac

[[ "$(uname -s)" == Darwin ]] || fail "请在 macOS 上运行。Linux 请使用云端部署说明。"
command -v node >/dev/null && command -v npm >/dev/null || fail "请安装 Node.js 24.2+ 和 npm。"
node -e 'const [major, minor] = process.versions.node.split(".").map(Number)
  process.exit(major > 24 || (major === 24 && minor >= 2) ? 0 : 1)' || fail "请升级到 Node.js 24.2+。"

ts=""
if [[ "$mode" == tailscale ]]; then
  ts=$(command -v tailscale || true)
  if [[ -z "$ts" ]]; then ts=/Applications/Tailscale.app/Contents/MacOS/Tailscale; fi
  [[ -x "$ts" ]] || fail "请安装并登录 Tailscale，或用 --local 在本机运行。"
  "$ts" status --json | node -e '
    try { if (JSON.parse(require("node:fs").readFileSync(0, "utf8")).BackendState === "Running") process.exit(0) }
    catch {}
    process.exit(1)
  ' || fail "请先登录并连接 Tailscale。"
fi

# Parse .env as data with Node's own parser. Never source it as a shell script.
port=$(node --input-type=module <<'NODE'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { parseEnv } from 'node:util'

function fail(message) {
  console.error('Kai · ' + message)
  process.exit(1)
}

if (!existsSync('.env')) {
  const defaults = readFileSync('.env.example', 'utf8')
  const config = defaults.replace(/^KAI_PASSWORD=$/m, 'KAI_PASSWORD=' + randomBytes(24).toString('base64url'))
  writeFileSync('.env', config, { flag: 'wx', mode: 0o600 })
  console.error('已创建仅本人可读写的 .env。请在本机用文本编辑器查看 KAI_PASSWORD。')
}

const env = { ...parseEnv(readFileSync('.env', 'utf8')), ...process.env }
const useAI = Boolean(env.OPENAI_API_KEY?.trim())
if ((env.HOST || '127.0.0.1') !== '127.0.0.1') fail('Mac 安装要求 HOST=127.0.0.1，请检查 .env 和终端环境。')
if ((env.KAI_PASSWORD || '').trim().length < 12) fail('请在 .env 中设置至少 12 个字符的 KAI_PASSWORD。')
const port = Number(env.PORT || 4317)
if (!Number.isInteger(port) || port < 1 || port > 65535) fail('请检查 PORT，范围为 1–65535。')

// Never point Serve at a port already occupied by a different local process.
const probe = createServer()
probe.on('error', () => fail('无法监听本机端口 ' + port + '，请先停止旧服务或调整 PORT。'))
probe.listen(port, '127.0.0.1', () => probe.close())
console.error(useAI ? '识别模式为 OpenAI，图片和输入文字会发送至 OpenAI。' : '识别模式为 Mac 本机 Apple Vision。')
if (!useAI) {
  const { spawnSync } = await import('node:child_process')
  if (spawnSync('xcode-select', ['-p']).status !== 0) fail('本机识别需要 Xcode 命令行工具，请运行 xcode-select --install。')
}
console.log(port)
NODE
)

if [[ "$mode" == tailscale ]]; then
  # Do not replace another application's route or inherit a public Funnel.
  state=$("$ts" serve status --json | node -e '
    let config
    try { config = JSON.parse(require("node:fs").readFileSync(0, "utf8")) ?? {} } catch { process.exit(1) }
    if (typeof config !== "object" || Array.isArray(config)) process.exit(1)
    const web = Object.entries(config.Web || {})
    const target = "http://127.0.0.1:" + process.argv[1]
    if (Object.keys(config).length === 0) console.log("new")
    else if (config.TCP?.[443]?.HTTPS && web.length === 1 &&
             web[0][0].endsWith(":443") &&
             web[0][1].Handlers?.["/"]?.Proxy?.replace(/\/$/, "") === target &&
             !Object.values(config.AllowFunnel || {}).some(Boolean) &&
             !Object.keys(config.Foreground || {}).length) console.log("existing")
    else process.exit(1)
  ' "$port") || fail "无法安全配置 Tailscale。请检查登录状态及 tailscale serve status，已有设置未修改。"
  if [[ "$state" == new ]]; then
    "$ts" serve --bg "$port" || fail "请确认 Tailscale 已连接，并按提示启用 HTTPS。"
  else
    "$ts" serve status
  fi
  echo "停止 Kai 后共享设置仍保留。关闭共享请运行 \"$ts\" serve --bg $port off"
fi

echo "按 Control+C 停止 Kai。下次可在项目目录运行 npm start。"
exec npm start
