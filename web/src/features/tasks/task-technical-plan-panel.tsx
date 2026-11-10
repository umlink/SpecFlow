import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCode2, Pencil, Save } from 'lucide-react';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { ApiError } from '@/lib/api/client';
import { invalidateTaskScope } from './queries';
import { saveTechnicalPlan, taskPlanQuery } from './technical-plans.api';
export const planStatusLabels = { missing: '未生成', ready: '可执行', stale: '需更新' } as const;
export function TaskTechnicalPlanPanel({
  tenantId,
  projectId,
  taskId,
  readOnly = false,
  onDirtyChange,
}: {
  tenantId: string;
  projectId: string;
  taskId: string;
  readOnly?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const client = useQueryClient();
  const query = useQuery(taskPlanQuery(tenantId, projectId, taskId));
  const [draft, setDraft] = useState<{
    bodyMd: string;
    version: number;
    contextHash: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const request = useRef<{ fingerprint: string; key: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const unavailable =
    accessDenied ||
    (query.error instanceof ApiError && [403, 404].includes(query.error.status ?? 0));
  const dirty = draft !== null;
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);
  async function save() {
    if (!draft || lock.current || readOnly) return;
    lock.current = true;
    setSaving(true);
    setError(null);
    const fingerprint = JSON.stringify(draft);
    if (request.current?.fingerprint !== fingerprint)
      request.current = { fingerprint, key: crypto.randomUUID() };
    let committed = false;
    try {
      const result = await saveTechnicalPlan(
        tenantId,
        projectId,
        taskId,
        draft,
        request.current.key,
      );
      client.setQueryData(taskPlanQuery(tenantId, projectId, taskId).queryKey, result);
      committed = true;
      setDraft(null);
      request.current = null;
      await invalidateTaskScope(client, tenantId, projectId, taskId);
    } catch (cause) {
      if (cause instanceof ApiError && [403, 404].includes(cause.status ?? 0))
        setAccessDenied(true);
      setError(
        committed
          ? '方案已保存，部分界面刷新失败，请重新加载。'
          : cause instanceof ApiError && cause.status === 409
            ? '来源或任务已变化。草稿已保留；请核对最新上下文后修订，不能直接覆盖。'
            : '方案保存或刷新失败，请保留草稿并核对平台结果。',
      );
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  return (
    <section className="flex min-w-0 flex-col gap-4" aria-label="任务技术方案">
      <UnsavedNavigation
        dirty={dirty}
        saving={saving}
        description="技术方案尚未保存，离开会丢失本次编辑。"
      />
      <div className="flex flex-wrap items-center gap-2">
        <FileCode2 className="size-4" />
        <h3 className="font-medium">技术方案</h3>
        {!unavailable && query.data && (
          <Badge variant="secondary">{planStatusLabels[query.data.status]}</Badge>
        )}
        <span className="flex-1" />
        {!unavailable && !readOnly && query.data && !draft && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              const p = query.data;
              if (!p) return;
              setDraft({
                bodyMd: p.bodyMd ?? '',
                version: p.taskVersion,
                contextHash: p.contextHash,
              });
              setError(null);
            }}
          >
            <Pencil data-icon="inline-start" />
            {query.data.status === 'missing' ? '编写方案' : '编辑方案'}
          </Button>
        )}
      </div>
      {query.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : query.isError ? (
        <Alert variant="destructive">
          <AlertTitle>技术方案加载失败</AlertTitle>
          <AlertDescription>
            <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
              重新加载
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {!unavailable && query.data?.status === 'stale' && (
        <Alert>
          <AlertTitle>方案来源已变化</AlertTitle>
          <AlertDescription>请结合当前任务、需求验收和 PRD 更新方案后再执行。</AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {unavailable ? (
        <Alert variant="destructive">
          <AlertDescription>当前无权查看或编辑此方案。</AlertDescription>
        </Alert>
      ) : draft ? (
        <>
          <MarkdownEditor
            ariaLabel="技术方案正文"
            value={draft.bodyMd}
            disabled={saving || readOnly}
            height={420}
            onChange={(bodyMd) => setDraft({ ...draft, bodyMd })}
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={saving || readOnly || !draft.bodyMd.trim()}
              onClick={() => void save()}
            >
              <Save data-icon="inline-start" />
              {saving ? '保存中…' : '保存方案'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={saving}
              onClick={() => {
                setDraft(null);
                setError(null);
                void query.refetch();
              }}
            >
              取消编辑
            </Button>
          </div>
        </>
      ) : query.data?.bodyMd ? (
        <MarkdownPreview source={query.data.bodyMd} />
      ) : query.data ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>尚未生成技术方案</EmptyTitle>
            <EmptyDescription>
              SpecFlow 执行此任务前会结合代码生成并保存独立方案，也可在任务中手动编写。
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : null}
    </section>
  );
}
