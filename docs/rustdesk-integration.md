# 原生应用接入与验收

Handy Desk 桌面、Android、iOS 和 iPadOS 应用通过账号密码在 Handy Desk Server 登记本地设备。Windows、Linux 和 macOS 桌面程序提供控制及被控功能，移动应用登记为控制端。每个安装用受保护的独立凭据连接设备管理通道。

控制端从当前授权列表选择在线设备，或为选定设备手动填写 IP 或域名。被控端可以上报多个地址，控制端按顺序尝试。原生会话在加密握手后校验双方的安装身份和当前授权，撤销授权、解绑、管理连接断开或租约失效会结束相关会话。[账号与地址合同](access-control.md)

Handy Desk 桌面被控功能使用捆绑的 Sunshine，控制端使用 Moonlight。设备管理协议仍以 `rustdesk` 标识此类原生应用。One-KVM 使用管理协议中的 `one_kvm` 身份并保留独立的原生和浏览器会话。[Handy Desk 串流架构](https://github.com/isarmg/handy-desk/blob/main/docs/architecture/streaming.md) · [One-KVM 接入](one-kvm.md)

发布前在实际设备验证音视频、键鼠与触控、IP 和域名直连、地址切换、前后台切换、权限和撤权。使用 schema revision 7 的全新安装根。[Handy Desk 真机验收](https://github.com/isarmg/handy-desk/blob/main/docs/testing/readiness.md) · [Handy Desk Server 开发验证](development.md)
