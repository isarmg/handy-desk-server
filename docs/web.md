# React 管理网页

React 源码位于 `web/src/`，Vite 将网页构建到 `web/dist`。打开网页后选择「注册账号」或「账号登录」。在「我的设备」查看当前账号下设备的角色、在线状态和上报地址。在「访问设置」填写接收账号并选择可访问的被控设备，保存空列表可撤销对该账号的全部共享。[账号与访问授权](access-control.md)

管理员使用「管理员登录」维护设备、授权码和诊断。管理员会话使用同源 Cookie 和 CSRF 令牌。设备账号的 Bearer 令牌保存在当前页面的内存中，刷新后重新登录。[账号设置](account-settings.md)

## 构建与开发

从仓库根目录运行，Node.js 版本见 `.node-version`。

```sh
npm --prefix web ci
npm --prefix web run build
npm --prefix web run dev
```

Vite 将开发网页的 `/api` 请求代理到 `http://127.0.0.1:18104`。指定 `HANDY_DESK_SERVER_WEB_API_ORIGIN` 可连接其他开发服务实例。正式服务由 Axum 提供嵌入的 Web 资源。[Web 资源与发行校验](web-release.md)

## 浏览器验收

```sh
npm --prefix web exec -- playwright install --with-deps chromium firefox
npm --prefix web run test:browser
```

Chromium 和 Firefox 默认在 API 夹具上运行构建后的界面，覆盖账号注册和登录、设备共享和撤销、管理员实例操作以及只读诊断重试。Rust 工作区测试验证服务端鉴权和持久化。[开发与验证](development.md)
