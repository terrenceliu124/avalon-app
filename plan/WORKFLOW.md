# Avalon 开发协作流程（试行版）

## 每次任务

1. 用一句话描述玩家遇到的问题。写出谁在什么阶段操作、预期看到什么、其他玩家应该看到什么。只在存在产品取舍时向项目负责人确认。
2. 在项目根目录检查 `git status -sb` 和当前提交。保留已有改动。从已确认的基线创建 `codex/<topic>` 分支，一个分支解决一个问题。
3. 修复缺陷时先复现，记录失败用例。涉及 Socket.IO 时列出事件发送者、接收者和可见字段，同时检查重连路径。服务端负责规则和权限，客户端负责交互与呈现。
4. 先跑相关测试，再在根目录运行下面三项检查。与任务开始时的结果比较，分别列出新增失败、已有失败和未验证项。

```sh
npm --prefix server test
npm --prefix client test
npm --prefix client run build
```

## 本地验收

首次设置或锁文件变化后，在对应目录用 npm ci 安装依赖。在两个终端分别运行 `npm --prefix server start` 和 `npm --prefix client run dev`，访问 http://localhost:5173 。

- 界面改动用手机宽度验证长内容、触控、滚动和关闭操作。
- 多人改动用两个独立浏览器会话分别扮演房主和玩家。需要开局时用机器人补位。验证双方状态、刷新重连和非房主操作限制。
- 隐藏信息改动检查各接收者实际收到的事件字段，包括开局、重连与终局。测试报告使用虚构数据。

## 交付与发布

每次交付写明改了什么、验证结果、如何体验、剩余风险。按需更新 plan/STATUS.md。用户验收本次改动后自动提交并推送任务分支。按需创建草稿 PR。合并 main 单独决定，只有用户明确要求上线时才部署。

发布前检查是否有进行中的房间。Sprint 4 及更早版本的房间保存在进程内，重启会清空对局。记录上一版本，发布后验证健康检查、建房、加入和重连。回滚代码无法恢复已丢失的对局。

## 协作方式

小改动直接实现，大功能先讨论方案。大幅视觉调整先提供设计预览，确认后实现。分支命名和语言约定见 [AGENTS.md](../AGENTS.md)。纯文档任务检查链接、内容一致性和 Git 差异即可。

## 多人浏览器回归

涉及玩家可见信息、多人操作或重连的改动，优先用 Playwright 复现问题，再运行修复后的同一用例。使用独立浏览器上下文模拟每名玩家，检查页面和 Socket.IO 响应。按事件或页面状态等待，避免用固定延时猜测同步进度。

在项目根目录运行以下命令。默认使用本机 Chrome，测试会临时启动 5179 和 3109 端口，无需先启动开发服务。

```sh
npm --prefix client run test:e2e
npm --prefix client run test:e2e -- --headed
npm --prefix client run test:e2e -- --repeat-each=3
```

没有本机 Chrome 时，可在 client 目录运行 `npx playwright install chromium`，然后用 `E2E_CHANNEL=chromium npm run test:e2e`。失败时在 client 目录用 `npx playwright show-trace <trace.zip 路径>` 查看各玩家页面、操作和网络记录。追踪文件可能包含测试身份信息，仅在本地排查。

复现新问题时记录人数、角色配置、房主和队长、任务轮次、各方操作顺序、谁刷新或离线，以及各自预期和实际看到的内容。回归用例放在 client/e2e，文件名以 .e2e.js 结尾。

## 双代理工单流程

用户要求排查、修复或进行版本回归时，由主代理组织以下步骤。默认使用仓库内的 [工单列表](BUGS.md) 和 plan/issues/AV-NNN.md，按既有编号去重。复用已有代理时先确认任务边界。

1. **QA 子代理**检查当前状态和测试基线，优先复现多人问题。写明影响、优先级、版本、角色与人数、操作顺序、预期和实际结果、验收条件。先保存 Before，再把工单标为「已复现」交给修复代理。未能复现的记录标为「待复现」，写清缺失条件。
2. **修复子代理**读取已复现工单，补充能失败的回归用例，做最小修改。运行目标用例、前后端测试、构建及相关 E2E。记录结果并交给 QA 复验。避免修改原始证据和无关文件。
3. **QA 子代理**使用相同场景、设备尺寸、数据条件重跑，独立保存 After。失败则带证据退回修复代理。对随机身份按角色断言，记录条件差异。
4. **主代理**核对差异、工单与证据，将通过的工单标为「待验收」。向用户展示重要问题修复前后对比，验收后按交付约定归档。功能取舍、不可逆操作、上线分别交由用户决定。

