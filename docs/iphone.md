# 在 iPhone 上用 Kai 记账

直接点「Kai」拍一张小票，或在截图、照片、选中的纯文本上点「分享 → Kai」。每次只发一笔，识别成功后直接保存。快捷指令会显示服务器返回的 `message`，使用此字段的旧版指令无需重新安装。

> 已入账 · 2026-08-04（日期待核对） · Kai Coffee · 支出 USD 12.34 · 餐饮 · 备注 已含小费

通知中的日期决定账单归属的月份。看到「日期待核对」时，打开 Safari，在首页「最近入账」点开这笔账，核对交易日期后保存。这里按录入时间显示最近 6 笔，补录其他月份的账单也能看到。备注为空时省略，超过 48 个字符时只显示开头。通知预览可能在锁屏显示交易和备注，请留意隐私。

## 先让 iPhone 能访问账本

先按 [README](https://github.com/itskaiiiii/kai-the-cashier#readme) 完成一种部署。每个实例有自己的账本和快捷指令令牌。

- **云主机**。在 Safari 中打开你为 Caddy 配置的 HTTPS 域名，如 `https://kai.example.com`。Linux 上的照片自动识别需要服务器端的 `OPENAI_API_KEY`，未配置时可用文字记账。
- **Mac + Tailscale**。两台设备加入同一个 Tailscale 网络，Mac 上运行 `./scripts/install-mac.sh --tailscale`。iPhone 保持连接并用 Safari 打开 Serve 输出的完整 HTTPS 地址，如 `https://my-mac.example.ts.net`。Mac 需保持唤醒，Kai 服务需持续运行。手机上的 `localhost` 指向手机自身。

使用 `KAI_PASSWORD` 登录，进入「设置 → iPhone 快捷指令 → 显示令牌」，复制专用记账令牌。地址栏的域名必须是你自己的。快捷指令只填写记账地址和令牌，不要填账本密码或 OpenAI 密钥。不要在公网开放 4317 端口。

## 安装模板

有 Mac 的用户可在 Mac 上下载本仓库，安装 Node.js 后从项目根目录执行以下命令，仅在本地生成不包含地址或密钥的空白模板。账本可运行在云端。没有 Mac 也可以直接按下文「无需签名的手动搭建」操作。

```sh
node shortcuts/build.mjs
```

Apple 的签名工具会将模板副本发给 Apple 验证。只签空白模板，或跳到下面的手动搭建步骤。[Apple 签名说明](https://support.apple.com/zh-cn/guide/shortcuts-mac/apd455c82f02/mac)

```sh
shortcuts sign --mode anyone --input shortcuts/Kai.unsigned.shortcut --output shortcuts/Kai.shortcut
```

用隔空投送将签名后的 `Kai.shortcut` 发到自己的 iPhone，打开并添加。按顺序填写两项内容，若未显示导入问题，直接编辑快捷指令最上面的两个「文本」操作。

| 位置 | 填入内容 |
| --- | --- |
| 第一个文本 | 在能打开账本的地址末尾加上 `/api/capture`，例如 `https://kai.example.com/api/capture` |
| 第二个文本 | 专用记账令牌，不带 `Bearer ` 前缀 |

核对第一个文本只指向自己的服务器。令牌会保存在快捷指令里，不要分享配置后的副本。可将「Kai」添加到主屏幕。首次运行按系统提示允许访问相机、网络和通知。

**试用时**先分享一行测试文字，例如 `今天星巴克 CNY 18.50`。确认账本新增一条人民币支出后删掉它，再试一张小票。图片转为 JPEG 后需小于等于 10 MiB，文字不超过 32,000 字符。若 iOS 报网络错误或没有收到通知，先查看账本再重试。

模板已经过本地生成和 plist 结构检查，尚未经过 iPhone 实机签名导入和运行验证。

## 选配邮件自动化

如果收据能在 iPhone 自带的「邮件」中收到，可让手机只转交符合条件的邮件正文，Kai 无需邮箱账户权限。配置了 `OPENAI_API_KEY` 时，提交的正文和图片会发给 OpenAI 识别。

1. 打开「快捷指令 → 自动化 → ＋ → 电子邮件」，指定收据发件人、邮箱账户和主题关键词，例如 `Your receipt`。多个条件需同时满足。[Apple 通信触发条件说明](https://support.apple.com/zh-cn/guide/shortcuts/apdd711f9dff/ios)
2. 新建空白自动化。添加「文本」操作，插入「快捷指令输入」变量，点变量选择邮件正文。若系统提供的是富文本，先转为纯文本。加上「如果文本有任何值」条件，在条件内「运行快捷指令」，选择 Kai，将该文本明确设为输入。空输入会触发相机。
3. 用一封测试邮件核对入账结果，再按需选「立即运行」。若当前设备无法从触发器取得正文，或收据只存在于附件里，手动分享截图即可。不要把整箱邮件都转交给 Kai。

## 无需签名的手动搭建

可以直接在 iPhone 的「快捷指令」新建「Kai」，详细信息中打开「在共享表单中显示」，接受图像和文本。没有输入时选择继续。依次添加下列操作，方括号里的内容选用变量。

1. 如果「快捷指令输入」有值，从该输入获取图像。否则用后置相机拍一张照片。结束「如果」。
2. 如果上一步的「如果结果」有值，将它转换为 JPEG，关闭保留元数据，进行 Base64 编码并关闭换行。添加一次下表中的「获取 URL 内容」，请求体里的 `image` 选编码结果。
3. 在「否则」中添加同样的请求，改用 `text` 和原「快捷指令输入」。结束「如果」。[Apple 的 POST 请求设置](https://support.apple.com/zh-cn/guide/shortcuts/apd58d46713f/ios)
4. 从第二个「如果结果」获取词典键 `message` 的值，将它作为「显示通知」的正文。

| 参数 | 设置 |
| --- | --- |
| URL 和方法 | 完整的 `/api/capture` 地址，`POST` |
| 请求头 | 键为 `Authorization`，值为 `Bearer ` 加专用令牌，中间保留一个空格 |
| 请求体 | 选择 JSON，加入文本字段 `source`，值为 `shortcut` |
| 图片分支的附加字段 | `image` = [Base64 编码结果] |
| 文字分支的附加字段 | `text` = [快捷指令输入] |
