# Codex Mobile

通过手机浏览器连接 Windows 电脑上的 Codex：查看项目与聊天、发送消息和图片、接收实时回复，以及处理审批。电脑负责运行 Codex，手机通过 Tailscale 私网访问网页。

这是基于本机 Codex App Server 协议的个人项目。不同桌面版本的协议、安装路径和项目存储结构可能变化；使用前需在自己的环境验证兼容性。

## 功能

- 按桌面项目浏览聊天，按需加载历史消息。
- 新建聊天、发送图片、复制回答，以及从指定回答 Fork 分支。
- 在聊天中选择模型和思考强度，接收 SSE 实时消息与断线重连事件。
- 使用配对码登录；支持命令、文件操作等审批交互。
- 提供原生桌面连接同一后端的实验性启动入口，详见下方说明。

## 环境要求

- Windows，PowerShell 和 Git。
- Node.js 24，包含 `node:sqlite`；本次自动测试使用 v24.14.1。
- 已安装并登录的 Codex 桌面版，以及其 `codex.exe`。电脑上应能正常使用 Codex。
- 电脑和手机均安装 Tailscale，并加入同一个 tailnet（Tailscale 私有网络）。

## 安装与启动

### 1. 获取代码和安装依赖

在电脑 PowerShell 中执行：

```powershell
git clone https://github.com/zlzhl1/codex-mobile.git
cd codex-mobile
npm.cmd ci
npm.cmd run build:client
```

### 2. 安装并连接 Tailscale

