# 本地 Markdown 工单

每项功能使用一个 `.scratch/<feature-slug>/` 目录。

- 规格写在 `.scratch/<feature-slug>/spec.md`。
- 实现工单写在 `.scratch/<feature-slug>/issues/<NN>-<slug>.md`。从 `01` 开始编号，每张工单一个文件。
- 在工单顶部附近用 `Status:` 记录分诊状态，取值见 `triage-labels.md`。
- 将评论和讨论记录追加到工单末尾的 `## Comments` 下。

技能要求发布到工单跟踪器时，按上述路径创建 Markdown 文件，按需创建目录。技能要求读取工单时，按给定路径读取，或在当前功能的 `issues/` 目录中按编号查找。

## Wayfinding operations

- 地图保存在 `.scratch/<effort>/map.md`，记录笔记、已做决定和待澄清事项。
- 子工单保存在 `.scratch/<effort>/issues/<NN>-<slug>.md`。正文记录待解决的问题，`Type:` 取值为 `research`、`prototype`、`grilling` 或 `task`。
- 用 `Blocked by: NN, NN` 记录依赖。列出的工单全部标为 `resolved` 时，当前工单可开始。
- 按编号选择首个仍开放、无阻塞且未认领的工单。开始工作前保存 `Status: claimed`。
- 完成后，在 `## Answer` 下追加答案，将状态设为 `Status: resolved`，再把结论和工单链接追加到地图的已做决定部分。
