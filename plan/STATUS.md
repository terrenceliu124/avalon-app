# 项目状态

## 线下圆桌本地验收

任务分支 codex/feature-table-experience，基于 Sprint 5 提交和恢复的 Sprint 6 工作快照。七项修复已通过项目负责人验收，微信真机验收待执行。详见[产品规格](TABLE_EXPERIENCE.md)、[交互预览](design/table-experience.html)、[实现审计](TABLE_EXPERIENCE_QA.md)及[工单总表](BUGS.md)。

本轮服务端 71/71、前端 29/29、生产构建通过。Chrome 44/44、模拟 iPhone WebKit 25/25、独立进程重启 1/1。详见[测试记录](../artifacts/table-regression.txt)和[修复前后截图](../artifacts/table-comparison.html)。GitHub Actions 已配置，待推送后运行。

## Sprint 6 本地基线

`codex/feature-sprint-6` 在独立工作树开发，基于已推送的 Sprint 5。大厅保留房主直接选 Optional Roles，每局从真人座位抽首位队长并按名单轮换。房主开始夜晚后尝试直接播放语音，正常结束自动进入白天。对局记录显示在原 Info Panel，Role 标签需要主动翻牌，任务和投票结算随下一阶段展示。

同一邀请链接可用于下一局。保留座次、有效配置和离线座位。缺人或配置不适配时回原大厅，房主可等玩家归座或清理离线座。浏览器内优先尝试凭证恢复，跨浏览器需房主核对玩家设备上的六位数。机器人替补依旧由房主在练习模式确认。

此基线已纳入线下圆桌版本。微信内置浏览器及真实手机上的来电、锁屏和音频路由仍需真机验证。

## 上一版生产记录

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

## 第五轮发布前记录

真机验收 iOS 和 Android 的来电、应用切换、锁屏、音频路由及网络切换。未实测四小时等待、磁盘损坏或多机接管。后续发布前先确认生产无进行中对局，再准备同区域独占持久卷。线上旧版本的内存房间无法在首次迁移时自动导入。
