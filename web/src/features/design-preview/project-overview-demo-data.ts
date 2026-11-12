import type { ProjectDashboard } from '@/features/projects';

export type OverviewScenario = 'single' | 'team' | 'large' | 'empty';
const names = [
  '演示负责人',
  '陈知远',
  '林沐',
  '许清禾',
  '周予安',
  '王子涵',
  '苏念',
  '赵一鸣',
  '顾星辰',
  '李思源',
  '唐可欣',
  '宋嘉宁',
  '沈亦舟',
  '郑舒然',
  '欧阳明月',
];
const counts = [21, 17, 15, 13, 11, 9, 8, 7, 6, 5, 4, 4, 3, 2, 1];
const estimates = [92, 80, 69, 58, 48, 40, 36, 32, 24, 24, 20, 16, 12, 8, 4];
const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;

export function overviewDemoData(scenario: OverviewScenario, offset: number): ProjectDashboard {
  const empty = scenario === 'empty';
  const single = scenario === 'single';
  const factor = scenario === 'large' ? 6 : 1;
  const members = empty
    ? []
    : single
      ? [
          {
            userId: id(100),
            displayName: '演示负责人',
            taskCount: 10,
            unestimatedTaskCount: 0,
            estimateHours: '50',
          },
        ]
      : Array.from({ length: scenario === 'large' ? 45 : 15 }, (_, index) => {
          const local = index % 15;
          const multiplier = Math.floor(index / 15) + 1;
          return {
            userId: id(index + 100),
            displayName:
              index < 15
                ? (names[local] ?? '项目成员')
                : `${names[local] ?? '项目成员'}（协作组${multiplier}）`,
            taskCount: (counts[local] ?? 0) * multiplier,
            unestimatedTaskCount: index % 4 === 0 ? multiplier : 0,
            estimateHours: String((estimates[local] ?? 0) * multiplier),
          };
        });
  const unfinished = members.reduce((sum, member) => sum + member.taskCount, 0);
  const done = empty ? 0 : single ? 9 : 112 * factor;
  const cancelled = empty ? 0 : single ? 1 : 2 * factor;
  const effective = unfinished + done;
  const riskNames = [
    'overdue',
    'blocked',
    'overload',
    'requirement_without_tasks',
    'project_due',
    'overtime',
  ] as const;
  const riskCounts = (
    empty ? [0, 0, 0, 0, 0, 0] : single ? [2, 1, 1, 0, 0, 0] : [8, 5, 3, 1, 0, 1]
  ).map((value) => value * factor);
  return {
    projectId: id(10),
    dataAsOf: '2026-10-30T05:07:00Z',
    timezone: 'Asia/Shanghai',
    scope: { iteration: null, unplanned: false, assignee: null, unassigned: false },
    timeTrend: empty ? [] : [{ date: '2026-10-30', hours: String(single ? 8 : 132 * factor) }],
    statusDistribution: {
      todo: empty ? 0 : single ? 7 : 83 * factor,
      in_progress: empty ? 0 : single ? 2 : 31 * factor,
      blocked: empty ? 0 : single ? 1 : 12 * factor,
      done,
      cancelled,
    },
    completion: { done, effective, cancelled, rate: effective ? String(done / effective) : '0' },
    load: {
      basis: 'current_project_unfinished_tasks',
      items: members.slice(offset, offset + 15),
      total: members.length,
      offset,
      limit: 15,
    },
    time: {
      dateRange: { startDate: '2026-10-26', endDate: '2026-11-01' },
      totalHours: String(empty ? 0 : single ? 8 : 132 * factor),
      taskHours: String(empty ? 0 : single ? 8 : 112 * factor),
      nonTaskHours: String(empty || single ? 0 : 16 * factor),
      cancelledTaskHours: String(empty || single ? 0 : 4 * factor),
      cumulative: {
        label: '整个任务累计',
        active: {
          taskCount: effective,
          estimateHours: String(empty ? 0 : single ? 108 : 1480 * factor),
          actualHours: String(empty ? 0 : single ? 8 : 792 * factor),
          deviationHours: String(empty ? 0 : single ? -100 : -688 * factor),
          deviationApplicable: true,
        },
        cancelled: {
          taskCount: cancelled,
          estimateHours: String(empty ? 0 : single ? 4 : 16 * factor),
          actualHours: String(empty || single ? 0 : 4 * factor),
          deviationHours: String(empty ? 0 : single ? -4 : -12 * factor),
          deviationApplicable: true,
        },
        unestimated: {
          taskCount: empty || single ? 0 : 11 * factor,
          estimateHours: '0',
          actualHours: String(empty || single ? 0 : 24 * factor),
          deviationHours: '0',
          deviationApplicable: false,
        },
      },
    },
    risks: {
      total: riskCounts.reduce((sum, value) => sum + value, 0),
      counts: Object.fromEntries(riskNames.map((name, index) => [name, riskCounts[index] ?? 0])),
      preview: empty
        ? []
        : [
            {
              type: 'blocked',
              title: '工单来源渠道映射',
              owner: '演示负责人',
              dueDate: '2026-10-28',
              reason: '等待运营提供最终渠道字典与历史别名对照',
              subjectType: 'task',
            },
            {
              type: 'overdue',
              title: '补充接口异常分支测试',
              owner: '陈知远',
              dueDate: '2026-10-27',
              reason: null,
              subjectType: 'task',
            },
            {
              type: 'overdue',
              title: '完善跨组织数据导入与字段校验的异常恢复流程',
              owner: '林沐',
              dueDate: '2026-10-28',
              reason: null,
              subjectType: 'task',
            },
            {
              type: 'overload',
              title: '演示负责人',
              owner: '演示负责人',
              dueDate: null,
              reason: null,
              subjectType: 'user',
            },
          ].map((item, index) => ({
            type: item.type as 'blocked' | 'overdue' | 'overload',
            subject: {
              id: id(200 + index),
              title: item.title,
              type: item.subjectType as 'task' | 'user',
            },
            assignee: { id: id(100 + index), displayName: single ? '演示负责人' : item.owner },
            dueDate: item.dueDate,
            blockedReason: item.reason,
            taskCount: null,
            unestimatedTaskCount: null,
            estimateHours: null,
            actualHours: null,
            deviationHours: null,
          })),
    },
    recent: empty
      ? []
      : [
          ['task', '保存历史周报与请求回查', 'cancelled', '2026-10-29T09:49:00Z'],
          ['requirement', '账号权限与组织切换', 'confirmed', '2026-10-29T05:30:00Z'],
          ['requirement', '周报自动汇总与 Markdown 导出', 'draft', '2026-10-29T05:25:00Z'],
          ['task', '补充权限组合场景测试', 'done', '2026-10-28T04:00:00Z'],
          ['task', '补充周报生成验收测试', 'todo', '2026-10-28T04:00:00Z'],
          ['task', '接入 AI 文字组织与降级处理', 'todo', '2026-10-28T04:00:00Z'],
          ['task', '导入性能基准测试', 'done', '2026-10-27T04:00:00Z'],
          ['task', '生成 Markdown 模板与复制功能', 'todo', '2026-10-27T04:00:00Z'],
          ['task', '定义周报统计区间与指标口径', 'todo', '2026-10-27T04:00:00Z'],
          ['task', '跨组织数据隔离校验', 'done', '2026-10-27T04:00:00Z'],
        ].map((entry, index) => ({
          type: entry[0] === 'requirement' ? 'requirement' : 'task',
          id: id(300 + index),
          title: entry[1] ?? '',
          status: entry[2] ?? 'todo',
          updatedAt: entry[3] ?? '2026-10-27T04:00:00Z',
        })),
  };
}
