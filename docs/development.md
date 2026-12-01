# 开发与验证

在独立 Handy Desk Server 仓库根目录使用 Rust 1.100.0 和 `.node-version` 指定的 Node.js。

```sh
npm --prefix web ci
npm --prefix web run build
cargo fmt --all -- --check
cargo clippy --locked --workspace --all-targets -- -D warnings
cargo test --locked --workspace --all-targets -- --test-threads=2
```

Axum 在构建时嵌入 `web/dist`。使用 `npm --prefix web run dev` 启动 Vite 开发服务器，使用 `npm --prefix web run test:browser` 验收页面。浏览器测试准备步骤见 [React 管理网页](web.md)，安装包资源验证见 [Web 发行校验](web-release.md)。

设备管理协议在 `crates/protocol`。修改 HTTP/WSS 合同时，同时核对独立 Handy Desk Server 和 Handy Desk 集成树的类型与客户端行为。测试覆盖账号登记、所有权隔离、逐设备共享与撤销、地址更新、凭据轮换和结果收存。物理设备的媒体和输入验收在 Handy Desk 完成。[Handy Desk 测试指南](https://github.com/isarmg/handy-desk/blob/main/docs/testing/readiness.md)

修改 `schema/product.sql` 后，在本仓库生成完整 schema。

```sh
python3 crates/foundation/tools/schema_compose.py --profile server-control-plane --capability admin-persistent --capability durable-operations --product schema/product.sql --output schema/generated/current_schema.sql
```

同步核对 `sqlite_schema` 指纹、schema revision、`release.json` 和安装测试材料。正式打包要求干净源码和指向对应提交的 annotated tag。[安装工具](../tools/installer/README.md) · [服务端开发规则](defensive-programming.md)
