import { FeedbackDialog } from '@/components/common/error-dialog';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { ConflictReview } from '@/components/business/conflict-review';
import { CopyForAiButton } from '@/components/business/copy-for-ai-button';
import { useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { RequirementSectionTitle } from './requirement-section-title';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { ApiError } from '@/lib/api/client';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import {
  addBusinessModules,
  businessModulesQuery,
  businessModulesKey,
  deleteBusinessModule,
  updateBusinessModule,
  type BusinessModule,
} from './business-modules-api';

export function BusinessModulesPanel({
  tenantId,
  projectId,
  requirementId,
  canWrite,
}: {
  tenantId: string;
  projectId: string;
  requirementId: string;
  canWrite: boolean;
}) {
  const checkboxId = useId();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const query = useQuery(businessModulesQuery(tenantId, projectId, requirementId));
  const client = useQueryClient();
  const [editing, setEditing] = useState<BusinessModule | 'new' | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [missingTarget, setUnavailable] = useState(false);
  const queryUnavailable = query.error instanceof ApiError && query.error.status === 404;
  const unavailable = missingTarget || queryUnavailable;
  const [restricted, setRestricted] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const candidate = useRef<BusinessModule | null>(null);
  const pending = useRef<{ key: string; body: Parameters<typeof addBusinessModules>[3] } | null>(
    null,
  );
  const lock = useRef(false);
  const disabled = !canWrite || busy || restricted || readOnly || queryUnavailable;
  function terminal(cause: unknown) {
    if (!(cause instanceof ApiError)) return;
    if (cause.status === 403) {
      setRestricted(true);
      setEditing(null);
      candidate.current = null;
    }
    if (cause.code === serverErrorCodes.PROJECT_ARCHIVED) setReadOnly(true);
    if (cause.status === 404 || cause.code === serverErrorCodes.PROJECT_ARCHIVED) {
      setUnavailable(true);
      setConflict(false);
      candidate.current = null;
    }
  }
  const [reviewReadError, setReviewReadError] = useState<unknown>(null);
  async function loadLatest() {
    if (!editing || editing === 'new' || restricted || unavailable || !canWrite || readOnly)
      throw new Error('不可继续核对');
    try {
      const result = await query.refetch({ throwOnError: true });
      const latest = result.data?.items.find((item) => item.id === editing.id);
      if (!latest)
        throw new ApiError(404, serverErrorCodes.NOT_FOUND, '模块已删除，不能继续写入。');
      candidate.current = latest;
      return { version: latest.version, content: latest.name };
    } catch (cause) {
      setReviewReadError(cause);
      terminal(cause);
      if (cause instanceof ApiError && cause.status === 404) setError(cause.message);
      throw cause;
    }
  }
  async function run(action: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      terminal(cause);
      if (
        cause instanceof ApiError &&
        cause.status === 409 &&
        cause.code === serverErrorCodes.VERSION_CONFLICT &&
        editing &&
        editing !== 'new'
      ) {
        candidate.current = null;
        setConflict(true);
      }
      setError(cause instanceof Error ? cause.message : '操作失败，请重试。');
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  function refresh(): void {
    void Promise.all([
      client.invalidateQueries({
        queryKey: ['tenant', tenantId, 'project', projectId, 'business-modules'],
      }),
      client.invalidateQueries({ queryKey: ['tenant', tenantId, 'project', projectId, 'testing'] }),
    ]).catch(() => undefined);
  }
  async function commitModules(
    result: { version: number; items?: BusinessModule[]; item?: BusinessModule },
    removedId?: string,
  ): Promise<void> {
    const key = businessModulesKey(tenantId, projectId, requirementId);
    await client.cancelQueries({ queryKey: key });
    client.setQueryData<{ version: number; items: BusinessModule[] }>(key, (previous) => {
      if (!previous || previous.version > result.version) return previous;
      const items = new Map(
        previous.items.filter((item) => item.id !== removedId).map((item) => [item.id, item]),
      );
      for (const item of result.items ?? (result.item ? [result.item] : []))
        items.set(item.id, item);
      return { ...previous, version: result.version, items: [...items.values()] };
    });
    refresh();
  }
  async function save(names: string[]) {
    if (!query.data) return;
    const body = { version: query.data.version, names };
    pending.current ??= { key: crypto.randomUUID(), body };
    try {
      const result = await addBusinessModules(
        tenantId,
        projectId,
        requirementId,
        pending.current.body,
        pending.current.key,
      );
      await commitModules(result);
      pending.current = null;
      setUncertain(false);
      setEditing(null);
      setName('');
    } catch (cause) {
      if (
        cause instanceof ApiError &&
        cause.status !== null &&
        cause.status >= 400 &&
        cause.status < 500
      ) {
        pending.current = null;
        setUncertain(false);
      } else setUncertain(true);
      throw cause;
    }
  }
  if (
    restricted ||
    (query.error instanceof ApiError && [401, 403].includes(query.error.status ?? 0))
  )
    return <FeedbackDialog message="无权访问业务模块。" eventKey={query.error ?? error} />;
  return (
    <Card variant="section">
      <UnsavedNavigation dirty={Boolean(editing)} description="业务模块还有未保存的内容。" />
      <CardHeader className="flex-row items-center justify-between gap-2">
        <RequirementSectionTitle>业务模块</RequirementSectionTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-2 rounded-lg bg-primary/5 px-4 py-3">
          {query.isError && query.error !== reviewReadError && (
            <FeedbackDialog
              title="模块加载失败"
              message={query.error.message}
              eventKey={query.errorUpdatedAt}
            />
          )}
          {query.isPending ? (
            <p className="text-sm text-muted-foreground">加载中…</p>
          ) : !query.data || queryUnavailable ? (
            !queryUnavailable && (
              <Button
                size="sm"
                variant="link"
                busy={query.isFetching}
                busyLabel="加载中…"
                onClick={() => void query.refetch()}
              >
                重新加载模块
              </Button>
            )
          ) : (
            <>
              {!query.data.items.length && !editing && (
                <p className="text-sm text-muted-foreground">
                  暂无业务模块，请手动添加或复制给 AI 生成。
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {query.data.items.map((module) => (
                  <Badge
                    key={module.id}
                    variant="outline"
                    className="h-auto min-h-7 max-w-full shrink bg-background px-2.5 py-1 whitespace-normal break-words text-left hover:bg-muted focus-visible:ring-inset disabled:cursor-default"
                    render={<button type="button" disabled={disabled || Boolean(editing)} />}
                    aria-label={`编辑模块 ${module.name}`}
                    onClick={() => {
                      setError(null);
                      setConflict(false);
                      setUnavailable(false);
                      candidate.current = null;
                      setEditing(module);
                      setName(module.name);
                    }}
                  >
                    {module.name}
                  </Badge>
                ))}
              </div>
            </>
          )}
          <FeedbackDialog
            message={error}
            type={uncertain ? 'warning' : 'error'}
            onClose={() => setError(null)}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {canWrite && (
            <CopyForAiButton
              reference={{ tenantId, projectId, type: 'requirement', id: requirementId }}
              successFeedback="button"
              showInstructionTooltip
              intent="generate_modules"
              label="AI生成业务模块"
            />
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={disabled || !query.data || Boolean(editing)}
            onClick={() => {
              setError(null);
              setConflict(false);
              setUnavailable(false);
              candidate.current = null;
              setEditing('new');
              setName('');
            }}
          >
            <Plus data-icon="inline-start" />
            手动添加
          </Button>
        </div>
      </CardContent>
      <Dialog
        open={Boolean(editing)}
        disablePointerDismissal
        onOpenChange={(open, details) => {
          if (!open && details.reason === 'escape-key') return;
          if (!open && !busy) {
            pending.current = null;
            setUncertain(false);
            setEditing(null);
            setError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing === 'new' ? '新增业务模块' : '编辑业务模块'}</DialogTitle>
          </DialogHeader>
          {editing && (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (!name.trim() || disabled || unavailable || conflict) return;
                void run(async () => {
                  if (editing === 'new') await save([name.trim()]);
                  else {
                    const result = await updateBusinessModule(
                      tenantId,
                      projectId,
                      requirementId,
                      editing.id,
                      {
                        name: name.trim(),
                        version: editing.version,
                      },
                    );
                    await commitModules(result);
                    setEditing(null);
                    setName('');
                  }
                });
              }}
            >
              <div className="space-y-2">
                <Label htmlFor={`${checkboxId}-name`}>业务模块名称</Label>
                <Input
                  id={`${checkboxId}-name`}
                  aria-label="业务模块名称"
                  placeholder="例如 权限管理"
                  className="min-w-40 flex-1"
                  value={name}
                  maxLength={100}
                  disabled={busy || uncertain}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
              {conflict && !unavailable && canWrite && !readOnly && (
                <ConflictReview
                  draft={name}
                  load={loadLatest}
                  onReviewed={(version) => {
                    if (
                      !canWrite ||
                      readOnly ||
                      !candidate.current ||
                      candidate.current.version !== version ||
                      !editing ||
                      editing === 'new' ||
                      candidate.current.id !== editing.id
                    )
                      return;
                    setEditing(candidate.current);
                    setConflict(false);
                    setError(null);
                    candidate.current = null;
                  }}
                />
              )}
              <DialogFooter>
                {editing !== 'new' && (
                  <Button
                    type="button"
                    variant="destructive"
                    className="sm:mr-auto"
                    aria-label={`删除模块 ${editing.name}`}
                    disabled={disabled || unavailable || uncertain || conflict}
                    onClick={() => setDeleteOpen(true)}
                  >
                    <Trash2 data-icon="inline-start" />
                    删除模块
                  </Button>
                )}
                <Button
                  type="submit"
                  size="sm"
                  disabled={disabled || unavailable || conflict || !name.trim()}
                >
                  {busy && <Spinner />}保存
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    pending.current = null;
                    setUncertain(false);
                    setEditing(null);
                  }}
                >
                  取消
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <FeedbackDialog
        type="confirm"
        title="删除业务模块"
        message={
          deleteOpen && editing && editing !== 'new'
            ? `删除“${editing.name}”？关联测试用例将改为未分类。`
            : null
        }
        destructive
        pending={busy}
        onClose={() => setDeleteOpen(false)}
        confirmLabel="删除模块"
        onConfirm={() => {
          if (disabled || unavailable || conflict || !editing || editing === 'new') return;
          setDeleteOpen(false);
          void run(async () => {
            const result = await deleteBusinessModule(
              tenantId,
              projectId,
              requirementId,
              editing.id,
              editing.version,
            );
            await commitModules(result, editing.id);
            setEditing(null);
            setName('');
          });
        }}
      />
    </Card>
  );
}
