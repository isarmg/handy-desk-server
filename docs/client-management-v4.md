# 设备管理协议 v4

设备 HTTP/WSS 入口为 `/device-management/v4/account/enroll`、`/device-management/v4/pairing`、`/device-management/v4/enroll`、`/device-management/v4/identity`、`/device-management/v4/connect`、`/device-management/v4/access`、`/device-management/v4/unbind`。管理员设备 API 位于 `/api/v1/rustdesk/`，普通账号由 Web 管理员创建，客户端使用已有账号完成设备登记。[账号 API](access-control.md)

Hello 绑定 manager_id、device_id、installation_id；能力声明允许 backend=rustdesk 或 one_kvm、execution_mode=embedded；backend 和 role 均为必填字段，必须与实例创建时的固定类型和角色一致，携带客户端版本、平台与诊断能力。管理通道认证不等于 RustDesk 对等会话授权。

当前唯一业务命令 ReadDiagnostics 返回集成状态和所属引擎的实际版本：RustDesk 使用 rustdesk_version，One-KVM 使用 one_kvm_version，不能混填。awaiting_integration 不得携带伪造的运行身份；ready 必须有实际运行版本。配置下发、应用管理、原生对等会话配对和服务控制不属于当前管理任务合同。

WSS 消息最多 64 KiB，报告预留信封空间。Server 先保存任务再投递；嵌入库先通过宿主 Journal 保存结果再发送。ResultAccepted 校验操作指纹与报告摘要，提交后才能压缩已收存结果。日志不包含凭据。

Handy Desk 登录通过 `POST /device-management/v4/account/enroll` 提交 `username`、`password`、`installation_id`、设备生成的 256-bit `credential`、`name` 和 `role`。响应绑定本次设备和安装身份。设备将安装身份及管理凭据保存在本地受保护目录，以便响应丢失后恢复登记。

管理员创建的配对实例可使用 `/device-management/v4/pairing` 和 `/device-management/v4/enroll` 完成授权码解析与安装登记。One-KVM 使用此流程。设备安装通过各自的 Bearer 管理凭据使用 WSS 和授权接口。[Handy Desk 原生实现](https://github.com/isarmg/handy-desk/blob/main/docs/README.md)

Heartbeat 必须携带 `addresses`，控制端发送空数组。被控端上报的可连接地址由原生主控按顺序尝试。硬件和编码设置由各自的原生或 One-KVM 会话处理。[角色、授权及租约](access-control.md)

授权列表包含保密的实例对会话证明密钥，仅供实例后台完成通道绑定的双向挑战证明；不得出现在 GUI、日志或持久执行记录中。接口两端必须使用同一当前合同，按输入内容和身份约束校验，不按发行版本猜测兼容性。

原生 Handy Desk 控制端可以通过授权列表连接 One-KVM 被控端，实际串流类型在原生会话握手时协商。[One-KVM 接入](one-kvm.md)
