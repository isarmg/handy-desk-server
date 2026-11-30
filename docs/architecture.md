# 系统架构

Handy Desk Server 管理账号、设备身份、连接地址、受限诊断、任务结果和审计。账号所有者给接收账号逐台共享自己的被控设备。管理员另外维护服务及显式创建的配对实例，包括 One-KVM。

`crates/protocol` 定义 `device-management/4`、WebSocket 子协议 `device-management.v4` 和 `/device-management/v4/` 设备入口。设备 Hello 携带 `backend` 和 `role`，服务端对照已登记实例校验。`rustdesk` 是 Handy Desk 原生设备的管理协议标识，`one_kvm` 标识 One-KVM 实例。Handy Desk 原生连接协商实际串流类型，桌面会话使用 Sunshine 和 Moonlight。

Axum 提供编译进服务端的 React 网页。`http/accounts.rs` 接收网页账号操作和原生登录登记，`http/clients.rs` 处理设备 HTTPS/WSS，`access` 发布实时授权，`db` 管理账号和设备事务，`operations` 收存持久任务结果。只读诊断使用 `management-task/2` 的持久任务格式。

管理服务向设备提供授权和连接信息。原生会话完成双方身份校验，采集、媒体、硬件控制和输入经各自的串流通道传输。[设备管理协议](client-management-v4.md) · [账号与授权](access-control.md)

SQLite 使用 schema revision 6 和 `application_version=v6`。安装工具为该版本准备新的 ROOT，初始化私有数据库、密钥和管理员。公网使用反向代理提供 HTTPS/WSS。[安装与维护](operations.md)
