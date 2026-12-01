手机端浏览器脚本的源文件位于本目录。

修改 `app.js`、`markdown.js` 或 `viewport.js` 后，在项目根目录运行：

```powershell
node tools/build-client.mjs
node --test test/markdown.test.mjs
node --test test/viewport.test.mjs
```

构建会把本地 Markdown 解析库和客户端源码合并到 `public/app.js`，无需 CDN。
`public/app.js` 是生成文件，请修改本目录中的源文件。页面样式位于 `public/replica.css`。
服务会在每次请求时读取网页资源；只改前端时，刷新 Safari 即可，无需重启共用后端。

`viewport.js` 同步可视区域的高度和顶部偏移，处理 iOS 键盘导致的页面平移。
外层页面固定，消息区、侧栏和登录页内部滚动；只在消息原本接近底部时保持底部跟随。
可视区域缩放时暂停补偿，让用户仍可使用原生双指缩放和拖动。

`new-chat.js` 保留已经创建但尚未打开的会话，重试时继续打开原会话，避免重复创建。
新会话在首次消息前没有分页历史存储，服务把这种状态显示为空聊天。
如果共用后端正在运行，手机入口也兼容该状态；更新转发代码时只运行 `Restart-MobileEdge.ps1`，无需重启正在工作的 Codex 后端。

Markdown 使用 `vendor/markdown-it` 中的官方浏览器包 15.0.3，保留了 MIT 许可证和来源校验信息。
需要重新获取同一版本时运行 `python tools/fetch-markdown-vendor.py`；它只下载官方 npm 包并验证 SHA-512 完整性，不执行安装脚本。
