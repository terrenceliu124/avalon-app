# 项目状态

当前基线为 main 的 v0.3（977eece）。已实现从建房、角色分配、夜晚、组队、投票、任务到刺杀和终局的流程。完整多人流程尚待实机验收。

## 最近一次本地验证

- 后端 Jest 通过 37/37，覆盖 gameLogic 和 gameManager。
- 前端 Vitest 通过 26/31。5 项失败均在 InfoPanelScrollability.test.js，详见[已知问题](BUGS.md)。
- 前端生产构建、首页响应和 Socket.IO 握手通过。未验证线上部署。

## 下一步

优先处理开局和重连时的身份信息隔离。按[开发流程](WORKFLOW.md)执行，具体顺序见[待办](BACKLOG.md)。原有[功能清单](FEATURE_LIST.md)仍需逐项核对。
