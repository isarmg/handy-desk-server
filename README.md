# Handy Desk Server

Handy Desk Server 是 [Handy Desk 原生应用](https://github.com/isarmg/handy-desk)与 One-KVM 的管理服务。用户通过网页注册远控账号，在桌面或移动应用以账号密码登录。控制端可以访问同账号的在线被控设备，设备所有者可在网页的「访问设置」按接收账号逐台共享。

服务运行于 Linux x86_64 GNU，入口是 `handy-desk-server --root ROOT`。ROOT 是由[安装工具](tools/installer/README.md)创建的物理绝对路径。当前账号系统使用 SQLite schema revision 6。部署该版本时准备新的安装根，设备管理协议使用 `device-management/4` 和 `/device-management/v4/`。

Handy Desk 桌面应用包含控制和被控功能，Android、iOS 和 iPadOS 作为控制端。Handy Desk 桌面会话使用 Sunshine 和 Moonlight，One-KVM 提供独立的原生与浏览器连接方式。Handy Desk Server 处理身份、授权、连接地址及只读诊断。[设备协议](docs/client-management-v4.md) · [One-KVM](docs/one-kvm.md)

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

开发时可使用 [HTTP 配置样例](config/config.http-test.json.example)，通过 `http://127.0.0.1:18104` 打开网页。桌面与移动应用填写同一个服务地址。管理员在独立入口登录，使用安装时创建的账号。公网部署由反向代理提供 HTTPS 和 WSS。[配置与权限](docs/configuration.md) · [运行维护](docs/operations.md)

[文档首页](docs/README.md) · [账号与访问授权](docs/access-control.md) · [开发与验证](docs/development.md)
