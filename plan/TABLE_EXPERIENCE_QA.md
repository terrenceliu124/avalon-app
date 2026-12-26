# 线下圆桌实现审计与验收

[产品规格](TABLE_EXPERIENCE.md) · [交互原型](design/table-experience.html) · [工单总表](BUGS.md) · [修复前后截图对照](../artifacts/table-comparison.html)

## 对照基线

开发原树上的 AV-025 与 Sprint 6 是基于同一 Sprint 5 提交的两个本地工作版本。AV-025 版本以房号和昵称认领离线席，终局另建新房，首轮由名单首位发车。Sprint 6 已补上多项能力，所以本轮在隔离分支沿用 Sprint 6 工作快照。原开发树保留。临时工作目录被系统清理后，按本次编辑记录在正式工作树恢复代码，重新执行测试。AV-026 至 AV-030 和 AV-032 的修复前证据来自恢复的基线重放，AV-033 在正式树上直接复现。以下缺口及新增回归以 Sprint 6 快照为准，生产仍是项目状态中记载的发布版本。

## 已有能力、缺口与证据

| 规格 | Sprint 6 基线 | 本轮验收 |
|---|---|---|
| TABLE-01 | 邀请预填和加入可用，缺两个浏览器 API 时分享无反馈 | [AV-027](issues/AV-027.md)，两入口手动复制且新浏览器可以用该链接入座 |
| TABLE-02 | 真人随机首任和座次轮转可用，组队时没有发言顺序 | [AV-028](issues/AV-028.md)，五方看到同一顺时针名单。另覆盖真实拖动和多次独立抽签 |
| TABLE-03 | 切后台重同步、关标签后的原设备凭证、锁定现有提交和持久化已实现 | 沿用并运行 [phone](../client/e2e/phone.e2e.js)、[interruptions](../client/e2e/interruptions.e2e.js) 和 [restart](../client/e2e/restart.pw.js)，再覆盖终局关闭标签及原链接回原座 |
| TABLE-04 | 当面六位验证码已实现 | [device](../client/e2e/device.e2e.js) 与[两局验收](../client/e2e/sprint6.e2e.js)覆盖授权后恢复身份、投票和任务；待验证页面的验收证据脱敏 |
| TABLE-05 | 同码直开或回大厅及座位保留已实现，测试在第二次发牌时结束 | [两局验收](../client/e2e/sprint6.e2e.js)推进到第二局结算，覆盖掉线者从原链接恢复原座、清除旧身份与历史。[AV-033](issues/AV-033.md) 覆盖全桌离线休息后重开原链接 |
| TABLE-06 | History 默认安全，身份需主动翻牌。终局默认列出角色，查历史时底页可能仍然亮牌。任务首次打开和刺杀默认界面会显示与身份相关的操作 | [AV-026](issues/AV-026.md) · [AV-030](issues/AV-030.md) · [AV-032](issues/AV-032.md)。沿用 [phone](../client/e2e/phone.e2e.js) 和 [multiplayer](../client/e2e/multiplayer.e2e.js) 的退出、重连和网络字段检查 |
| TABLE-07 | 大厅可踢离线席，练习局可替补，标准局在永久离席后一直等候 | [AV-029](issues/AV-029.md)，四位玩家回原大厅，无胜者和前局数据，还可清理该离线座 |
| TABLE-08 | 主流程及任务边界已有回归 | [rules](../client/e2e/rules.e2e.js)、[table](../client/e2e/table.e2e.js)、[multiplayer](../client/e2e/multiplayer.e2e.js)；6 人平票五次、7 人第四任务一张与两张失败牌、五人完成刺杀 |
| TABLE-09 | 过去只有浏览器模拟，缺少微信真机记录 | [AV-031](issues/AV-031.md)，执行环境待真机；浏览器会话、网络与生命周期模拟已纳入回归 |
| TABLE-10 | 世界观和终局页已有界面；无长期战报、账号、好友、ELO 或大厅 | 后续路线，见[规格](TABLE_EXPERIENCE.md) |

## 回归入口

本轮以五个独立浏览器上下文测试完整两局，先完成三次成功任务和刺杀，再经原邀请恢复离线座位，第二局由五次拒绝结束。触控和指针操作均在浏览器模拟下验证。WebKit 首次运行在拖动后的下一次点击被拦截，测试改为等待座位动画结束，随后连续两次通过。修复前的不同身份与队长均按实际分配验证。

本地回归通过，服务端 71 项、前端 29 项、生产构建、Chrome 44 项、WebKit 25 项、独立进程重启 1 项。各引擎部分场景重叠。见[逐项回归记录](../artifacts/table-regression.txt)。

常规 Playwright 发现所有 `*.e2e.js`，iPhone 模拟 WebKit 配置包含本轮验收与已有手机版回归。两局用例中的五名玩家各自使用独立存储，测试期间通过正常页面操作加入、拖动、查票、验证身份、回到原座并玩完两局。随机首任另以 16 局 Socket.IO 端到端测试防止固定首任，同时校验不改变玩家座次。相邻两次抽中相同首任是合法结果。单机进程重启使用独立临时快照目录。

```sh
npm --prefix server test
npm --prefix client test
npm --prefix client run build
npm --prefix client run test:e2e -- --trace off
npm --prefix client run test:e2e -- --config playwright.webkit.config.js --trace off
npm --prefix client run test:e2e -- --config playwright.restart.config.js --trace off
```

隐藏身份或不可见投票值以各方实际收到的公开 Socket.IO 数据为准。界面快照使用虚构玩家。曾用过的恢复码不会写进截图、证据或提交。使用 Playwright 的本地浏览器安装和测试机制。 [Playwright CI 文档](https://playwright.dev/docs/ci-intro)

[GitHub Actions 工作流](../.github/workflows/avalon-regression.yml) 将单测、构建、Chromium、WebKit 和服务端重启验收绑定到 PR 及 main 推送。首次运行发生在分支获验收并推送之后，是否配置为必备检查由仓库设置决定。

## 原型说明

原型在本地即可打开，包含邀请、排座、发牌与夜晚、组队、投票、历史和角色、重连、终局八个场景。六位数、房号、玩家及票数均为演示数据。中世纪宴厅插图由内置 ImageGen 生成，成品在 [round-table.jpg](design/round-table.jpg)。提示词如下。

> Stylized concept art for a mobile companion app prototype, a wide atmospheric banner crop. An original medieval Arthurian round-table meeting hall at dusk, seen from the end of a stone chamber looking across a broad circular dark oak table, with a single candlelit medieval chandelier and heraldic forest green banners, and tall arched leaded windows showing a blue dusk. Refined painterly realism, touches of warm brass and a muted dark pine-green cast, subtle film texture, controlled contrast. Empty hall without visible people or weapons. The bottom left is dark with clear space to overlay readable UI text outside the image. A cinematic 3:2 composition that also crops to a 2:1 banner. No text, no logos, no game cards, no border.
