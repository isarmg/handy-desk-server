# Web 资源与发行校验

Vite 生成的 HTML、CSS 和 JavaScript 由 Cargo 构建脚本编译进 Axum 服务端。静态资源携带 SHA-256 清单，运行时使用 Cache-Control、ETag、HEAD 和条件响应。

从仓库根目录使用 Rust 1.100.0 和 `.node-version` 指定的 Node.js 运行组合构建。

```sh
cargo +1.100.0 run --locked --manifest-path tools/web-build/Cargo.toml -- server --product-root . --mode development
```

`--web-only` 只执行锁定的 npm 安装和 Vite 构建，`--rust-only` 使用已构建的前端产物。需要隔离输出时指定 `--dist`。网页开发监听由 Vite 提供。[网页开发](web.md)

发行构建生成与源码提交绑定的收据，记录实际打包的依赖、Vite 输出和发行二进制。安装包校验核对锁定来源、许可证及嵌入资源，并包含 SBOM。[发行包](server-release-readme.md) · [安装工具](../tools/installer/README.md)
