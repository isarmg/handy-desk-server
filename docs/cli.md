# 运行入口

业务程序仅负责加载既有安装并运行，入口为 `handy-desk-server --root ROOT`；ROOT 必须是显式、规范化的物理绝对路径。`--help`、`--version` 不访问安装状态。省略 ROOT 明确失败；运行程序不提供安装、初始化、升级、离线检查或密码重置命令。

安装工具位于本仓库的 [`tools/installer`](../tools/installer/README.md)，发行包提供相同入口。部署 schema revision 6 时选择新的 ROOT，例如 `/opt/isarmg/handy-desk-server`。程序读取 `ROOT/config/config.json` 并校验数据库和安装密钥。

安装后用 `systemctl start handy-desk-server.service` 启动，用 `systemctl stop handy-desk-server.service` 停止。包内 `maintenance.sh` 提供只读检查和管理员密码恢复，`upgrade.sh` 用于替换同一数据格式的程序。使用各脚本的 `--help` 查看参数。[运维](operations.md)