### 证据标准

每张工单保留 artifacts/AV-NNN/ 目录和相对链接。P0、P1、隐私、对局结果、数据丢失和用户指定的问题逐项展示。界面问题配同尺寸截图或录屏，网络问题配脱敏事件字段和逐玩家统计，测试问题配前后日志、断言变化和真实页面验证。区分旧版本重放、原始现场与模拟数据。无法获得修复前证据时明确标注，不补造现场。只保存虚构玩家数据，避免提交密钥、会话凭证、未经检查的追踪包或个人路径。

每次汇报说明复现步骤、玩家影响、Before / After 链接、测试结果及尚未覆盖的环境。测试通过不代表已上线。

## 重连和管理权限回归

运行 `npm --prefix client run test:e2e -- auth.e2e.js recovery.e2e.js admin.e2e.js`。管理测试使用独立的临时口令。原标签页的 sessionStorage 持有当前座位凭证，测试报告只保留验证结果。同一浏览器保存四小时的离线恢复凭证，失去网站存储或换设备后无法按昵称恢复。

发布前确认旧对局结束，在服务端密钥配置中设置新的 DEV_PASSKEY 并停用历史值。未设置或为空白时管理工具不可用。发布后用虚构房间验证登录、断线锁定并重新登录。管理员和开发者使用同一权限，普通玩家无需管理口令。

## 线下聚会体验

优先处理整桌停滞、掉线后丢座位、误关标签页、身份意外公开、重复计票等影响一局能否继续的问题。以独立浏览器会话验证其他玩家看到的状态。模拟结果与真机结果分开说明，真机重点关注切换聊天应用、系统锁屏、网络切换及夜间语音。

运行 `npm --prefix client run test:e2e -- phone.e2e.js party.e2e.js`。默认测试把房主宽限期加速至 5 秒，运行 `REAL_GRACE=1 npm --prefix client run test:e2e -- party.e2e.js -g "host transfer"` 使用服务端默认宽限期。仅在重新采集证据时设置 PHONE_EVIDENCE 或 QA_STAGE，保留早期报告。

## Sprint 4 复验

在项目根目录运行 `npm --prefix client run test:e2e -- absence.e2e.js interruptions.e2e.js host-audio.e2e.js multiplayer.e2e.js --trace off`。对比基线为 01ca0cb。只有重新采集时才设置 ABSENCE_EVIDENCE 和 INTERRUPTION_STAGE，值为 before 或 after。基线使用单独目录运行同一测试，指定 EVIDENCE_DIR 和 INTERRUPTION_DIR 到对应证据目录。测试数据全部为虚构玩家。

房主替换入口默认等待 60 秒；自动化测试用 BOT_GRACE_MS 缩短到 1 秒。全员离线测试仅在独立服务端触发模拟时钟清理。夜间暂停测试验证实际媒体元素状态、交接与进度。真机验收还需检查真实来电、锁屏、蓝牙设备和切换应用。

## 第五轮复验

本地启动默认用 server/.avalon-data，目录含个人凭证和未公开牌面，不上传，不放在静态目录。AVALON_DATA_DIR 可指定私有目录，空字符串仅用于隔离的无持久化测试。快照由单进程独占，提交完成后才回复玩家。落盘失败或无法识别快照会终止进程，先保留原件排查。恢复时所有真人视为离线，按原凭证验证后归座。空房时间依据最后一次变更或每分钟心跳估算，可能提前约一分钟。

从项目根目录运行以下命令。WebKit 使用项目依赖缓存，手机模拟不等同于真机验收。

```sh
npm --prefix client run test:e2e -- --config playwright.restart.config.js
export PLAYWRIGHT_BROWSERS_PATH="$PWD/client/node_modules/.cache/browsers"
client/node_modules/.bin/playwright install webkit
npm --prefix client run test:e2e -- --config playwright.webkit.config.js
RESTART_WEBKIT=1 npm --prefix client run test:e2e -- --config playwright.restart.config.js
node artifacts/sprint5-report.cjs
```

在独立基线使用同一测试，TABLE_STAGE 和 RESTART_EVIDENCE 分别控制聚会与重启证据采集，值为 before 或 after。仅使用虚构玩家。

Fly 配置预留 sjc 单机挂载 avalon_data 到 /data，快照路径 /data/avalon/rooms.json。首次启用前核实机器和卷的区域及挂载，不允许两个进程共用同一快照。未授权发布时不创建线上资源。未来发布验证应在隔离环境先测重启，线上仅做无破坏性检查。
