# 开发与验证

输入边界、实时授权、错误传播与热路径简化遵循[避免过度防御性编程](defensive-programming.md)。

当前使用 Rust 1.99。在产品根目录执行 `cargo +1.99.0 run --quiet --locked --manifest-path tools/web-build/Cargo.toml -- build --product-root .` 生成嵌入资源；详见 [Rust 原生 Web 构建](rust-native-web.md)。浏览器验收另需 Node 26.7 与锁定 devDependencies，再运行 `npm --prefix web run test:browser`，使用 Chromium/Firefox 与管理 API 替身。

Rust 检查为 `cargo fmt --all -- --check`、`cargo test --locked --workspace --all-targets -- --test-threads=2`、`cargo clippy --locked --all-targets -- -D warnings`。测试操作隔离数据、端口和进程。两个测试线程沿用原基础库的验收参数，避免不同认证夹具竞争同一进程的两份密码哈希许可；生产并发和超时预算保持不变。

协议唯一源码位于 crates/protocol。xscc 配套分支通过完整 Git revision 固定消费；尚未推送时允许临时 Cargo 命令行 patch 做本地联调，不提交相邻 path 依赖。

变更 DDL 后，在本仓库执行 `python3 crates/foundation/tools/schema_compose.py --profile server-control-plane --capability admin-persistent --capability durable-operations --product schema/product.sql --output schema/generated/current_schema.sql`。基础库、DDL 与维护工具均由本仓库维护；schema identity 继续使用既有规范 sqlite_schema 指纹，同时更新 revision、release.json、安装校验材料和夹具。

配套 xscc 分支已接入实例绑定、平台私有存储、管理生命周期、授权列表与原生会话证明。客户端五平台和被控端三平台的范围见控制授权合同；物理设备的实际串流、前后台切换与恢复仍需要单独验收。

当前重构版本为 `4.0.0`，服务端、共享协议、Web 包和 `release.json` 一致。设备管理合同为 v4；数据仍为 schema revision 4，升级需要显式离线清理旧进程观察，见 [升级说明](releases/4.0.0.md)。正式打包要求干净源码和精确指向 HEAD 的 annotated `v4.0.0` 标签；源码提交不代表已发布或部署。