官方安装教程：[Windows](https://tailscale.com/docs/install/windows)、[iPhone / iPad](https://tailscale.com/docs/install/ios)、[其他平台下载](https://tailscale.com/download)。

1. 在电脑安装 Tailscale，从系统托盘打开并登录。
2. 在手机安装 Tailscale，登录同一账号，允许添加 VPN 配置并开启连接。
3. 在 [Tailscale 设备列表](https://login.tailscale.com/admin/machines) 确认两个设备都在线。电脑可以连宽带，手机可以用移动数据。

在电脑 PowerShell 中查看设备信息：

```powershell
tailscale status
tailscale ip -4
$tailnetStatus = tailscale status --json | ConvertFrom-Json
$tailnetStatus.Self.DNSName.TrimEnd('.')
```

记录最后一条命令输出的完整域名，例如 `your-pc.your-tailnet.ts.net`，用于下面的 `tailnetHost`。如找不到 `tailscale` 命令，重新打开 PowerShell，或使用 `C:\Program Files\Tailscale\tailscale.exe` 的完整路径。

### 3. 创建本机配置

以下命令仅补充不存在的文件，保留已有配置：

```powershell
if (-not (Test-Path config.json)) {
    Copy-Item config.example.json config.json
}
New-Item -ItemType Directory -Path data -Force | Out-Null
if (-not (Test-Path data/mobile-edge.json)) {
    Copy-Item mobile-edge.example.json data/mobile-edge.json
}
```

编辑 `config.json`：

| 字段 | 填写内容 |
| --- | --- |
| `port` | 共用后端端口，默认 `18765` |
| `defaultCwd` | 电脑上已存在的项目目录，如 `D:/Projects` |
| `tailnetHost` | 上一步取得的完整 Tailscale 域名，不包含协议、端口或末尾的点 |
| `codexExecutable` | 已安装桌面版中 `codex.exe` 的完整路径 |

JSON 路径可以使用 `/`；若使用反斜杠则需写成 `\\`。示例中的路径和域名都必须替换。

Microsoft Store 安装的桌面版，可以用下面的命令查找安装目录；以自己电脑的结果为准：

```powershell
Get-AppxPackage -Name '*Codex*' | Select-Object Name, InstallLocation
```

`codex.exe` 通常位于安装目录下的 `app/resources/`。配置后可以执行 `Test-Path '<完整路径>'` 确认文件存在。桌面更新后若路径变化，需重新填写。

`data/mobile-edge.json` 中的 `port` 为手机入口端口，默认 `18766`；`aliases` 可先保留空数组。

### 4. 启动本机服务

双击「启动手机Codex.cmd」，或在项目目录执行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Start-CodexMobile.ps1
Invoke-RestMethod http://127.0.0.1:18765/healthz
Invoke-RestMethod http://127.0.0.1:18766/healthz
```

两个地址都应返回 `ok: true`；`codex: true` 表示已连接到 Codex 后端。启动脚本在后台运行服务，日志保存在 `data/`。启动失败时先查看 `data/stderr.log` 和 `data/edge-stderr.log`。

## Tailscale 手机连接教程

### 1. 将手机入口转发到私网

在电脑 PowerShell 中先查看现有转发，确认没有占用所选端口的其他服务：

```powershell
tailscale serve status
tailscale serve --bg --https=443 http://127.0.0.1:18766
tailscale serve status
```

首次使用可能要求打开终端提供的链接，在 Tailscale 管理页面启用 Serve / HTTPS。按提示完成后重新执行命令。`--bg` 让转发在后台保留；服务访问仍受 tailnet 访问规则限制。

在手机开启 Tailscale，然后用 Safari 或其他浏览器打开命令输出的地址，例如：

```text
https://your-pc.your-tailnet.ts.net/
```

这里必须使用自己的域名，并与 `config.json` 中的 `tailnetHost` 一致。

如果当前网络暂未启用 HTTPS，可以使用 HTTP 转发：

```powershell
tailscale serve --bg --http=80 http://127.0.0.1:18766
```

对应地址是 `http://your-pc.your-tailnet.ts.net/`，需保留 `http://`。此方式的设备间连接仍经过 Tailscale 隧道；HTTP 和 HTTPS 地址的浏览器登录状态分别保存。

### 2. 首次配对登录

服务首次启动会随机生成配对码。在电脑本地 PowerShell 中查看：

```powershell
(Get-Content -Raw -Encoding UTF8 .\data\state.json | ConvertFrom-Json).pairingToken
```

在手机网页的登录框输入配对码即可。浏览器登录状态保留 30 天。配对码相当于访问凭据，请只在自己的设备使用；不要上传 `data/state.json`、配对链接或浏览器 Cookie。

配对后可以选择项目和聊天，或使用「新建聊天」。电脑必须保持开机、联网，且本机服务和 Tailscale 都在线。重启电脑后需重新运行启动入口；本项目没有自动配置系统开机启动。

### 3. 可选：用 Tailscale IP 访问

如果域名解析有问题，先执行 `tailscale ip -4`。把得到的电脑 IP 加入 `data/mobile-edge.json` 的 `aliases` 数组，例如：

```json
{
  "port": 18766,
  "aliases": ["100.64.0.10"]
}
```

这里的 IP 只是示例。替换后重启手机入口并开启 TCP 转发：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Restart-MobileEdge.ps1
tailscale serve --bg --tcp=18766 tcp://127.0.0.1:18766
```

手机访问 `http://<电脑的Tailscale-IP>:18766/`，输入相同配对码。IP 地址和域名的登录状态也分别保存。

### 4. 关闭本项目的转发

按自己实际启用的端口执行对应命令：

```powershell
tailscale serve --https=443 off
tailscale serve --http=80 off
tailscale serve --tcp=18766 off
```

请先确认该端口仍用于本项目。不要用 `tailscale serve reset` 清除电脑上的其他转发。本项目使用 Serve 私网入口，无需开启向公网提供访问的 Funnel。

官方参考：[Serve 使用教程](https://tailscale.com/docs/features/tailscale-serve)、[Serve 命令参数](https://tailscale.com/docs/reference/tailscale-cli/serve)、[连接 tailnet 内的设备](https://tailscale.com/docs/how-to/connect-to-devices)。

## 原生桌面同步（实验性）

项目提供「原生桌面同步模式.cmd」，通过 `CODEX_APP_SERVER_WS_URL` 让原生桌面尝试连接本项目的共用后端。操作前先正常退出桌面 App 及托盘进程，确认没有正在运行的任务，再启动该脚本。恢复普通启动可使用「原生桌面普通模式.cmd」。

原生桌面接入前，已有桌面聊天可能显示「待接入」，限制直接续聊，避免两个独立后端同时写入同一聊天。可以先使用网页新建的聊天。

协议客户端的同步测试不等于真实桌面 App 的完整验收；真实桌面接入与桌面专用工具仍需在目标版本实测。`data/desktop-connection.json` 包含本机原生客户端接入凭据，也应保密。

## 开发与验证

```powershell
npm.cmd run build:client
npm.cmd test
```

客户端源文件位于 `client/`；构建会生成 `public/app.js`。不要直接编辑生成文件。自动测试覆盖历史读取、新建聊天状态、Markdown、视口、事件重放、手机转发及原生网关等逻辑。

`tools/` 中还保留本机诊断和集成验证脚本；部分依赖具体项目、聊天或已运行的服务，不属于通用单元测试，运行前应阅读脚本。

停止服务：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Stop-CodexMobile.ps1
```

仓库只包含源码、测试、静态资源和配置示例。`config.json`、`data/`、协议导出、依赖目录及本机部署记录 `使用说明.md` 均由 `.gitignore` 排除；新机器按上面的步骤生成自己的配置和配对信息。
