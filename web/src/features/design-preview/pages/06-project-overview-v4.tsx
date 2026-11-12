import { useState } from 'react';
import { ChevronDown, FolderKanban } from 'lucide-react';
import { OverviewDashboard, OverviewLoading } from '@/features/projects';
import { Badge } from '@/components/ui/badge';
import { StatusBadge } from '@/components/business/status-badge';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { overviewDemoData } from '../project-overview-demo-data';
import type { OverviewScenario } from '../project-overview-demo-data';

/** 最新评审直接复用正式概览与工作台指标组件，避免两套样式漂移。 */
export function ProjectOverviewPreviewV4() {
  const [scenario, setScenario] = useState<OverviewScenario>('team');
  const [offsets, setOffsets] = useState({
    loadOffset: 0,
    iterationOffset: 0,
    blockedOffset: 0,
    overdueOffset: 0,
  });
  const [state, setState] = useState<'default' | 'loading' | 'error'>('default');
  const [notice, setNotice] = useState('');
  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="flex flex-wrap items-center justify-center gap-4 border-b px-6 py-2 text-xs text-muted-foreground">
        <span>项目概览 · 项目规范一致版</span>
        <label className="flex items-center gap-2">
          评审场景
          <select
            className="rounded border bg-background px-2 py-1"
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
                setOffsets({
                  loadOffset: 0,
                  iterationOffset: 0,
                  blockedOffset: 0,
                  overdueOffset: 0,
                });
              }
            }}
          >
            <option value="team">15 位成员</option>
            <option value="large">45 位成员</option>
            <option value="single">1 位成员</option>
            <option value="empty">空项目</option>
          </select>
        </label>
        <span>正式组件 · 静态示例数据</span>
      </div>
      <main className="mx-auto flex max-w-360 flex-col gap-6 p-6">
        <header className="flex flex-col gap-4">
          <nav
            aria-label="面包屑"
            className="flex items-center gap-2 text-xs text-muted-foreground"
          >
            <span>项目</span>
            <span>/</span>
            <span>wktline专属团队</span>
          </nav>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold tracking-tight">wktline专属团队</h1>
                <Badge variant="outline" className="font-mono">
                  WKTLINE
                </Badge>
                <StatusBadge status="active" label="进行中" />
              </div>
              <p className="text-sm text-muted-foreground">负责人 演示负责人 · 未设置起止日期</p>
              <p className="text-sm text-muted-foreground">后续补充描述信息</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setNotice('项目切换沿用正式项目导航。当前是静态评审数据。')}
            >
              <FolderKanban />
              切换项目
              <ChevronDown />
            </Button>
          </div>
          <nav aria-label="项目页签" className="flex gap-1 overflow-x-auto border-b">
            {['概览', '需求', '任务', '迭代', '风险', '周报', '工时', '设置'].map((label) => (
              <button
                key={label}
                type="button"
                aria-current={label === '概览' ? 'page' : undefined}
                className={`shrink-0 border-b-2 px-3 py-2 text-sm ${label === '概览' ? 'border-primary font-medium' : 'border-transparent text-muted-foreground'}`}
                onClick={() => setNotice(`${label}：当前仅预览概览布局。`)}
              >
                {label}
              </button>
            ))}
          </nav>
        </header>
        {state === 'default' ? (
          <OverviewDashboard
            tenantId="preview"
            data={overviewDemoData(scenario, offsets)}
            fetching={false}
            paginating={false}
            onPageChange={(key, value) => setOffsets((previous) => ({ ...previous, [key]: value }))}
            onRefresh={() => setNotice('已展示静态示例数据，未调用真实业务接口。')}
          />
        ) : state === 'loading' ? (
          <OverviewLoading />
        ) : (
          <Alert>
            <AlertTitle>项目内容加载失败</AlertTitle>
            <AlertDescription>
              错误状态演示。
              <Button variant="outline" onClick={() => setState('default')}>
                重新加载
              </Button>
            </AlertDescription>
          </Alert>
        )}
        <footer className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>设计评审 · 本地静态数据，不代表实时项目</span>
          <label className="flex items-center gap-2">
            界面状态
            <select
              className="rounded border bg-background px-2 py-1"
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
          <div
            className="fixed bottom-6 left-1/2 flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-6 rounded-lg bg-primary px-4 py-3 text-sm text-primary-foreground"
            role="status"
          >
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
