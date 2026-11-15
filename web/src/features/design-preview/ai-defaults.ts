// 开发 UI 预览的默认正文示例；正式模板由 server/src/modules/ai/templates.ts 维护。
export const abilities = [
  {
    id: 'breakdown',
    name: '需求拆解',
    description: '把需求转化为可编辑的任务草稿',
    variables: ['requirement', 'project', 'linked_tasks'],
    template: `请根据当前需求给出可由小型研发团队执行的任务建议。
需求：{{requirement}}
项目背景：{{project}}
已有相关任务：{{linked_tasks}}

拆解原则：
1. 围绕可验收结果拆分，避免把每个按钮、字段或文件拆成独立任务；不要引入需求没有要求的新模块。
2. 合理覆盖必要的开发、测试与联调工作；已有任务不要机械重复，重叠内容需说明。
3. 建议 2–8 条任务，每条有明确标题、工作说明、建议优先级和可选估算工时；说明中可给验收建议和估算依据。
4. 估算缺少依据时留空并说明需要确认的信息，不假造团队产能、接口或技术现状。
5. 信息有缺口时在任务说明中列待确认点，不替用户作高风险业务决定。
请遵守系统规定的任务草稿输出结构；这些只是建议，由用户编辑确认后创建，不指定无权项目的负责人或迭代。`,
  },
  {
    id: 'report',
    name: '项目周报',
    description: '基于事实进展，整理项目总结与建议',
    variables: ['project', 'period', 'progress_summary', 'risk_summary', 'time_summary'],
    template: `请为研发团队生成简洁、客观、可执行的项目进展文字。
项目：{{project}}
统计区间：{{period}}
事实进展：{{progress_summary}}
规则风险：{{risk_summary}}
授权工时聚合：{{time_summary}}

分析原则：
1. 说明本期完成内容、截至区间末的进行中工作、阻塞与风险，再提出下期建议；无事实就明确无数据。
2. 只解释提供的数据，不编造完成项、原因、承诺或人员绩效评价。缺少原因时注明需团队确认。
3. 区间投入和任务累计估算偏差属于不同口径，不把本周工时减任务总估算称为节省或超支。
4. 工时未授权时不推测实际投入，不推测个人负载；不输出个人工时明细或备注。
5. 下期建议区分有数据依据的动作与待确认事项，不自动改日期、状态、负责人。
统计区块由系统展示，请只返回所需文字与建议，遵守固定输出结构；不要重写权威统计数字。`,
  },
  {
    id: 'risk',
    name: '风险建议',
    description: '解释规则风险，提出可执行的处置建议',
    variables: ['risk', 'task_summary', 'thresholds', 'project_deadline', 'time_summary'],
    template: `请针对选中的规则风险，提出供项目负责人判断的处置和排期建议。
选中风险：{{risk}}
必要任务信息：{{task_summary}}
规则阈值：{{thresholds}}
项目截止要求：{{project_deadline}}
授权工时聚合：{{time_summary}}

判断原则：
1. 先说明已知影响和紧急程度，再给处理优先级与理由；规则是否命中已经由系统决定，不重新否定或改写规则结果。
2. 优先给低成本、可撤销的建议，如确认阻塞原因、澄清范围、协调负责人；不要直接假定加班、增加人员或无限产能。
3. 排期建议应列所依据的截止要求和估算；缺少依赖、剩余工作或容量数据时，列需确认信息，不编造精确可交付日期。
4. 可给推荐方案及必要的取舍说明，明确这是建议，不是已执行决策；工时聚合未授权时不推测真实工时。
5. 不修改任务、负责人、迭代或截止日期，不访问其他项目，不执行任何工具。
按固定建议结构返回风险说明、建议优先级、建议动作、排期依据和待确认信息。`,
  },
] as const;
export type Ability = (typeof abilities)[number];
export type AbilityId = Ability['id'];
export interface AbilityConfig {
  enabled: boolean;
  model: string;
  prompt: string;
}
export const initialAbilityConfigs: Record<AbilityId, AbilityConfig> = {
  breakdown: { enabled: true, model: '团队通用模型', prompt: abilities[0].template },
  report: { enabled: true, model: '团队通用模型', prompt: abilities[1].template },
  risk: { enabled: true, model: '团队通用模型', prompt: abilities[2].template },
};
