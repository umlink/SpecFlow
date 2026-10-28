import { Bot, Clock3, LayoutDashboard, PanelsTopLeft } from 'lucide-react';

export const previewPages = [
  { id: 'workbench', title: '工作台', icon: LayoutDashboard, section: '概览' },
  { id: 'tasks', title: '项目任务', icon: PanelsTopLeft, section: '项目' },
  { id: 'time', title: '我的工时', icon: Clock3, section: '个人' },
  { id: 'ai', title: 'AI 设置', icon: Bot, section: '组织设置' },
] as const;

export type Screen = (typeof previewPages)[number]['id'];
export const previewPath = (screen: Screen) => '/design-preview/' + screen;

export const statuses = {
  todo: { name: '待办', className: 'neutral' },
  doing: { name: '进行中', className: 'info' },
  blocked: { name: '阻塞', className: 'warning' },
  done: { name: '已完成', className: 'success' },
} as const;

export type TaskStatus = keyof typeof statuses;
export interface PreviewTask {
  id: string;
  title: string;
  status: TaskStatus;
  priority: 'P1' | 'P2' | 'P3';
  owner: string;
  due: string;
  estimate: number;
  comments: number;
  requirement: string;
  description: string;
}

export const tasks: PreviewTask[] = [
  {
    id: 'AF-128',
    title: '实现需求详情页与 Markdown 编辑',
    status: 'doing',
    priority: 'P1',
    owner: '林沐',
    due: '2026-10-28',
    estimate: 12,
    comments: 4,
    requirement: '需求管理与团队协作',
    description:
      '将需求描述、关联任务和讨论整合到同一个详情视图。编辑状态保留当前草稿，保存冲突时提示重新核对内容。',
  },
  {
    id: 'AF-126',
    title: '任务看板状态切换与冲突反馈',
    status: 'doing',
    priority: 'P1',
    owner: '陈晨',
    due: '2026-10-29',
    estimate: 8,
    comments: 2,
    requirement: '任务执行与进度跟踪',
    description: '四列看板与列表共享任务状态。状态冲突后回到最新结果，并保留用户筛选条件。',
  },
  {
    id: 'AF-131',
    title: '补充工时周视图的日期校验',
    status: 'todo',
    priority: 'P2',
    owner: '林沐',
    due: '2026-10-30',
    estimate: 6,
    comments: 0,
    requirement: '工时记录与统计',
    description: '限制未来工作日期，按组织设置校验最小步长和单日上限，字段错误在原位展示。',
  },
  {
    id: 'AF-133',
    title: '组织成员邀请的失效状态设计',
    status: 'todo',
    priority: 'P2',
    owner: '周然',
    due: '2026-10-30',
    estimate: 4,
    comments: 1,
    requirement: '组织与成员管理',
    description: '区分邀请过期、撤销和已使用状态，提供清晰的下一步说明。',
  },
  {
    id: 'AF-135',
    title: '统一空状态与错误反馈组件',
    status: 'todo',
    priority: 'P3',
    owner: '林沐',
    due: '2026-11-02',
    estimate: 4,
    comments: 0,
    requirement: '界面一致性',
    description: '用统一的图标、标题、说明和恢复操作覆盖加载、空、失败和无权场景。',
  },
  {
    id: 'AF-122',
    title: '确认七牛私有空间访问配置',
    status: 'blocked',
    priority: 'P1',
    owner: '林沐',
    due: '2026-10-27',
    estimate: 3,
    comments: 6,
    requirement: '私有附件接入',
    description:
      '等待部署方提供测试 Bucket 与 HTTPS 私有域名。获得配置后验证应用代理取流及撤权行为。',
  },
  {
    id: 'AF-124',
    title: '补齐任务详情的键盘访问',
    status: 'doing',
    priority: 'P2',
    owner: '周然',
    due: '2026-10-30',
    estimate: 5,
    comments: 2,
    requirement: '可访问性基础',
    description: '核对弹窗焦点、Esc 行为以及图标按钮的可访问名称。',
  },
  {
    id: 'AF-119',
    title: '建立前后端接口类型生成链',
    status: 'done',
    priority: 'P1',
    owner: '陈晨',
    due: '2026-10-26',
    estimate: 8,
    comments: 3,
    requirement: '工程初始化',
    description: '从后端 Controller 和 DTO 导出契约，前端从快照生成类型，保持来源清楚。',
  },
  {
    id: 'AF-117',
    title: '确定基础组件与主题变量',
    status: 'done',
    priority: 'P2',
    owner: '林沐',
    due: '2026-10-26',
    estimate: 4,
    comments: 1,
    requirement: '设计系统基础',
    description: '使用 shadcn/ui base 中性色，统一按钮、边框、字体与状态颜色。',
  },
  {
    id: 'AF-116',
    title: '整理项目与租户权限矩阵',
    status: 'done',
    priority: 'P2',
    owner: '周然',
    due: '2026-10-26',
    estimate: 4,
    comments: 0,
    requirement: '权限边界',
    description: '明确平台、组织、项目三级作用域，组织管理者访问项目仍需成员资格。',
  },
];

export interface TimeEntry {
  id: string;
  taskId: string;
  date: string;
  hours: number;
  note: string;
}
export const initialEntries: TimeEntry[] = [
  { id: 'time-1', taskId: 'AF-128', date: '2026-10-26', hours: 4, note: '详情布局与编辑状态设计' },
  { id: 'time-2', taskId: 'AF-128', date: '2026-10-27', hours: 5, note: 'Markdown 编辑交互' },
  { id: 'time-3', taskId: 'AF-128', date: '2026-10-28', hours: 3, note: '补充保存反馈' },
  { id: 'time-4', taskId: 'AF-117', date: '2026-10-26', hours: 3.5, note: '基础主题与组件对齐' },
  { id: 'time-5', taskId: 'AF-131', date: '2026-10-27', hours: 1.5, note: '日期规则核对' },
  { id: 'time-6', taskId: 'AF-131', date: '2026-10-28', hours: 1.5, note: '周视图交互设计' },
];

export const week = [
  { date: '2026-10-26', label: '周一', short: '10.26' },
  { date: '2026-10-27', label: '周二', short: '10.27' },
  { date: '2026-10-28', label: '周三', short: '10.28' },
  { date: '2026-10-29', label: '周四', short: '10.29' },
  { date: '2026-10-30', label: '周五', short: '10.30' },
  { date: '2026-10-31', label: '周六', short: '10.31' },
  { date: '2026-11-01', label: '周日', short: '11.01' },
];
export const previewToday = '2026-10-28';
