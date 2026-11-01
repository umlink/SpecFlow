import { useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams, useSearchParams } from 'react-router';
import { LayoutGrid, List, Plus, RefreshCw, TestTube2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty } from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { paths } from '@/lib/paths';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes } from '@/lib/api/error-codes';
import { requirementDetailQuery } from '@/features/requirements/queries';
import { createRun } from './api';
import {
  testBasisQuery,
  testCaseListInfiniteQuery,
  testCaseMapQuery,
  testRunListInfiniteQuery,
} from './queries';
import { TestCaseDetailSheet } from './test-case-detail-sheet';
import { TestCaseMindmap } from './test-case-mindmap';
import { TestCaseEditorDialog } from './test-case-editor-dialog';
import { TestAnalysisPanel } from './test-analysis-panel';
import { TestRunDetailSheet } from './test-run-detail-sheet';
import type { TestCase } from './schemas';

function methodLabel(method: string): string {
  return (
    ({ api: '接口', browser: '浏览器', script: '脚本', manual: '人工' } as Record<string, string>)[
      method
    ] ?? method
  );
}

export function TestCasesPage() {
  const { tenantId = '', projectId = '' } = useParams();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | 'active' | 'retired'>('active');
  const [methodFilter, setMethodFilter] = useState<'all' | 'manual' | 'api' | 'browser' | 'script'>(
    'all',
  );
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'P0' | 'P1' | 'P2' | 'P3'>('all');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingCase, setEditingCase] = useState<TestCase | undefined>();
  const [runId, setRunId] = useState<string | null>(null);
  const createRunKey = useRef<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const view = params.get('view') === 'mindmap' ? 'mindmap' : 'table';
  const requirementId = params.get('requirementId') ?? undefined;
  const caseId = params.get('caseId');
  const query = useInfiniteQuery(
    testCaseListInfiniteQuery(tenantId, projectId, {
      limit: 50,
      ...(requirementId ? { requirementId } : {}),
      ...(search.trim() ? { code: search.trim() } : {}),
      ...(stateFilter !== 'all' ? { state: stateFilter } : {}),
      ...(methodFilter !== 'all' ? { method: methodFilter } : {}),
      ...(priorityFilter !== 'all' ? { priority: priorityFilter } : {}),
    }),
  );
  const mapQuery = useQuery({
    ...testCaseMapQuery(tenantId, projectId, requirementId ?? ''),
    enabled: Boolean(requirementId && view === 'mindmap'),
  });
  const basisQuery = useQuery({
    ...testBasisQuery(tenantId, projectId, requirementId ?? ''),
    enabled: Boolean(requirementId),
  });
  const requirementQuery = useQuery({
    ...requirementDetailQuery(tenantId, projectId, requirementId ?? ''),
    enabled: Boolean(requirementId),
  });
  const runsQuery = useInfiniteQuery({
    ...testRunListInfiniteQuery(tenantId, projectId, {
      limit: 20,
      ...(requirementId ? { requirementId } : {}),
    }),
    enabled: Boolean(requirementId),
  });
  const cases = useMemo(
    () => query.data?.pages.flatMap((page) => page.items) ?? [],
    [query.data?.pages],
  );
  const caseTotal = query.data?.pages[0]?.total ?? 0;
  const runItems = useMemo(
    () => runsQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [runsQuery.data?.pages],
  );
  const createRunMutation = useMutation({
    mutationFn: () => {
      if (!requirementId || !basisQuery.data?.id) throw new Error('当前需求还没有确认基线。');
      const selected = cases.slice(0, 100);
      return createRun(
        tenantId,
        projectId,
        requirementId,
        {
          requirementId,
          basisId: basisQuery.data.id,
          channel: 'human',
          caseIds: selected.map((item) => item.id),
          caseVersions: Object.fromEntries(selected.map((item) => [item.id, item.version])),
          context: { environmentId: '网页人工测试' },
        },
        (createRunKey.current ??= crypto.randomUUID()),
      );
    },
    onSuccess: () => {
      createRunKey.current = null;
      setRunError(null);
      void queryClient.invalidateQueries({
        queryKey: ['tenant', tenantId, 'project', projectId, 'testing', 'runs'],
      });
    },
    onError: (cause) => {
      if (cause instanceof ApiError && cause.code !== clientErrorCodes.NETWORK_ERROR)
        createRunKey.current = null;
      setRunError(
        cause instanceof ApiError
          ? cause.message
          : cause instanceof Error
            ? cause.message
            : '创建批次未完成，请重试。',
      );
    },
  });
  const setView = (next: 'table' | 'mindmap') =>
    setParams((old) => {
      const nextParams = new URLSearchParams(old);
      nextParams.set('view', next);
      return nextParams;
    });
  const closeDetail = () =>
    setParams((old) => {
      const next = new URLSearchParams(old);
      next.delete('caseId');
      return next;
    });
  const openDetail = (id: string) =>
    setParams((old) => {
      const next = new URLSearchParams(old);
      next.set('caseId', id);
      return next;
    });
  const openCreate = () => {
    setEditingCase(undefined);
    setEditorOpen(true);
  };
  const openEdit = (testCase: TestCase) => {
    setEditingCase(testCase);
    setEditorOpen(true);
  };
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <TestTube2 className="text-primary" />
            <h1 className="text-2xl font-semibold tracking-tight">测试用例</h1>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            按需求维护可执行用例，独立查看人工与 AI 的测试结果。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={!requirementId || !basisQuery.data?.id} onClick={openCreate}>
            <Plus data-icon="inline-start" />
            新建用例
          </Button>
          <Button
            variant={view === 'table' ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setView('table')}
          >
            <List data-icon="inline-start" />
            表格
          </Button>
          <Button
            variant={view === 'mindmap' ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setView('mindmap')}
          >
            <LayoutGrid data-icon="inline-start" />
            思维导图
          </Button>
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            <RefreshCw data-icon="inline-start" />
            刷新
          </Button>
        </div>
      </header>
      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 pt-6">
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="按用例编号筛选"
            className="max-w-xs"
            aria-label="按用例编号筛选"
          />
          {requirementId ? (
            <Badge variant="outline">当前需求范围</Badge>
          ) : (
            <Badge variant="outline">全部需求</Badge>
          )}
          <Select
            value={stateFilter}
            onValueChange={(value) => {
              if (value) setStateFilter(value);
            }}
          >
            <SelectTrigger className="w-32" aria-label="用例状态">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="active">有效</SelectItem>
              <SelectItem value="retired">已停用</SelectItem>
              <SelectItem value="all">全部状态</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={methodFilter}
            onValueChange={(value) => {
              if (value) setMethodFilter(value);
            }}
          >
            <SelectTrigger className="w-32" aria-label="测试方式">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部方式</SelectItem>
              <SelectItem value="manual">人工</SelectItem>
              <SelectItem value="api">接口</SelectItem>
              <SelectItem value="browser">浏览器</SelectItem>
              <SelectItem value="script">脚本</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={priorityFilter}
            onValueChange={(value) => {
              if (value) setPriorityFilter(value);
            }}
          >
            <SelectTrigger className="w-28" aria-label="优先级">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部优先级</SelectItem>
              {['P0', 'P1', 'P2', 'P3'].map((value) => (
                <SelectItem key={value} value={value}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-sm text-muted-foreground">共 {caseTotal} 条</span>
        </CardContent>
      </Card>
      {query.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>用例加载失败</AlertTitle>
          <AlertDescription>请检查项目权限或稍后重试。</AlertDescription>
        </Alert>
      ) : view === 'mindmap' ? (
        requirementId ? (
          mapQuery.isPending ? (
            <Skeleton className="h-96" />
          ) : mapQuery.isError ? (
            <Alert variant="destructive">
              <AlertTitle>导图加载失败</AlertTitle>
              <AlertDescription>请刷新后重试。</AlertDescription>
            </Alert>
          ) : mapQuery.data ? (
            <TestCaseMindmap tenantId={tenantId} projectId={projectId} map={mapQuery.data} />
          ) : null
        ) : (
          <Empty>
            <TestTube2 />
            <p>导图需要先限定一条需求。</p>
            <Link
              to={`${paths.project(tenantId, projectId)}/test-cases?requirementId=`}
              className="text-sm underline"
            >
              返回全部用例
            </Link>
          </Empty>
        )
      ) : cases.length === 0 ? (
        <Empty>
          <TestTube2 />
          <p>当前范围还没有测试用例。</p>
        </Empty>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">正式用例</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {cases.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openDetail(item.id)}
                  className="flex w-full flex-wrap items-center gap-3 px-6 py-4 text-left transition-colors hover:bg-muted/40"
                >
                  <span className="w-28 shrink-0 font-mono text-xs text-muted-foreground">
                    {item.code}
                  </span>
                  <span className="min-w-56 flex-1 font-medium">{item.title}</span>
                  <Badge variant="outline">{item.priority}</Badge>
                  <Badge variant="outline">{methodLabel(item.method)}</Badge>
                  <span className="text-xs text-muted-foreground">人工 / AI 双通道</span>
                  {item.state === 'retired' && <Badge variant="outline">已停用</Badge>}
                </button>
              ))}
            </div>
            {query.hasNextPage && (
              <div className="border-t p-4 text-center">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={query.isFetchingNextPage}
                  onClick={() => void query.fetchNextPage()}
                >
                  {query.isFetchingNextPage ? '加载中…' : '加载更多用例'}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
      {requirementId && requirementQuery.data && basisQuery.data && (
        <TestAnalysisPanel
          tenantId={tenantId}
          projectId={projectId}
          requirement={requirementQuery.data}
          basis={basisQuery.data}
        />
      )}
      <Separator />
      {requirementId && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-3 text-base">
              <span>执行记录</span>
              <Button
                size="sm"
                variant="outline"
                disabled={!basisQuery.data?.id || cases.length === 0 || createRunMutation.isPending}
                onClick={() => createRunMutation.mutate()}
              >
                创建人工批次
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {runError && (
              <p role="alert" className="mb-3 text-sm text-destructive">
                {runError}
              </p>
            )}
            {runsQuery.isPending ? (
              <Skeleton className="h-20" />
            ) : runsQuery.isError ? (
              <p className="text-sm text-destructive">执行记录加载失败。</p>
            ) : runItems.length ? (
              <div className="flex flex-col gap-2">
                {runItems.map((run) => (
                  <button
                    type="button"
                    key={run.id}
                    onClick={() => setRunId(run.id)}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
                  >
                    <div>
                      <div className="font-medium">
                        {run.channel === 'human' ? '人工' : 'AI 客户端自报'} · {run.itemCount}{' '}
                        条用例
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {new Date(run.createdAt).toLocaleString()} · {run.context.environmentId}
                      </div>
                    </div>
                    <Badge variant={run.status === 'finished' ? 'secondary' : 'outline'}>
                      {run.status}
                    </Badge>
                  </button>
                ))}
                {runsQuery.hasNextPage && (
                  <div className="pt-2 text-center">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={runsQuery.isFetchingNextPage}
                      onClick={() => void runsQuery.fetchNextPage()}
                    >
                      {runsQuery.isFetchingNextPage ? '加载中…' : '加载更多执行记录'}
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">当前需求还没有执行批次。</p>
            )}
          </CardContent>
        </Card>
      )}
      <p className="text-xs text-muted-foreground">
        测试结果只代表对应批次、基线和执行上下文；需求或用例变化后，历史结果会保留并标记为过期。
      </p>
      <TestCaseDetailSheet
        tenantId={tenantId}
        projectId={projectId}
        caseId={caseId}
        onClose={closeDetail}
        onEdit={openEdit}
        testingRevision={basisQuery.data?.sourceRevisions.testingSourceRevision ?? 0}
      />
      <TestCaseEditorDialog
        tenantId={tenantId}
        projectId={projectId}
        requirementId={requirementId ?? ''}
        basisId={basisQuery.data?.id ?? null}
        testingRevision={basisQuery.data?.sourceRevisions.testingSourceRevision ?? 0}
        testCase={editingCase}
        open={editorOpen}
        onOpenChange={setEditorOpen}
      />
      <TestRunDetailSheet
        tenantId={tenantId}
        projectId={projectId}
        runId={runId}
        onClose={() => setRunId(null)}
      />
    </div>
  );
}
