# BattMetric

BattMetric 是用于电池与电化学数据分析的桌面软件。本仓库只提供已公开发布的安装包、校验信息、签名更新元数据、发布说明和面向用户的帮助内容；产品源码不在此公开。

## 下载与版本

<!-- distribution:releases:start -->
macOS 0.3.7 build 1001 已通过 Apple Developer ID 签名与公证，包含五类多样品对比、研图导出、输入模板与 GITT 修复；Windows 保持 20261014 修订版。两平台均支持中英文。

macOS 0.3.7 build 1001 提供独立更新签名，使用当前更新密钥的旧 Mac 版本可通过 Sparkle 检查更新；macOS 0.3.4 及更早版本需手动安装一次。Windows 频道仍为 0.3.6，旧 Windows 0.3.7 用户需手动安装 Windows 修订版。

| 平台 | 版本与构建或修订 | 大小 | SHA-256 | 平台签名与公证 | 自动更新频道 | 下载与发行说明 |
| --- | --- | --- | --- | --- | --- | --- |
| macOS Apple Silicon 主推版 | 0.3.7 · build 1001 | 125.6 MB | `fd424141b5f55115e32d4203339df2322a22db0b6b7d3ef0ebf7d9d45b63619c` | 已通过 Apple Developer ID 签名与公证 | 0.3.7（Ed25519） | [下载](https://github.com/battmetric/battmetric-public/releases/download/v0.3.7-r20261027-b1001/BattMetric-0.3.7-macOS-arm64.dmg) · [发行说明](https://github.com/battmetric/battmetric-public/releases/tag/v0.3.7-r20261027-b1001) |
| Windows x64 主推版 | 0.3.7 · 20261014 修订版 | 84.6 MB | `2c6256436d1377892658be47af2979fb97fd80e632ecbc546e50aea1a51e2c99` | 未提供 Authenticode 签名，系统可能显示未知发布者 | 仅手动下载 | [下载](https://github.com/battmetric/battmetric-public/releases/download/v0.3.7-r20261014/BattMetric-Setup-0.3.7-x64.exe) · [发行说明](https://github.com/battmetric/battmetric-public/releases/tag/v0.3.7-r20261014) |
| Windows x64 签名频道版 | 0.3.6 | 85.7 MB | `49493357fa9d0a0c17b7a83fb3dc7ecc6d20e2f251f9b9d1fe2c636360a9f1e0` | 未提供 Authenticode 签名，系统可能显示未知发布者 | 0.3.6（Ed25519） | [下载](https://github.com/battmetric/battmetric-public/releases/download/v0.3.6/BattMetric-Setup-0.3.6-x64.exe) · [发行说明与回退包](https://github.com/battmetric/battmetric-public/releases/tag/v0.3.6) |

旧发行资产与 [0.3.6 回退包](https://github.com/battmetric/battmetric-public/releases/tag/v0.3.6)保留。
<!-- distribution:releases:end -->

macOS 使用 `channels/stable-macos.json`，Windows 使用 `channels/stable-windows.json`；桌面端读取各自平台的 appcast。原 `channels/stable.json` 保留历史版本，下载页优先采用平台频道。签名元数据用于核验公开发行。

旧 Windows 0.3.1、旧英文包，以及 macOS 0.3.4及更早版本，请备份设置、项目和授权缓存后手动安装统一包一次，以使用当前更新签名密钥。旧包没有语言偏好字段时，首次采用“跟随系统”；固定英文需要选择 English 并重启。

最新 macOS 包支持 Apple Silicon、macOS 13+，已通过 Apple Developer ID 签名与 Apple 公证；此前 Mac 包的签名状态以各自发行说明为准。Windows 包未 Authenticode 签名。后续统一包更新保留已有的显式语言选择和用户数据。

## 安装前校验

1. 确认文件链接来自本仓库对应版本的 Release。
2. 对照同一 Release 公布的 SHA-256 校验值，核对下载文件。
3. 按该版本发行说明核对 Windows／macOS 的平台签名或公证状态；不要推断所有版本具有相同签名状态。

来源、校验值或发行说明无法核实时，请暂缓安装。

## 许可、支持与安全

BattMetric 为专有软件；本仓库内容的条款见 [LICENSE.md](LICENSE.md)，第三方组件遵循其各自许可。

对于已发布版本的一般问题，可以提交 GitHub Issue，写明版本、操作系统、架构和脱敏后的复现步骤。不要在公开 Issue 发送 License 码、研究数据、个人信息、凭据或漏洞细节。安全问题按 [安全报告说明](SECURITY.md)走私密渠道。
