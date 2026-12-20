# 项目状态

## 生产

Sprint 4 已在 codex/fix-sprint-4 提交并推送 86b6bfe。Fly 应用 avalon-app 单机 sjc 版本 19，镜像 deployment-01MA8FSEZ208YFKEA10HFYFWC1，上一版 deployment-01KK324NN4EDM6JEHD0TS3D5WJ。首页、健康检查、Socket.IO 握手、临时建房、加入和凭证重连均成功。未设置 DEV_PASSKEY，管理员功能关闭。main 未合并。生产仍使用内存房间。

## 本地验收

codex/feature-sprint-5 基于 86b6bfe，待验收，未发布。见[第五轮报告](../artifacts/qa-05.html)和[工单](BUGS.md)。[前三轮](../artifacts/index.html)与[第四轮](../artifacts/qa-04.html)证据保留。

- Jest 60/60、Vitest 29/29、生产构建、Fly 配置严格校验通过。
- [主回归](../artifacts/qa-05-full.txt) 27/27，随后新增奥伯龙场景并复跑[相关用例](../artifacts/qa-05-table.txt) 7/7。两批有重叠。六人及七人用独立 Socket.IO 客户端验证规则。
- [WebKit 模拟手机](../artifacts/qa-05-webkit.txt) 6/6。五人三次 SIGKILL 和关标签恢复分别在 [Chrome](../artifacts/qa-05-restart.txt) 和 [WebKit](../artifacts/qa-05-restart-webkit.txt) 通过。强制中断时 Vite 代理可能记录 ECONNRESET，测试以重连后的身份和阶段为准。

补充验证 [AV-020](issues/AV-020.md)。新局由房间名单首位发起第一次提案，后续按名单轮换。五人固定名单和角色池连续开 120 个新房间，出现 76 种完整分配，连续两局完全相同出现 1 次，见[发牌统计](../artifacts/AV-020/deals.json)。正常新局每次重新洗牌，重连和进程恢复沿用原身份。

## 同标签换房与离线找回

AV-021 至 AV-023 在本地等待验收。终局玩家可直接新建或加入另一房间。大厅房主可移除离线座位，已发牌的正式对局使用当面验证码恢复。换设备需要一名在线房主，原房主掉线时可等房主交接。验证码两分钟有效，在服务重启、申请设备断线后重新申请。见 [Chrome 测试](../artifacts/qa-05-rooms.txt)与 [WebKit 测试](../artifacts/qa-05-rooms-webkit.txt)。本轮 Jest 69/69，Vitest 29/29。

## 整桌再开一局

[AV-024](issues/AV-024.md) 取代 AV-021 的单人创建行为。终局房主点击 Create new room，在线真人沿用连接进入新大厅。玩家选择 Join another room 可提前离桌。五人测试 [Chrome](../artifacts/qa-05-rematch.txt) 和 [WebKit](../artifacts/qa-05-rematch-webkit.txt) 各 3/3，Jest 70/70、Vitest 29/29、前端生产构建通过。

## 下一步

真机验收 iOS 和 Android 的来电、应用切换、锁屏、音频路由及网络切换。未实测四小时等待、磁盘损坏或多机接管。后续发布前先确认生产无进行中对局，再准备同区域独占持久卷。线上旧版本的内存房间无法在首次迁移时自动导入。
