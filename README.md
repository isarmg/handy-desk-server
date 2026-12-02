# Handy Desk Server

Handy Desk Server 提供客户端账号认证和管理员用户管理。Web 后台只接受安装时创建的唯一管理员账号。普通用户由管理员创建，通过客户端登录。服务还接收被控端发布的 IP 或域名，并向获准的控制端提供地址和连接授权。

服务运行于 Linux x86_64 GNU，入口是 `handy-desk-server --root ROOT`。ROOT 是由[安装工具](tools/installer/README.md)创建的物理绝对路径。账号数据使用 SQLite schema revision 6。

被控端在自己的设置中管理共享用户。控制端取得会话授权后直连被控端，桌面画面、音频和输入由 Sunshine 与 Moonlight 在两端之间传输。[Handy Desk 客户端](https://github.com/isarmg/handy-desk)

## 构建与验证

在本仓库根目录使用 Rust 1.100.0 和 `.node-version` 指定的 Node.js。

```sh
npm --prefix web ci
npm --prefix web run build
cargo build --locked
cargo test --locked --workspace --all-targets -- --test-threads=2
```

管理网页使用 React 和 Vite。Axum 将生成的 `web/dist` 资源嵌入服务端。运行 `npm --prefix web run dev` 启动开发网页，默认转发 `/api` 请求到 `http://127.0.0.1:18104`。[网页开发](docs/web.md) · [发行构建](docs/web-release.md)

## 本机连接

开发时可使用 HTTP 配置样例，通过 `http://127.0.0.1:18104` 打开网页。管理员使用安装时创建的账号登录。公网部署由反向代理提供 HTTPS 和 WSS。[HTTP 配置样例](config/config.http-test.json.example) · [配置与权限](docs/configuration.md) · [运行维护](docs/operations.md)

[文档首页](docs/README.md) · [账号 API](docs/access-control.md) · [开发与验证](docs/development.md)
