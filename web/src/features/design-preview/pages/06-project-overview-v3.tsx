import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowDown,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  FolderKanban,
  ListChecks,
  RefreshCw,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import '../project-overview-preview.css';
import '../project-overview-v2.css';
import '../project-overview-v3.css';

type Scenario = 'single' | 'team' | 'large' | 'empty';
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
const taskCounts = [21, 17, 15, 13, 11, 9, 8, 7, 6, 5, 4, 4, 3, 2, 1];
const estimateHours = [92, 80, 69, 58, 48, 40, 36, 32, 24, 24, 20, 16, 12, 8, 4];
const number = new Intl.NumberFormat('zh-CN');
const recent = [
  ['任务', '保存历史周报与请求回查', '已取消', 'cancelled', '10月29日 17:49'],
  ['需求', '账号权限与组织切换', '已确认', 'confirmed', '10月29日 13:30'],
  ['需求', '周报自动汇总与 Markdown 导出', '草案', 'todo', '10月29日 13:25'],
  ['任务', '补充权限组合场景测试', '已完成', 'done', '10月28日 12:00'],
  ['任务', '补充周报生成验收测试', '待办', 'todo', '10月28日 12:00'],
  ['任务', '接入 AI 文字组织与降级处理', '待办', 'todo', '10月28日 12:00'],
  ['任务', '导入性能基准测试', '已完成', 'done', '10月27日 12:00'],
  ['任务', '生成 Markdown 模板与复制功能', '待办', 'todo', '10月27日 12:00'],
  ['任务', '定义周报统计区间与指标口径', '待办', 'todo', '10月27日 12:00'],
  ['任务', '跨组织数据隔离校验', '已完成', 'done', '10月27日 12:00'],
] as const;
function scenarioData(scenario: Scenario) {
  const members =
    scenario === 'empty'
      ? []
      : scenario === 'single'
        ? [{ id: 'single', name: '演示负责人', count: 10, estimate: 50, unestimated: 0 }]
        : Array.from({ length: scenario === 'large' ? 45 : 15 }, (_, index) => {
            const local = index % 15;
            const multiplier = Math.floor(index / 15) + 1;
            return {
              id: `member-${index}`,
              name:
                index < 15
                  ? (names[local] ?? '项目成员')
                  : `${names[local] ?? '项目成员'}（协作组${multiplier}）`,
              count: (taskCounts[local] ?? 0) * multiplier,
              estimate: (estimateHours[local] ?? 0) * multiplier,
              unestimated: index % 4 === 0 ? multiplier : 0,
            };
          }).sort((a, b) => b.count - a.count);
  const unfinished = members.reduce((sum, member) => sum + member.count, 0);
  const factor = scenario === 'large' ? 6 : 1;
  const empty = scenario === 'empty';
  const single = scenario === 'single';
  const statuses = [
    { label: '待办', count: empty ? 0 : single ? 7 : 83 * factor, tone: 'todo' },
    { label: '进行中', count: empty ? 0 : single ? 2 : 31 * factor, tone: 'progress' },
    { label: '阻塞', count: empty ? 0 : single ? 1 : 12 * factor, tone: 'blocked' },
    { label: '已完成', count: empty ? 0 : single ? 9 : 112 * factor, tone: 'done' },
    { label: '已取消', count: empty ? 0 : single ? 1 : 2 * factor, tone: 'cancelled' },
  ];
  const done = statuses[3]?.count ?? 0;
  const cancelled = statuses[4]?.count ?? 0;
  const effective = unfinished + done;
  const total = effective + cancelled;
  const riskCounts = (
    empty ? [0, 0, 0, 0, 0, 0] : single ? [2, 1, 1, 0, 0, 0] : [8, 5, 3, 1, 0, 1]
  ).map((value) => value * factor);
  const riskTotal = riskCounts.reduce((sum, count) => sum + count, 0);
  return {
    members,
    statuses,
    done,
    cancelled,
    effective,
    total,
    riskCounts,
    riskTotal,
    weekly: empty ? 0 : single ? 8 : 128 * factor,
    taskHours: empty ? 0 : single ? 8 : 112 * factor,
    nonTaskHours: empty || single ? 0 : 16 * factor,
    cancelledHours: empty || single ? 0 : 4 * factor,
    factor,
    empty,
    single,
  };
}
function SectionHeading({
  title,
  description,
  extra,
}: {
  title: string;
  description?: string;
  extra?: ReactNode;
}) {
  return (
    <header className="ov2-section-heading">
      <div>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {extra}
    </header>
  );
}

