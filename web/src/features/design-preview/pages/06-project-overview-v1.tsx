import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowDown,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock3,
  FolderKanban,
  ListChecks,
  RefreshCw,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import '../project-overview-preview.css';

const distribution = [
  { label: '已完成', count: 9, tone: 'done' },
  { label: '待办', count: 7, tone: 'todo' },
  { label: '进行中', count: 2, tone: 'progress' },
  { label: '阻塞', count: 1, tone: 'blocked' },
  { label: '已取消', count: 1, tone: 'cancelled' },
] as const;
const riskTypes = [
  ['逾期任务', 2],
  ['阻塞任务', 1],
  ['成员过载', 1],
  ['需求无任务', 0],
  ['项目临近截止', 0],
  ['工时超支', 0],
] as const;
const risks = [
  {
    type: '阻塞任务',
    title: '工单来源渠道映射',
    subject: '任务',
    detail: '负责人 演示负责人 · 截止 2026年10月28日',
    reason: '原因 等待运营提供最终渠道字典与历史别名对照',
    tone: 'blocked',
  },
  {
    type: '逾期任务',
    title: '补充接口异常分支测试',
    subject: '任务',
    detail: '负责人 演示负责人 · 截止 2026年10月27日',
    tone: 'danger',
  },
  {
    type: '逾期任务',
    title: '完善导入字段校验',
    subject: '任务',
    detail: '负责人 演示负责人 · 截止 2026年10月28日',
    tone: 'danger',
  },
  {
    type: '成员过载',
    title: '演示负责人',
    subject: '成员',
    detail: '负责人 演示负责人',
    tone: 'blocked',
  },
];
const updates = [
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
type PreviewState = 'default' | 'loading' | 'empty' | 'error';

function Panel({
  id,
  title,
  caption,
  extra,
  children,
  className = '',
}: {
  id: string;
  title: string;
  caption: string;
  extra?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={`ov-panel ${className}`} aria-labelledby={`${id}-title`}>
      <header className="ov-panel-heading">
        <div>
          <h2 id={`${id}-title`}>{title}</h2>
          <p>{caption}</p>
        </div>
        {extra}
      </header>
      {children}
    </section>
  );
}

function StatusChart() {
  const radius = 73;
  const perimeter = 2 * Math.PI * radius;
  return (
    <div className="ov-status-content">
      <div
        className="ov-donut"
        role="img"
        aria-label="共20个任务：已完成9，待办7，进行中2，阻塞1，已取消1"
      >
        <svg viewBox="0 0 180 180" aria-hidden="true">
          {distribution.map((item, index) => {
            const offset = distribution
              .slice(0, index)
              .reduce((sum, entry) => sum + entry.count, 0);
            return (
              <circle
                key={item.tone}
                cx="90"
                cy="90"
                r={radius}
                fill="none"
                stroke={`var(--ov-${item.tone})`}
                strokeWidth="17"
                strokeDasharray={`${(perimeter * item.count) / 20 - 3} ${perimeter - (perimeter * item.count) / 20 + 3}`}
                strokeDashoffset={(-perimeter * offset) / 20}
                transform="rotate(-90 90 90)"
              />
            );
          })}
        </svg>
        <div className="ov-donut-label">
          <strong>20</strong>
          <span>任务总数</span>
        </div>
      </div>
      <dl className="ov-legend">
        {distribution.map((item) => (
          <div key={item.tone}>
            <dt>
              <i style={{ background: `var(--ov-${item.tone})` }} />
              {item.label}
            </dt>
            <dd>
              {item.count}
              <span>项</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function ProjectOverviewPreview() {
  const [state, setState] = useState<PreviewState>('default');
  const [notice, setNotice] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  function refresh() {
    setRefreshing(true);
    window.setTimeout(() => {
      setRefreshing(false);
      setState('default');
      setNotice('已重新展示静态设计数据，未请求业务接口。');
    }, 500);
  }
  function locate(id: string) {
    document.getElementById(id)?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
      block: 'start',
    });
  }
  const metrics = [
    {
      label: '任务完成率',
      value: '47',
      unit: '%',
      caption: '已完成 9 / 有效 19',
      icon: ListChecks,
      tone: 'done',
      target: 'ov-status',
    },
    {
      label: '本周实际工时',
      value: '8',
      unit: 'h',
      caption: '任务 8h · 非任务 0h',
      icon: Clock3,
      tone: 'progress',
      target: 'ov-time',
    },
    {
      label: '成员待办负载',
      value: '1',
      unit: '人',
      caption: '有未完成任务的成员数',
      icon: Users,
      tone: 'todo',
      target: 'ov-load',
    },
    {
      label: '规则风险',
      value: '4',
      unit: '项',
      caption: '按规则自动统计',
      icon: CircleAlert,
      tone: 'danger',
      target: 'ov-risk',
    },
  ];
  return (
    <div className="ov-preview">
      <div className="ov-preview-note">
        <span>项目概览 · 设计稿 v1</span>
        <span>静态演示数据</span>
      </div>
      <main className="ov-page">
        <header className="ov-project-header">
          <div className="ov-breadcrumb">
            <FolderKanban size={14} />
            <span>项目</span>
            <ChevronRight size={12} />
            <span>wktline专属团队</span>
          </div>
          <div className="ov-title-row">
            <div className="ov-project-identity">
              <span className="ov-project-icon">W</span>
              <div>
                <div className="ov-name">
                  <h1>wktline专属团队</h1>
                  <span className="ov-key">WKTLINE</span>
                  <span className="ov-badge" data-tone="progress">
                    <i />
                    进行中
                  </span>
                </div>
                <div className="ov-project-meta">
                  <span>
                    <Users size={13} />
                    负责人 演示负责人
                  </span>
                  <span className="ov-meta-divider" />
                  <span>
                    <CalendarDays size={13} />
                    未设置起止日期
                  </span>
                </div>
              </div>
            </div>
            <Button
              variant="outline"
              onClick={() => setNotice('设计稿仅展示当前项目，切换项目沿用现有业务入口。')}
            >
              <FolderKanban size={14} />
              切换项目
              <ChevronDown size={13} />
            </Button>
          </div>
          <p className="ov-description">后续补充描述信息</p>
          <nav className="ov-tabs" aria-label="项目导航">
            {['概览', '需求', '任务', '迭代', '风险', '周报', '工时', '设置'].map((tab) => (
              <button
                type="button"
                key={tab}
                aria-current={tab === '概览' ? 'page' : undefined}
                onClick={() =>
                  tab === '概览'
                    ? window.scrollTo({ top: 0 })
                    : setNotice(`当前为概览设计稿；${tab}沿用现有页面。`)
                }
              >
                {tab}
              </button>
            ))}
          </nav>
        </header>
        <div className="ov-toolbar">
          <p>
            <span className="ov-fresh-dot" />
            数据截至 10月30日 13:07<span className="ov-toolbar-divider">·</span>时区 Asia/Shanghai
          </p>
          <Button variant="ghost" size="sm" disabled={refreshing} onClick={refresh}>
            <RefreshCw size={13} className={refreshing ? 'ov-spinning' : ''} />
            {refreshing ? '刷新中' : '刷新概览'}
          </Button>
        </div>
        {state === 'loading' && (
          <div className="ov-state" role="status">
            <RefreshCw size={24} className="ov-spinning" />
            <h2>正在加载项目概览</h2>
            <p>统计与明细将使用同一聚合口径。</p>
          </div>
        )}
        {state === 'empty' && (
          <div className="ov-state">
            <FolderKanban size={28} />
            <h2>项目还没有任务</h2>
            <p>暂无有效任务，完成率为 0%；创建任务后即可查看状态分布与成员负载。</p>
            <Button variant="outline" onClick={() => setState('default')}>
              返回有数据的设计稿
            </Button>
          </div>
        )}
        {state === 'error' && (
          <div className="ov-state" role="alert">
            <CircleAlert size={28} />
            <h2>项目概览暂时无法加载</h2>
            <p>请稍后重试。当前为错误状态演示。</p>
            <Button variant="outline" onClick={refresh}>
              重新加载
            </Button>
          </div>
        )}
        {state === 'default' && (
          <>
            <section className="ov-metrics" aria-label="项目统计">
              {metrics.map((metric) => (
                <button
                  type="button"
                  className="ov-metric"
                  key={metric.label}
                  onClick={() => locate(metric.target)}
                >
                  <div className="ov-metric-label">
                    {metric.label}
                    <span className="ov-icon-box" data-tone={metric.tone}>
                      <metric.icon size={17} />
                    </span>
                  </div>
                  <div
                    className="ov-metric-value"
                    data-tone={metric.tone === 'danger' ? 'danger' : undefined}
                  >
                    {metric.value}
                    <span>{metric.unit}</span>
                  </div>
                  <div className="ov-metric-caption">
                    {metric.caption}
                    <ArrowDown size={13} />
                  </div>
                  {metric.target === 'ov-status' && (
                    <div className="ov-mini-progress">
                      <i />
                    </div>
                  )}
                </button>
              ))}
            </section>
            <div className="ov-grid">
              <Panel
                id="ov-status"
                title="任务状态分布"
                caption="按任务当前状态统计"
                extra={<span className="ov-muted-label">共 20 个任务</span>}
              >
                <StatusChart />
                <p className="ov-panel-footnote">含已取消任务；取消任务不计入完成率分母。</p>
              </Panel>
              <Panel
                id="ov-load"
                title="成员负载"
                caption="当前项目的未完成任务"
                extra={<span className="ov-muted-label">显示 1 / 1 人</span>}
              >
                <div className="ov-load-member">
                  <span className="ov-avatar">演</span>
                  <div>
                    <strong>演示负责人</strong>
                    <p>估时 50h</p>
                  </div>
                  <div className="ov-load-number">
                    <strong>10</strong>
                    <span>项待办</span>
                  </div>
                </div>
                <div
                  className="ov-load-chart"
                  role="img"
                  aria-label="演示负责人，10项未完成任务，估时50小时"
                >
                  <div className="ov-load-track">
                    <div />
                  </div>
                  <div className="ov-axis">
                    {[0, 2, 4, 6, 8, 10].map((value) => (
                      <span key={value}>{value}</span>
                    ))}
                  </div>
                </div>
                <p className="ov-panel-footnote ov-load-note">
                  仅统计当前项目；成员负载不跨项目合并。
                </p>
              </Panel>
              <Panel
                id="ov-time"
                title="本周工时"
                caption="2026年10月26日 — 11月1日"
                extra={
                  <span className="ov-week-badge">
                    <CalendarDays size={12} />
                    本周
                  </span>
                }
              >
                <div className="ov-time-overview">
                  <div className="ov-time-total">
                    <span>总工时</span>
                    <strong>
                      8<small>h</small>
                    </strong>
                  </div>
                  <div className="ov-hour-bars">
                    {[
                      { label: '任务工时', value: 8 },
                      { label: '非任务工时', value: 0 },
                      { label: '已取消任务', value: 0 },
                    ].map((item) => (
                      <div className="ov-hour-row" key={item.label}>
                        <span>{item.label}</span>
                        <div className="ov-hour-track">
                          <i style={{ width: `${(item.value / 8) * 100}%` }} />
                        </div>
                        <strong>
                          {item.value}
                          <small>h</small>
                        </strong>
                      </div>
                    ))}
                  </div>
                </div>
                <p className="ov-scope-note">非独占统计，不同任务段不可相加。</p>
                <div className="ov-cumulative-heading">
                  <h3>整个任务累计</h3>
                  <span>不受本周区间限制</span>
                </div>
                <div className="ov-table-wrap">
                  <table className="ov-cumulative">
                    <thead>
                      <tr>
                        <th scope="col">任务集</th>
                        <th scope="col">任务数</th>
                        <th scope="col">估时</th>
                        <th scope="col">实际</th>
                        <th scope="col">偏差</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        ['有效任务', '19', '108h', '8h', '−100h'],
                        ['已取消任务', '1', '4h', '0h', '−4h'],
                        ['未估算任务', '0', '0h', '0h', '不适用'],
                      ].map((row) => (
                        <tr key={row[0]}>
                          {row.map((cell, index) =>
                            index === 0 ? (
                              <th scope="row" key={index}>
                                {cell}
                              </th>
                            ) : (
                              <td key={index}>{cell}</td>
                            ),
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
              <Panel
                id="ov-risk"
                title="规则风险"
                caption="规则风险独立于 AI，不随 AI 开关关闭"
                extra={<span className="ov-risk-total">4 项风险</span>}
              >
                <dl className="ov-risk-types">
                  {riskTypes.map(([label, count]) => (
                    <div key={label} data-active={count > 0}>
                      <dt>{label}</dt>
                      <dd>{count}</dd>
                    </div>
                  ))}
                </dl>
                <ul className="ov-risk-list">
                  {risks.map((item) => (
                    <li key={item.type + item.title}>
                      <div className="ov-risk-mark" data-tone={item.tone}>
                        <CircleAlert size={14} />
                      </div>
                      <div className="ov-risk-body">
                        <div className="ov-risk-title">
                          <span data-tone={item.tone}>{item.type}</span>
                          <strong>{item.title}</strong>
                          <small>{item.subject}</small>
                        </div>
                        <p>{item.detail}</p>
                        {item.reason && <p>{item.reason}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="ov-panel-footnote">显示前 4 条</p>
              </Panel>
            </div>
            <Panel
              id="ov-updates"
              title="最近更新"
              caption="当前项目最近变化的任务与需求"
              className="ov-updates-panel"
            >
              <div className="ov-table-wrap">
                <table className="ov-updates">
                  <thead>
                    <tr>
                      <th scope="col">类型</th>
                      <th scope="col">名称</th>
                      <th scope="col">当前状态</th>
                      <th scope="col">更新时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    {updates.map(([type, title, status, tone, time]) => (
                      <tr key={title}>
                        <td>
                          <span className="ov-item-type" data-type={type}>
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
                            {tone === 'done' ? (
                              <Check size={12} />
                            ) : tone === 'confirmed' ? (
                              <CircleCheck size={12} />
                            ) : (
                              <i />
                            )}
                            {status}
                          </span>
                        </td>
                        <td>{time}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          </>
        )}
        <footer className="ov-review-controls">
          <span>设计评审 · 仅展示与交互演示，数据不代表实时项目</span>
          <label>
            界面状态
            <select
              aria-label="预览界面状态"
              value={state}
              onChange={(event) => {
                const value = event.target.value;
                if (
                  value === 'default' ||
                  value === 'loading' ||
                  value === 'empty' ||
                  value === 'error'
                )
                  setState(value);
              }}
            >
              <option value="default">正常内容</option>
              <option value="loading">加载中</option>
              <option value="empty">空项目</option>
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
