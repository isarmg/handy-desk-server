# 管理员与凭据维护

在网页选择「管理员登录」，进入「账号设置」更改管理员用户名或密码。管理员会话、审计及 Argon2id 密码哈希保存在主 SQLite 数据库。远控账号通过独立的注册和登录入口使用设备访问设置。[账号设置](account-settings.md)

忘记密码时使用包内 `maintenance.sh` 离线维护入口，在全部写入者已退出且启动受控后检查当前契约并重置。重置撤销先前管理员会话，保留实例身份、`data_dir/secrets.json` 及加密授权。

运行状态、UTC 日志和完整环境备份见[运维](operations.md)，目录权限见[配置](configuration.md)，正常账号修改见[账号设置](account-settings.md)。业务程序不包含安装或离线维护命令。
