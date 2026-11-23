import { FeedbackDialog } from '@/components/common/error-dialog';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Save } from 'lucide-react';
import { EditIcon } from '@/components/common/edit-icon';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { Button } from '@/components/ui/button';
import { Empty, EmptyHeader, EmptyTitle, EmptyContent } from '@/components/ui/empty';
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
  const [feedbackType, setFeedbackType] = useState<'error' | 'warning'>('error');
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
    try {
      const result = await saveTechnicalPlan(
        tenantId,
        projectId,
        taskId,
        draft,
        request.current.key,
      );
      client.setQueryData(taskPlanQuery(tenantId, projectId, taskId).queryKey, result);
      setDraft(null);
      request.current = null;
      void invalidateTaskScope(client, tenantId, projectId, taskId).catch(() => {
        setFeedbackType('warning');
        setError('方案已保存，部分界面刷新失败，请重新加载。');
      });
    } catch (cause) {
      setFeedbackType('error');
      if (cause instanceof ApiError && [403, 404].includes(cause.status ?? 0))
        setAccessDenied(true);
      let feedbackMessage = '方案保存失败，请保留草稿并核对平台结果。';
      if (cause instanceof ApiError && cause.status === 409)
        feedbackMessage = '来源或任务已变化。草稿已保留；请核对最新上下文后修订，不能直接覆盖。';
      else if (cause instanceof ApiError && [403, 404].includes(cause.status ?? 0))
        feedbackMessage = '当前无权查看或编辑此方案。';
      setError(feedbackMessage);
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  function edit() {
    const p = query.data;
    if (!p || unavailable || readOnly) return;
    setDraft({ bodyMd: p.bodyMd ?? '', version: p.taskVersion, contextHash: p.contextHash });
    setError(null);
  }
  return (
    <section className="flex min-w-0 flex-col gap-4" aria-label="任务技术方案">
      <UnsavedNavigation
        dirty={dirty}
        saving={saving}
        description="技术方案尚未保存，离开会丢失本次编辑。"
      />
      {query.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : query.isError ? (
        <>
          <FeedbackDialog
            title="技术方案加载失败"
            message="技术方案加载失败"
            eventKey={query.errorUpdatedAt}
          />
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            重新加载
          </Button>
        </>
      ) : null}
      {error && <FeedbackDialog type={feedbackType} message={error} />}
      {unavailable ? null : draft ? (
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
        <div className="flex min-w-0 items-start gap-2">
          <div className="min-w-0 flex-1">
            <MarkdownPreview source={query.data.bodyMd} />
          </div>
          {!readOnly && (
            <Button variant="ghost" size="icon-sm" aria-label="编辑方案" onClick={edit}>
              <EditIcon />
            </Button>
          )}
        </div>
      ) : query.data ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>尚未生成技术方案</EmptyTitle>
          </EmptyHeader>
          {!readOnly && (
            <EmptyContent>
              <Button size="sm" variant="secondary" onClick={edit}>
                <Plus data-icon="inline-start" />
                创建技术方案
              </Button>
            </EmptyContent>
          )}
        </Empty>
      ) : null}
    </section>
  );
}
