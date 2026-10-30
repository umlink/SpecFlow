# 工作台实际业务页重排 v1

2026-10-30，沿用用户认可的我的工时页面风格。白底、中性色、原组件和字体保持；轻量四项概况之后依次是满宽的我的任务、我的需求、最近动态。任务行按名称/项目、状态、优先级、截止日排列，窄屏保留可读换行。

现有四类分组、全部任务、URL 游标与分页、原服务端计数和授权范围均保留。没有从前五条制造比例或趋势，没有新接口或真实数据写入。

实际版本直接迭代业务源码，保留历史 04/05 预览：

- [页面](../../../../web/src/features/workbench/workbench-page.tsx)
- [任务行](../../../../web/src/features/workbench/workbench-items.tsx)
- [概况、需求与动态](../../../../web/src/features/workbench/workbench-sections.tsx)
- [变更与验证记录](../../../../.project-flow/changes/frontend-login-workbench.md)
- [初版布局截图](../../../../.project-flow/evidence/workbench-redesign-browser/workbench-real-1440.png)

初版布局已通过工作台 10 项单元/组件测试、7 项浏览器 Mock 用例与三档桌面检查。后续按用户反馈将指标名称统一为 13px/600/正文深色，并同步工时页相似摘要；最后这轮微调按要求不验证，截图并非最终深色字样的验收证据。当前局部迭代中，尚未宣称整套 DESIGN.md 获最终批准。
