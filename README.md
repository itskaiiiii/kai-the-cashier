# Kai · 我的账本

给自己用的多币种收据账本。用 iPhone 分享账单照片、订单确认邮件截图，或输入「咖啡 35 元」。Kai 识别成功后直接入账，金额、币种、分类和支付状态都能事后修改。账本和设置保存在你部署的机器上。只有待核对的账单会暂存图片，确认保存后自动删除。

[云端部署](#cloud) · [自动部署](#auto-deploy) · [Mac + Tailscale](#mac) · [iPhone 快捷指令](docs/iphone.md) · [验证入账](#verify) · [更新与备份](#maintenance) · [常见问题](#faq)

## 选择部署方式

| | 云端 · Docker Compose + Caddy | Mac 原生 · Tailscale Serve |
| --- | --- | --- |
| 适合 | 关掉电脑后仍能随时记账 | 让账本和图片留在自己的 Mac |
| 准备 | 一台 Linux 云主机、一个可解析到主机的域名 | 一台保持唤醒的 Mac，手机和 Mac 加入同一 Tailscale 网络 |
| 手机访问 | 打开自己的 HTTPS 域名 | 打开 Serve 给出的私网 HTTPS 地址 |
| 不填 OpenAI 密钥 | 手填、文字解析 | 手填、文字解析、Apple Vision 图片识别 |
| 填入 OpenAI 密钥 | 图片和文字交给 OpenAI 识别 | 图片和文字交给 OpenAI 识别，跳过本机 OCR |
| 账本位置 | Docker 命名卷 `kai_data`，容器内 `/data` | 默认在项目的 `data/` 目录 |

**一个实例管理一本账。** 手机和电脑访问同一实例就能看到同一份记录。分别部署两套会生成两本独立的账，不会自动同步。每个实例只有一个账本密码，不提供多用户隔离。

<a id="cloud"></a>

## 方案一 · 云端部署

以下步骤适用于 GCP Compute Engine、AWS Lightsail 或其他带持久磁盘的 Linux 虚拟机。每台主机跑一份 Kai 和一个 Caddy。无需在主机安装 Node.js 或数据库。以下命令在云主机上执行。

### 1. 准备网络和 Docker

1. 为主机分配稳定的公网地址。在现有 DNS 服务商添加一条 A 记录，如 `kai.example.com` 指向主机的 IPv4。只在 IPv6 也能连通这台主机时添加 AAAA 记录。
2. 在云防火墙和系统防火墙允许外部访问 **TCP 80 和 443**，管理端口仅限自己的管理网络。确保 80 和 443 没有被其他服务占用。无需开放 4317，Kai 只在容器网络中监听该端口。
3. 安装 Git、[Docker Engine](https://docs.docker.com/engine/install/) 和 [Docker Compose 插件](https://docs.docker.com/compose/install/linux/)。确认当前账号可以运行以下命令。

```sh
docker version
docker compose version
git clone https://github.com/itskaiiiii/kai-the-cashier.git
cd kai-the-cashier
```

[Caddy 自动 HTTPS](https://caddyserver.com/docs/automatic-https) 会申请、续签证书并把 HTTP 重定向到 HTTPS。使用域名根路径，如 `https://kai.example.com/`。如果已有反向代理，避免两个代理争用端口，转发时要保留原始 `Host`、`Authorization` 和正确的 `X-Forwarded-Proto`。

### 2. 配置云端实例

在项目根目录创建仅本人可读写的配置。已有 `.env` 时直接编辑，下面的命令会保留现有文件。

```sh
test -e .env || install -m 600 .env.cloud.example .env
chmod 600 .env
nano .env
```

使用你熟悉的编辑器即可。按 [云端模板](.env.cloud.example) 填写以下变量。

| 变量 | 说明 |
| --- | --- |
| `KAI_DOMAIN` | 必填。仅填域名，如 `kai.example.com`，不要带协议、端口或路径 |
| `KAI_PASSWORD` | 必填。用密码管理器生成至少 12 个字符的独立随机密码，建议 24 字符以上 |
| `TZ` | 账本所在时区，如 `America/Los_Angeles` 或 `Asia/Shanghai`。默认 `UTC`，会影响缺失日期时的「今天」 |
| `OPENAI_API_KEY` | Linux 照片和截图自动识别需要填写。只用文字或手动记账时可留空 |
| `OPENAI_MODEL` | 默认 `gpt-5.4-mini`。自选模型需支持图片输入及结构化输出 |

如果值含 `$`、空格或 `#`，可在 `.env` 中用单引号包住整个值。终端已导出的同名变量优先于文件，尤其要检查是否设置过 `OPENAI_API_KEY`。[Compose 变量规则](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/)

### 3. 构建、启动与检查

```sh
docker compose config --quiet
docker compose build --build-arg KAI_COMMIT="$(git rev-parse HEAD)" kai
docker compose up -d
docker compose ps
docker compose logs --tail=50 kai caddy
```

`config --quiet` 校验配置时不会打印展开后的密码和密钥。域名和密码不能为空，密码长度由 Kai 启动时检查。首次构建需要下载基础镜像，证书签发也可能需要一点时间。

两个服务都正常运行后，在手机或电脑打开自己的 HTTPS 地址，用 `KAI_PASSWORD` 登录，继续[验证入账](#verify)。通过浏览器登录后才能获取快捷指令令牌。公网域名上的登录界面对互联网可见，请妥善保管密码。

- 修改 `.env` 后执行 `docker compose up -d` 让新配置生效。只执行 `restart` 不会重新加载容器环境变量。
- 需要停机时执行 `docker compose stop`，再次启动用 `docker compose up -d`。两个服务都配置了 `unless-stopped`。
- 账本、证书及 Caddy 配置分别保存在 `kai_data`、`caddy_data`、`caddy_config` 命名卷中。实际卷名通常带 Compose 项目前缀。保留项目目录名和项目名，避免误连到新的空卷。**不要运行 `docker compose down -v`，它会删除这些卷。** [Docker 数据卷说明](https://docs.docker.com/engine/storage/volumes/)

<a id="auto-deploy"></a>

## 可选 · 推送到 GitHub 后自动更新云端

适合已经按上面步骤运行 Kai 的 Ubuntu 服务器，包括 AWS Lightsail。**只需在服务器安装一次**。此后推送或合并到 `main`，GitHub Actions 自动运行测试，服务器约每两分钟检查一次。测试通过后，服务器自行备份并更新 Kai。单独使用 Mac 或希望手动升级时，跳过这一节。

### 启用前检查

- 使用自己信任的公开 GitHub 仓库，`origin` 指向它的 HTTPS 地址，服务器检出 `main`。如需控制上线时机，请用自己的 fork，启用 Actions，并在自己的 `main` 推送一次。直接跟踪上游仓库会自动接受上游通过测试的更新。
- 请限制谁能写入 `main`，并审核代码、Dockerfile 和工作流变更。能把代码合入该分支的人可以改变线上程序，程序能够访问账本和 API 密钥。建议开启分支保护。无需向 GitHub 上传生产密钥、安装自托管运行器或放宽 SSH 防火墙。
- 使用原部署用户、目录、`.env` 和默认 Compose 项目及命名卷。需要 systemd、Git、Python 3.9+ 和 Docker Compose v2。定时服务以该用户运行，需要该用户能免交互执行 `sudo -n docker`。Docker 管理权限等同于主机管理员权限，请只在受信任的账号上启用。
- 服务器需能主动访问 GitHub、GitHub API 及 Docker 镜像源。第一次启用前，建议另存一份[异机备份](#maintenance)。确保磁盘有空间存放镜像、构建缓存和多份完整数据备份。

### 一次性安装

连接服务器 SSH，进入原项目目录。若不确定位置，先运行 `sudo docker compose ls`，查看 `CONFIG FILES` 列。下文假设项目在 `~/kai-the-cashier`。

```sh
cd ~/kai-the-cashier
git status -sb
git remote get-url origin
sudo docker compose ps
```

确认在 `main`、没有未提交修改、远端仓库正确且原来的 `kai`、`caddy` 均在运行。执行下列命令，安装脚本本身用普通用户运行。

```sh
git pull --ff-only origin main && bash scripts/install-auto-deploy.sh
```

安装器会检查当前服务，再将部署程序的固定副本安装到 `/usr/local/lib/kai/auto-deploy.py`，向 `/etc/systemd/system/` 写入 `kai-deploy.service` 和 `kai-deploy.timer` 并启动定时器。重复执行可更新同一目录的安装。服务器上的部署程序和定时器只在手动重跑安装器时更新。

约 15 秒后首次检查。**首次即使刚拉过代码，也会为通过测试的提交构建并部署一次**，以免旧容器仍运行旧版代码。备份和切换时会短暂中断记账，之后需要重新登录网页。已有快捷指令令牌随数据卷保留。

```sh
sudo systemctl list-timers kai-deploy.timer
sudo journalctl -u kai-deploy.service -n 50 --no-pager
sudo docker compose ps
```

先在仓库的 Actions → Kai CI 查看测试结果。服务器日志中的「部署成功」和提交号表示已经上线。若显示「尚未通过」，可等下次检查。`kai-deploy.service` 是一次性任务，执行结束后显示 `inactive` 属正常现象，应确认 `kai-deploy.timer` 仍在运行。

在手机或电脑刷新网页并登录，打开「设置」，底部显示 Kai 版本号、运行代码的提交号前 7 位和更新时间。时间按设备时区显示，记录这个账本切换到当前提交的时间。同版本重启或仅更新文档、跳过镜像重建时，时间和提交号都保持不变。

自动部署通过 `git archive` 把提交号写入镜像，无需调整定时器。手动构建时，上面的 `KAI_COMMIT` 参数传入当前检出的提交号。Mac 原生运行在启动时读取 Git 提交号。无法确定提交号时只显示版本号。

### 哪些改动会部署

1. [Kai CI](.github/workflows/ci.yml) 在 GitHub 托管的 Ubuntu 上运行 Node.js 24 测试和隔离的 Compose 测试。只认可同一仓库 `main` 上 `push` 事件、指定工作流和**同一提交号**的成功结果。PR、手动运行、其他分支、失败或无法查询的测试都不会触发发布。查询使用[公开工作流接口](https://docs.github.com/en/rest/actions/workflow-runs#list-workflow-runs-for-a-workflow)。
2. 每轮检查结束约两分钟后再检查。只取最新版本，构建时若 `main` 已前进，会等待新提交通过检查。仅修改 README、测试等非运行文件时，快进服务器上的 Git 代码，跳过容器重建。`docs/iphone.md` 会由网页直接提供，属于运行文件。
3. 旧容器继续提供服务，服务器从已验证的 Git 提交构建镜像。随后只暂停 `kai`，备份完整 `/data` 并检查非空 `kai.sqlite`。备份失败会尝试重新启动原容器。更新沿用原命名卷和 `.env`，不重启 Caddy。
4. 新容器必须使用预期镜像和原数据卷，且容器内首页返回 200、未登录访问账本返回 401。启动或检查失败时尝试恢复旧镜像并重新验证，避免反复发布同一失败版本。中途断电时，下次检查会优先处理未完成的切换。

**回滚只切换应用镜像，不覆盖数据库。** 修改 `compose.yaml`、`Caddyfile`、`.env.cloud.example`、`migrations/` 或提交说明中带有 `[manual-deploy]` 时，自动部署暂停在该版本之前。不能自动推断任意程序修改是否兼容旧数据库。涉及不兼容的结构变更时，在合入 `main` 的提交说明中加上该标记，暂停定时器，备份后按迁移说明手动更新并验证，再恢复定时器。

### 维护和恢复

```sh
# 暂停后续检查。正在运行的部署会继续，待结束后再手动更改项目。
sudo systemctl disable --now kai-deploy.timer
sudo systemctl is-active kai-deploy.service

# 恢复定时检查
sudo systemctl enable --now kai-deploy.timer

# 立即执行一次检查，仍需对应的 push 测试通过
sudo systemctl start kai-deploy.service
sudo journalctl -u kai-deploy.service -n 50 --no-pager
```

- CI 失败时修复代码后推送，或在 GitHub 重新运行原来的 push 工作流。部署回滚后先查看日志，一般推送修复即可。若已排除磁盘空间等临时故障，想重试相同版本，可执行 `mv ~/.local/state/kai-deploy/failed ~/.local/state/kai-deploy/last-failure` 后重新启动 `kai-deploy.service`。若恢复旧镜像也失败，先检查 Docker、磁盘、原数据卷和日志，保留 `pending.json`。
- 备份位于部署用户的 `~/.local/state/kai-deploy/backups/`，只轮换自动生成的归档，保留最近 7 份。归档包含账单、备份时仍在账本里的图片、设置和快捷指令令牌，不含 `.env`。这些备份和线上账本在同一台机器上，请定期加密复制到其他位置。需要恢复时，将可信的 `.tar` 解压到**新的空目录**，确认有 `kai.sqlite` 后按[恢复到新实例](#maintenance)操作。
- 若要彻底停用，禁用定时器后即可恢复[手动更新](#maintenance)。请勿删除数据卷。

<a id="mac"></a>

## 方案二 · Mac 原生部署 + Tailscale

Kai 在 macOS 上使用原生 Node.js 运行，可以直接调用 Apple Vision。Tailscale Serve 将 Mac 本机的网页通过 HTTPS 提供给私网里获准访问的设备。无需购买域名，也无需在路由器上转发端口。Mac 上的 Linux 容器无法直接使用 Apple Vision。

### 1. 准备 Mac 和手机

1. 安装 [Node.js](https://nodejs.org/en/download) 24.2 或更高版本和 npm，推荐 Node 24 LTS。项目没有第三方运行依赖，无需执行 `npm install`。
2. 本机图片识别需要 Xcode 命令行工具。运行 `xcode-select -p` 检查，未安装时运行 `xcode-select --install` 并等待安装完成。首次识别会把 `native/ocr.m` 编译到本机 `.cache/`。
3. 在 [Mac](https://tailscale.com/download/mac) 和 [iPhone](https://tailscale.com/download/ios) 安装并连接 Tailscale，确认两台设备在同一私有网络，访问规则允许手机访问 Mac 的 HTTPS 端口。只在本机试用可以跳过这一步。

```sh
node --version
npm --version
git clone https://github.com/itskaiiiii/kai-the-cashier.git
cd kai-the-cashier
```

已有项目时直接进入原目录。先停止这个项目之前运行的 `npm start` 或 `npm run dev`，避免占用同一端口。

### 2. 配置私网访问并启动

```sh
./scripts/install-mac.sh --tailscale
```

安装脚本会检查依赖、Tailscale 连接和本机端口，首次运行从 [Mac 模板](.env.example) 创建权限为 `600` 的 `.env`，生成随机密码。已有 `.env` 会保留，请确保密码至少 12 个字符。可在另一个终端用 `open -t .env` 查看 `KAI_PASSWORD`。不要把这个文件发给别人。

脚本会检查现有 Serve 设置，为空时运行 `tailscale serve --bg 4317`，已指向同一地址时复用。遇到冲突的路由或公开 Funnel 配置会停止。首次启用 HTTPS 时按 Tailscale 的提示完成授权。**只使用 Serve，无需开启面向公网的 Funnel。** [Serve 工作方式与访问范围](https://tailscale.com/docs/features/tailscale-serve)

启动后保留这个终端窗口。用 iPhone Safari 打开终端输出的完整 HTTPS 地址，如 `https://my-mac.example.ts.net`。不要在手机上输入 `localhost`，它指向手机自己。Mac 本机还可以打开 [http://127.0.0.1:4317](http://127.0.0.1:4317)。

### 3. 只在本机试用，或调整配置

仅本机使用时运行下面的命令，无需安装 Tailscale。以后要连接手机，停止服务再运行上一节的 `--tailscale` 命令。

```sh
./scripts/install-mac.sh --local
```

| 变量 | Mac 默认设置 |
| --- | --- |
| `HOST` | 保持 `127.0.0.1`。由 Serve 转发私网流量，安装脚本拒绝非回环地址 |
| `PORT` | 默认 `4317`。修改前先关闭旧端口的 Serve 共享 |
| `KAI_DATA_DIR` | 默认 `./data`。已有数据时更改路径前请先停机并迁移整个目录 |
| `KAI_PASSWORD` | 脚本首次运行时生成。使用已有配置时需自行填写 |
| `OPENAI_API_KEY` | 默认留空。若想全部在 Mac 处理，确认终端也没有导出此变量 |
| `OPENAI_MODEL`、`TZ` | 默认模型与云端相同。未设置 `TZ` 时使用 Mac 系统时区 |

### 4. 停止、重启与取消共享

- 按 **Control+C** 停止 Kai。下次从项目根目录运行 `npm start`，或重新运行安装脚本。修改 `.env` 后要重启。
- `--bg` 让 Tailscale 记住共享设置。Kai 自身仍在前台运行，重启 Mac 后需重新启动 Kai。Mac 休眠、断网或停止服务时，手机无法提交账单。
- **停止 Kai 或使用 `--local` 不会撤销已启用的 Serve 规则。** 不再需要共享时，确认规则对应 Kai 后执行下方命令，避免之后在同一端口运行的其他服务被共享。自定义端口时替换 `4317`。

```sh
tailscale serve status
tailscale serve --bg 4317 off
```

若终端找不到 `tailscale`，可以用 `/Applications/Tailscale.app/Contents/MacOS/Tailscale` 替代命令名。安装脚本会自动检查这个位置。[Serve 命令说明](https://tailscale.com/docs/reference/tailscale-cli/serve)

<a id="verify"></a>

## 验证入账和 iPhone 连接

1. 先在浏览器登录，打开「设置」选择本位币并检查「识别方式」。首次看到的是示例数据，可点「示例数据 ×」关闭。记入第一笔后，示例会自动隐藏。
2. 选择「文字记账」，输入 `咖啡 35 元`。这条文字没有提供日期，Kai 会先按今天入账，并提示「日期待核对」。点开记录，确认日期并保存，提示就会消失。
3. 启用了 Apple Vision 或 OpenAI 时，下载[虚构的双语小票](test/fixtures/ocr.png)并上传。在首页「最近入账」核对商户 Kai Coffee 和实付 USD 12.34。小票日期为 2026-12-27，如果测试时还没到这一天，Kai 会暂用当天日期并提示核对。测试后可删除这两笔。
4. 在 iPhone Safari 打开同一 HTTPS 地址并登录。可以从分享菜单选择「添加到主屏幕」。需要从相册、相机或邮件分享时，按 [iPhone 快捷指令与邮件自动化](docs/iphone.md) 安装模板或手动搭建。

快捷指令只需要两项信息。提交成功后，通知中会显示交易日期、金额、币种和已有的备注。发现错误可在网页中修改。

| 快捷指令输入 | 云端示例 | Mac + Tailscale 示例 |
| --- | --- | --- |
| 完整地址 | `https://kai.example.com/api/capture` | `https://my-mac.example.ts.net/api/capture` |
| 专用令牌 | 在对应账本的「设置 → iPhone 快捷指令 → 显示令牌」中复制 | 同左 |

请换成你自己的地址。令牌只允许提交账单，不能浏览账本。不要向快捷指令填入登录密码、OpenAI 密钥或额外的 `Bearer ` 前缀，也不要分享填好令牌的快捷指令。

## 识别、隐私与统计

- **本机处理**。不配置 API 密钥时，Mac 用 Apple Vision 读取中英文，再用本地规则提取交易信息。Linux 可解析文字。没有明确金额时会提示手填。有金额但部分字段不确定时，记录会标记「待核对」。
- **云端识别**。配置密钥并重启后，提交识别的图片和文字会发送给 [OpenAI Responses API](https://developers.openai.com/api/docs/quickstart)，费用计入对应 API 账户。请求设置 `store: false`，文字会尽量遮挡长串卡号，**照片不会自动打码**。请先裁掉敏感内容。识别失败不会自动改用本地规则猜测金额。
- **图片保留**。无需核对的图片不会写入账本。识别结果不确定、日期待核对或可能重复时，Kai 暂存图片供你对照。「待支付」本身不会触发留图。点「确认并保存」成功后，账单保留，图片删除。只查看、取消或校验失败都会保留图片。识别失败时，网页可临时显示原图供手填，手动保存只提交账单字段。需要报销或留档的凭证请自行保存。
- **最近入账**。首页按录入时间从新到旧列出最近 6 笔，涵盖所有月份，保留币种筛选。每行显示交易日期。比如 12 月补录的 8 月小票会排到前面，支出仍计入 8 月。点「按月查看」进入所选月份的明细。
- **日期待核对**。识别时优先使用交易或付款日期。只有邮件发送日期等间接线索时，暂用推断日期。日期缺失、无效或在未来时，暂用账本所在时区的当天。两种情况都会标记「日期待核对」，沿用原有支付状态。点开账单核对并保存即可清除标记，也可以在「账单」里按「待核对」筛选。更新服务不会重新识别旧账单。
- **修改与去重**。可以改商户、金额、原币、日期、类型、分类、状态、卡号尾号和备注。账单保留图片指纹，即使原图已删除，重传完全相同的图片也只会返回已有账单。同一服务器日期的相同文字会去重。相似记录仍会入账并提示核对。两次确实相同的消费可手动新增。
- **多币种**。按各币种的最小单位保存原始金额。在「设置」填参考汇率，例如本位币为 USD，1 CNY 约合 0.14 USD 时填 `0.14`。汇率由用户维护，变更后重新计算各月估值。缺汇率时该币种暂不计入折算合计，仍可按原币查看。
- **收支**。待支付预订可以在实际扣款后手动改为「已入账」。月支出只统计已入账支出，收入与退款单列，净支出为支出减退款。Kai 不连接银行核对支付状态。「账单 → 导出」可以按当前筛选条件生成 CSV。

<a id="maintenance"></a>

## 更新、备份与迁移

升级之前先做备份。重启会清除网页登录会话，重新登录即可。快捷指令令牌随数据库保留。

### 备份账本

`kai.sqlite` 包含账单、暂存的凭证图片、设置和快捷指令令牌。核对后删除图片不会改写已有备份。SQLite 可复用释放的空间，数据库文件不一定立即变小。SQLite 使用 WAL，备份时先停止服务，复制完整数据目录。CSV 不包含凭证图片和令牌。数据库未做应用层加密，请限制备份访问权限并在其他安全位置保存一份加密副本。另行妥善保管 `.env`，不要把配置或备份提交到 Git。

**云端**在项目根目录执行。停机期间请暂停提交。确认备份目录中有非空的 `kai.sqlite`。

```sh
umask 077
backup="$HOME/kai-backup-$(date +%Y%m%d-%H%M%S)"
mkdir "$backup" && docker compose stop kai && docker compose cp kai:/data/. "$backup/"
docker compose start kai
ls -lh "$backup/kai.sqlite"
```

**Mac** 用 Control+C 停止 Kai 后，在项目根目录执行。设置过 `KAI_DATA_DIR` 时，把 `./data` 换成实际路径。

```sh
umask 077
backup="$HOME/kai-backup-$(date +%Y%m%d-%H%M%S)"
mkdir "$backup" && cp -R ./data/. "$backup/"
ls -lh "$backup/kai.sqlite"
npm start
```

### 恢复到新实例

只从可信备份恢复，先停止原实例以免两边产生新账。恢复会沿用备份里的快捷指令令牌。原账本和备份保留到验证完成为止。

- **恢复到 Mac**。将备份目录复制到 Mac 上的独立私有目录，确保当前用户可读写。在 `.env` 的 `KAI_DATA_DIR` 填入该目录的绝对路径，启动 Kai。
- **恢复到云端**。准备好新主机和 `.env`，在第一次启动服务之前执行下方命令。将示例路径替换为包含 `kai.sqlite` 的目录。命令检查目标卷为空才写入，已有账本时会退出。

```sh
backup="$HOME/kai-backup-YYYYMMDD-HHMMSS"
docker compose build --build-arg KAI_COMMIT="$(git rev-parse HEAD)" kai
test -s "$backup/kai.sqlite" && tar -C "$backup" -cf - . | \
  docker compose run --rm -T --no-deps kai sh -ec \
  'test -z "$(ls -A /data)" && tar --no-same-owner --no-overwrite-dir -C /data -xf -'
```

确认恢复命令成功后执行 `docker compose up -d`。登录核对近期交易、凭证图片和偏好。访问地址改变时，记得更新 iPhone 快捷指令中的地址。

### 更新代码

- **云端**。在原项目目录运行 `git pull --ff-only`、`docker compose pull caddy`、`docker compose build --pull --build-arg KAI_COMMIT="$(git rev-parse HEAD)" kai`、`docker compose up -d`。如果自定义了 Caddyfile，更新后还需重新加载 Caddy 配置。
- **Mac**。停止 Kai，运行 `git pull --ff-only`，再按原方式启动。安装脚本会保留原配置和数据。

<a id="faq"></a>

## 常见问题

| 现象 | 检查方法 |
| --- | --- |
| 云端证书申请失败 | 核对 DNS 的 A 和 AAAA 记录、TCP 80/443、端口占用及 `docker compose logs --tail=100 caddy`。不要跳过浏览器的证书警告登录 |
| 502 或 Kai 反复重启 | 查看 `docker compose logs --tail=100 kai`。检查密码长度、配置值和数据卷权限 |
| 登录或保存返回 403 | 确认已设置密码，网页从实际域名的根路径打开，代理没有改写 `Host` 或过滤 `Authorization`。多次输错密码后请稍等一分钟再试 |
| Mac 提示端口被占用 | 先停止旧的 Kai 进程，或更换 `PORT`。不要把其他本地服务的端口交给 Serve |
| 手机打不开私网地址 | 检查 Mac 是否唤醒、Kai 是否运行、两端 Tailscale 是否在线、访问规则及 `tailscale serve status`。若已有其他服务占用，先检查自己的共享配置，避免清空其他服务 |
| 只能文字记账 | Linux 需配置 `OPENAI_API_KEY` 并重新创建容器。使用 Apple Vision 则在 Mac 原生运行并安装 Xcode 命令行工具 |
| 更新后像是空账本 | 停止新增记录，核对 Compose 项目名、挂载卷、Mac 工作目录或 `KAI_DATA_DIR` 是否变动。不要删除旧卷 |
| 快捷指令显示 401 | 在目标实例重新复制令牌。检查地址以 `/api/capture` 结尾，代理保留了请求头 |

## 开发与验证

开发时在项目根目录运行 `npm run dev`。本机无密码模式只用于受信任的本机试用，同一台机器上能访问该端口的用户都能打开账本。通过代理共享之前务必先设密码。

```sh
# 临时数据库、模拟 API 和模拟 Tailscale 命令
npm test
# macOS 上加入真实 Apple Vision 识别
KAI_TEST_OCR=1 npm test
# 本机 Docker 引擎、Compose 2.24.4+、Git、Python 3.9+，使用独立测试卷及临时 HTTPS 端口
KAI_TEST_DOCKER=1 npm test
```

服务入口为 `server.mjs`，识别逻辑在 `lib/recognition.mjs` 与 `lib/ocr.mjs`，界面在 `public/`。部署配置见 [Dockerfile](Dockerfile)、[compose.yaml](compose.yaml)、[Caddyfile](Caddyfile) 和 [Mac 安装脚本](scripts/install-mac.sh)。项目使用 [MITNC-1.1 许可证](LICENSE)。
