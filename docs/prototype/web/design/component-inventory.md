# 组件盘点

| 元素                 | 决策  | 实现边界                                           |
| -------------------- | ----- | -------------------------------------------------- |
| 操作按钮             | reuse | `web/src/components/ui/button.tsx`，保持 base-nova |
| 主题与字体           | reuse | globals.css 的 neutral token；中文系统字体回退     |
| 图标                 | reuse | 已安装 lucide-react                                |
| 应用外壳、导航       | new   | 原型局部组件，四页导航读取同一元信息               |
| 状态标签、头像、页头 | new   | 四页共享的原型组件；不绑定业务请求                 |
| 任务详情 Dialog      | new   | 原生 dialog，焦点管理、Esc、全屏与查询参数         |
| 任务卡片/列表        | new   | 当前无业务组件；同一静态数据，支持筛选             |
| 工时网格             | new   | 行为专属页面；累计由演示记录计算                   |
| 设置编辑/录入表单    | new   | RHF + Zod；本地校验；不写 API                      |
| 反馈与状态画面       | new   | 加载、空、错误、无权；仅开发预览控制               |

不新增品牌色或全局 token；语义色在原型样式中有名定义，使用蓝/橙/绿区分进行/阻塞/完成。

## 2026-10-30 我的工时实际业务页增量

- reuse：现有 Button/Dialog/Table/Empty、TimeEntriesPanel、工时 API/query 与精确小时换算。
- extend：TimeEntryDialog 增加可选默认打开、隐藏内部触发器和关闭回调，保留原保护行为与其他调用默认值。
- new：本页 DailyTimeOverview、TimeWorkList、TimeWeekTable 为纯展示组合，采用真实已有工时响应；项目选择和明细组合留在 timesheets feature，不引入全局报表配置组件。