export function ProjectOverviewPreviewV3() {
  const [scenario, setScenario] = useState<Scenario>('team');
  const [page, setPage] = useState(0);
  const [state, setState] = useState<'default' | 'loading' | 'error'>('default');
  const [notice, setNotice] = useState('');
  const data = scenarioData(scenario);
  const pageSize = 15;
  const pages = Math.max(1, Math.ceil(data.members.length / pageSize));
  const visibleMembers = data.members.slice(page * pageSize, (page + 1) * pageSize);
  const maxLoad = Math.max(1, ...data.members.map((member) => member.count));
  const maxStatus = Math.max(1, ...data.statuses.map((item) => item.count));
  const rawStep = maxStatus / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = Math.max(1, Math.ceil(rawStep / magnitude) * magnitude);
  const statusDomain = Math.ceil(maxStatus / step) * step;
  const rate = data.effective ? Math.round((data.done / data.effective) * 100) : 0;
  const riskNames = ['逾期任务', '阻塞任务', '成员过载', '需求无任务', '项目临近截止', '工时超支'];
  function locate(id: string) {
    document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
  const cumulative = [
    [
      '有效任务',
      data.effective,
      data.empty ? 0 : data.single ? 108 : 1480 * data.factor,
      data.empty ? 0 : data.single ? 8 : 792 * data.factor,
      data.empty ? 0 : data.single ? -100 : -688 * data.factor,
    ],
    [
      '已取消任务',
      data.cancelled,
      data.empty ? 0 : data.single ? 4 : 16 * data.factor,
      data.cancelledHours,
      data.empty ? 0 : data.single ? -4 : -12 * data.factor,
    ],
    [
      '未估算任务',
      data.empty || data.single ? 0 : 11 * data.factor,
      0,
      data.empty || data.single ? 0 : 24 * data.factor,
      null,
    ],
  ] as const;
  return (
    <div className="ov-preview ov2-preview ov3-preview">
      <div className="ov2-design-bar">
        <span>项目概览 · 单列布局 v3</span>
        <label>
          评审场景
          <select
            aria-label="数据规模场景"
            value={scenario}
            onChange={(event) => {
              const value = event.target.value;
              if (
                value === 'single' ||
                value === 'team' ||
                value === 'large' ||
                value === 'empty'
              ) {
                setScenario(value);
                setPage(0);
              }
            }}
          >
            <option value="team">15 位成员 · 240 个任务</option>
            <option value="large">45 位成员 · 1,440 个任务</option>
            <option value="single">1 位成员 · 20 个任务</option>
            <option value="empty">空项目</option>
          </select>
        </label>
        <span>静态示例数据</span>
      </div>
      <main className="ov2-page">
        <header className="ov2-project-header">
          <div className="ov2-breadcrumb">
            项目
            <ChevronRight size={12} />
            <span>wktline专属团队</span>
          </div>
          <div className="ov2-project-line">
            <div>
              <div className="ov2-project-name">
                <h1>wktline专属团队</h1>
                <span className="ov2-key">WKTLINE</span>
                <span className="ov-badge" data-tone="progress">
                  <i />
                  进行中
                </span>
              </div>
              <p className="ov2-project-meta">
                <span>
                  <Users size={13} />
                  负责人 演示负责人
                </span>
                <span>
                  <CalendarDays size={13} />
                  未设置起止日期
                </span>
                <span className="ov2-description">后续补充描述信息</span>
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => setNotice('当前是概览设计稿，项目切换沿用现有业务。')}
            >
              <FolderKanban size={14} />
              切换项目
              <ChevronDown size={13} />
            </Button>
          </div>
          <nav className="ov2-nav" aria-label="项目导航">
            {['概览', '需求', '任务', '迭代', '风险', '周报', '工时', '设置'].map((label) => (
              <button
                key={label}
                type="button"
                aria-current={label === '概览' ? 'page' : undefined}
                onClick={() =>
                  label === '概览'
                    ? window.scrollTo({ top: 0 })
                    : setNotice(`此处仅设计概览；${label}仍使用现有页面。`)
                }
              >
                {label}
              </button>
            ))}
          </nav>
        </header>
        <div className="ov2-data-time">
          <p>
            <span />
            数据截至 10月30日 13:07 · 时区 Asia/Shanghai
          </p>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setState('default');
              setNotice('已重新展示静态示例数据。');
            }}
          >
            <RefreshCw size={13} />
            刷新概览
          </Button>
        </div>
        {state === 'default' ? (
          <>
            <section className="ov2-summary" aria-label="项目统计">
              {[
                {
                  label: '任务完成率',
                  value: rate,
                  unit: '%',
                  caption: `已完成 ${number.format(data.done)} / 有效 ${number.format(data.effective)}`,
                  target: 'ov2-delivery',
                  icon: ListChecks,
                },
                {
                  label: '本周实际工时',
                  value: data.weekly,
                  unit: 'h',
                  caption: `任务 ${number.format(data.taskHours)}h · 非任务 ${number.format(data.nonTaskHours)}h`,
                  target: 'ov2-time',
                  icon: Clock3,
                },
                {
                  label: '成员待办负载',
                  value: data.members.length,
                  unit: '人',
                  caption: '有未完成任务的成员数',
                  target: 'ov2-members',
                  icon: Users,
                },
                {
                  label: '规则风险',
                  value: data.riskTotal,
                  unit: '项',
                  caption: '按规则自动统计',
                  target: 'ov2-risks',
                  icon: CircleAlert,
                },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className="ov2-summary-item"
                  onClick={() => locate(item.target)}
                >
                  <span className="ov2-summary-label">
                    <item.icon size={14} />
                    {item.label}
                  </span>
                  <strong data-risk={item.target === 'ov2-risks' && data.riskTotal > 0}>
                    {number.format(item.value)}
                    <small>{item.unit}</small>
                  </strong>
                  <span className="ov2-summary-caption">
                    {item.caption}
                    <ArrowDown size={12} />
                  </span>
                </button>
              ))}
            </section>
            <div className="ov2-body" data-density={data.members.length <= 3 ? 'sparse' : 'full'}>
              <div className="ov2-main-column">
                <section className="ov2-delivery" id="ov2-delivery">
                  <SectionHeading
                    title="任务状态分布"
                    description="按任务当前状态统计"
                    extra={
                      <span className="ov2-total">
                        共 <b>{number.format(data.total)}</b> 个任务
                      </span>
                    }
                  />
                  {data.total ? (
                    <div
                      className="ov2-chart"
                      role="img"
                      aria-label={data.statuses
                        .map((item) => `${item.label}${item.count}项`)
                        .join('，')}
                    >
                      <div className="ov2-chart-grid" aria-hidden="true">
                        {[1, 0.75, 0.5, 0.25, 0].map((ratio) => (
                          <div key={ratio} style={{ top: `${(1 - ratio) * 100}%` }}>
                            <span>{number.format(Math.round(statusDomain * ratio))}</span>
                          </div>
                        ))}
                      </div>
                      <div className="ov2-columns">
                        {data.statuses.map((item) => (
                          <div className="ov2-chart-column" key={item.tone}>
                            <div className="ov2-chart-track">
                              <div
                                className="ov2-chart-bar"
                                style={{
                                  height: `${(item.count / statusDomain) * 100}%`,
                                  background: `var(--ov-${item.tone})`,
                                }}
                              >
                                <strong>{number.format(item.count)}</strong>
                              </div>
                            </div>
                            <span>{item.label}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="ov2-inline-empty">暂无任务，创建后将显示状态分布。</div>
                  )}
                  <p className="ov2-section-note">含已取消任务；取消任务不计入完成率分母。</p>
                </section>
                <section className="ov2-members" id="ov2-members">
                  <SectionHeading
                    title="成员负载"
                    description="仅统计当前项目未完成任务；成员负载不跨项目合并。"
                    extra={<span className="ov2-total">{data.members.length} 人</span>}
                  />
                  {data.members.length ? (
                    <>
                      <div className="ov2-member-table-wrap">
                        <table className="ov2-member-table">
                          <thead>
                            <tr>
                              <th scope="col">成员</th>
                              <th scope="col">
                                未完成任务<span>按任务数对比</span>
                              </th>
                              <th scope="col">未估算</th>
                              <th scope="col">估时</th>
                            </tr>
                          </thead>
                          <tbody>
                            {visibleMembers.map((member, index) => (
                              <tr key={member.id}>
                                <th scope="row">
                                  <span className="ov2-member-name">
                                    <span className="ov2-avatar" data-color={index % 4}>
                                      {member.name.slice(0, 1)}
                                    </span>
                                    <span>{member.name}</span>
                                  </span>
                                </th>
                                <td>
                                  <span className="ov2-member-count">
                                    <span className="ov2-member-track">
                                      <i style={{ width: `${(member.count / maxLoad) * 100}%` }} />
                                    </span>
                                    <b>{number.format(member.count)}</b>
                                  </span>
                                </td>
                                <td data-muted={member.unestimated === 0}>
                                  {member.unestimated ? member.unestimated : '—'}
                                </td>
                                <td>
                                  {number.format(member.estimate)}
                                  <span className="ov2-unit">h</span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <footer className="ov2-member-footer">
                        <span>
                          显示 {page * pageSize + 1}–
                          {Math.min((page + 1) * pageSize, data.members.length)} /{' '}
                          {data.members.length} 人
                        </span>
                        <div>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="上一页成员"
                            disabled={page === 0}
                            onClick={() => setPage((value) => value - 1)}
                          >
                            <ChevronLeft size={14} />
                          </Button>
                          <span>
                            {page + 1} / {pages}
                          </span>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="下一页成员"
                            disabled={page >= pages - 1}
                            onClick={() => setPage((value) => value + 1)}
                          >
                            <ChevronRight size={14} />
                          </Button>
                        </div>
                      </footer>
                    </>
                  ) : (
                    <div className="ov2-inline-empty">当前没有未完成任务，成员负载为空。</div>
                  )}
                </section>
              </div>
              <aside className="ov2-side-column" aria-label="风险与工时">
                <section className="ov2-risks" id="ov2-risks">
                  <SectionHeading
                    title="规则风险"
                    extra={<span className="ov2-risk-count">{data.riskTotal} 项</span>}
                  />
                  <p className="ov2-section-note ov2-risk-caption">
                    规则风险独立于 AI，不随 AI 开关关闭。
                  </p>
                  <dl className="ov2-risk-counts">
                    {riskNames.map((name, index) => (
                      <div key={name} data-active={(data.riskCounts[index] ?? 0) > 0}>
                        <dt>{name}</dt>
                        <dd>{data.riskCounts[index] ?? 0}</dd>
                      </div>
                    ))}
                  </dl>
                  {data.riskTotal ? (
                    <ul className="ov2-risk-items">
                      {[
                        {
                          type: '阻塞任务',
                          title: '工单来源渠道映射',
                          owner: '演示负责人',
                          due: '2026年10月28日',
                          reason: '等待运营提供最终渠道字典与历史别名对照',
                          subject: '任务',
                        },
                        {
                          type: '逾期任务',
                          title: '补充接口异常分支测试',
                          owner: '陈知远',
                          due: '2026年10月27日',
                          subject: '任务',
                        },
                        {
                          type: '逾期任务',
                          title: '完善跨组织数据导入与字段校验的异常恢复流程',
                          owner: '林沐',
                          due: '2026年10月28日',
                          subject: '任务',
                        },
                        {
                          type: '成员过载',
                          title: '演示负责人',
                          owner: '演示负责人',
                          subject: '成员',
                        },
                      ].map((item) => (
                        <li key={item.title}>
                          <div className="ov2-risk-item-top">
                            <span data-overdue={item.type === '逾期任务'}>{item.type}</span>
                            <small>{item.subject}</small>
                          </div>
                          <h3>{item.title}</h3>
                          <p>
                            负责人 {data.single ? '演示负责人' : item.owner}
                            {item.due && ` · 截止 ${item.due}`}
                          </p>
                          {item.reason && <p className="ov2-blocked-reason">原因 {item.reason}</p>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="ov2-inline-empty">当前没有规则命中的风险。</div>
                  )}
                  <p className="ov2-section-note">显示前 {data.riskTotal ? 4 : 0} 条</p>
                </section>
                <section className="ov2-time" id="ov2-time">
                  <SectionHeading title="本周工时" description="2026年10月26日 — 11月1日" />
                  <div className="ov2-time-total">
                    <span>总工时</span>
                    <strong>
                      {number.format(data.weekly)}
                      <small>h</small>
                    </strong>
                  </div>
                  <dl className="ov2-weekly-details">
                    {[
                      ['任务工时', data.taskHours],
                      ['非任务工时', data.nonTaskHours],
                      ['已取消任务', data.cancelledHours],
                    ].map(([label, hours]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>
                          {hours}
                          <small>h</small>
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <p className="ov2-time-scope">非独占统计，不同任务段不可相加。</p>
                  <div className="ov2-cumulative-title">
                    <h3>整个任务累计</h3>
                    <span>不受本周区间限制</span>
                  </div>
                  <div className="ov2-cumulative-wrap">
                    <table className="ov2-cumulative">
                      <thead>
                        <tr>
                          {['任务集', '任务数', '估时', '实际', '偏差'].map((label) => (
                            <th key={label} scope="col">
                              {label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {cumulative.map(([label, count, estimated, actual, deviation]) => (
                          <tr key={label}>
                            <th scope="row">{label}</th>
                            <td>{number.format(count)}</td>
                            <td>{number.format(estimated)}h</td>
                            <td>{number.format(actual)}h</td>
                            <td>
                              {deviation === null ? '不适用' : `${number.format(deviation)}h`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </aside>
            </div>
            <section className="ov2-updates">
              <SectionHeading title="最近更新" description="当前项目最近变化的任务与需求" />
              {data.empty ? (
                <div className="ov2-inline-empty">项目暂时没有可展示的更新。</div>
              ) : (
                <div className="ov2-updates-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">类型</th>
                        <th scope="col">名称</th>
                        <th scope="col">当前状态</th>
                        <th scope="col">更新时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recent.map(([type, title, status, tone, time]) => (
                        <tr key={title}>
                          <td>
                            <span className="ov2-update-type">
                              {type === '任务' ? (
                                <ListChecks size={13} />
                              ) : (
                                <FolderKanban size={13} />
                              )}
                              {type}
                            </span>
                          </td>
                          <th scope="row">{title}</th>
                          <td>
                            <span className="ov-badge" data-tone={tone}>
                              {tone === 'done' ? <Check size={12} /> : <i />}
                              {status}
                            </span>
                          </td>
                          <td>{time}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ) : (
          <div className="ov2-state" role="status">
            <CircleAlert size={24} />
            <h2>{state === 'loading' ? '正在加载项目概览' : '项目概览暂时无法加载'}</h2>
            <p>当前为设计稿状态演示。</p>
            <Button variant="outline" onClick={() => setState('default')}>
              {state === 'error' ? '重试' : '返回正常内容'}
            </Button>
          </div>
        )}
        <footer className="ov2-review">
          <span>设计评审 · 本地静态数据，不代表实时项目</span>
          <label>
            界面状态
            <select
              aria-label="预览界面状态"
              value={state}
              onChange={(event) => {
                const value = event.target.value;
                if (value === 'default' || value === 'loading' || value === 'error')
                  setState(value);
              }}
            >
              <option value="default">正常内容</option>
              <option value="loading">加载中</option>
              <option value="error">加载失败</option>
            </select>
          </label>
        </footer>
        {notice && (
          <div className="ov-notice" role="status">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')}>
              关闭
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
