/** Examples use syntax supported by the pinned Mermaid runtime. */
export const mermaidTemplates = [
  { label: '流程图', source: 'flowchart TD\n  A[开始] --> B[处理]\n  B --> C[结束]' },
  {
    label: '时序图',
    source:
      'sequenceDiagram\n  participant U as 用户\n  participant S as 服务\n  U->>S: 提交请求\n  S-->>U: 返回结果',
  },
  {
    label: '类图',
    source:
      'classDiagram\n  class Project {\n    +String name\n    +addTask()\n  }\n  class Task {\n    +String title\n    +complete()\n  }\n  Project "1" --> "*" Task : contains',
  },
  {
    label: '状态图',
    source:
      'stateDiagram-v2\n  [*] --> 待办\n  待办 --> 进行中\n  进行中 --> 已完成\n  已完成 --> [*]',
  },
  {
    label: '实体关系图',
    source:
      'erDiagram\n  PROJECT ||--o{ TASK : contains\n  PROJECT {\n    string id PK\n    string name\n  }\n  TASK {\n    string id PK\n    string title\n    string projectId FK\n  }',
  },
  {
    label: '甘特图',
    source:
      'gantt\n  title 项目计划示例\n  dateFormat YYYY-MM-DD\n  section 交付\n  需求分析 :a1, 2026-11-01, 3d\n  开发实现 :a2, after a1, 5d\n  测试验收 :after a2, 2d',
  },
  { label: '饼图', source: 'pie title 工作分布示例\n  "开发" : 60\n  "测试" : 25\n  "评审" : 15' },
  {
    label: '思维导图',
    source:
      'mindmap\n  root((项目计划))\n    需求\n      用户场景\n      验收标准\n    开发\n      前端\n      后端\n    测试',
  },
] as const;
