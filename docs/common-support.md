# 本仓库的基础代码

服务端使用 `crates/foundation` 提供的配置、日志、SQLite、认证和生命周期代码。管理网页使用 `web/package-lock.json` 锁定 React 和 Vite 依赖，Axum 将构建产物嵌入服务端。

| 输入 | 用途与来源 |
| --- | --- |
| `crates/foundation` | Linux x86_64 GNU 服务端基础模块，保留 `ORIGIN.md` 和 Apache-2.0 许可证 |
| `crates/protocol` | 设备 HTTP/WSS 协议类型和校验 |
| `web/` | React 源码、Vite 配置和 npm 锁文件 |
| `tools/web-build` | 组合构建、嵌入资源核对和发行收据，保留 `SOURCE.json` 和许可证 |

离线 Cargo 检查使用预先缓存的 crates.io 依赖。网页和服务端构建走各自的锁文件，发行收据记录实际嵌入的文件。[开发验证](development.md) · [Web 发行校验](web-release.md)
