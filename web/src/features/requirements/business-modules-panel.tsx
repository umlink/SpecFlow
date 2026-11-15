import { useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Spinner } from '@/components/ui/spinner';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { RequirementSectionTitle } from './requirement-section-title';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ApiError } from '@/lib/api/client';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import {
  addBusinessModules,
  businessModulesQuery,
  deleteBusinessModule,
  generateBusinessModules,
  updateBusinessModule,
  type BusinessModule,
  type GeneratedModules,
} from './business-modules-api';

export function BusinessModulesPanel({
  tenantId,
  projectId,
  requirementId,
  sourceVersion,
  canWrite,
  canGenerate,
}: {
  tenantId: string;
  projectId: string;
  requirementId: string;
  sourceVersion: number;
  canWrite: boolean;
  canGenerate: boolean;
}) {
  const checkboxId = useId();
  const [uncertain, setUncertain] = useState(false);
  const query = useQuery(businessModulesQuery(tenantId, projectId, requirementId));
  const client = useQueryClient();
  const [editing, setEditing] = useState<BusinessModule | 'new' | null>(null);
  const [name, setName] = useState('');
  const [candidates, setCandidates] = useState<GeneratedModules | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const generation = useRef<{ key: string; sourceVersion: number } | null>(null);
  const [generationUncertain, setGenerationUncertain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<{ key: string; body: Parameters<typeof addBusinessModules>[3] } | null>(
    null,
  );
  const lock = useRef(false);
  const disabled = !canWrite || busy || generating;
  async function run(action: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) await query.refetch();
      setError(cause instanceof Error ? cause.message : '操作失败，请重试。');
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  async function refresh() {
    await Promise.all([
      client.invalidateQueries({
        queryKey: ['tenant', tenantId, 'project', projectId, 'business-modules'],
      }),
      client.invalidateQueries({ queryKey: ['tenant', tenantId, 'project', projectId, 'testing'] }),
    ]);
  }
  async function save(names: string[], generated?: GeneratedModules) {
    if (!query.data) return;
    const body = {
      version: generated?.version ?? query.data.version,
      names,
      ...(generated
        ? { sourceVersion: generated.sourceVersion, prdVersion: generated.prdVersion }
        : {}),
    };
    pending.current ??= { key: crypto.randomUUID(), body };
    try {
      await addBusinessModules(
        tenantId,
        projectId,
        requirementId,
        pending.current.body,
        pending.current.key,
      );
      pending.current = null;
      setUncertain(false);
      setEditing(null);
      setCandidates(null);
      setName('');
      await refresh();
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
  return (
    <Card variant="section">
      <UnsavedNavigation
        dirty={Boolean(editing) || Boolean(candidates)}
        description="业务模块还有未保存的内容。"
      />
      <CardHeader className="flex-row items-center justify-between gap-2">
        <RequirementSectionTitle>业务模块</RequirementSectionTitle>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="default"
            disabled={disabled || !canGenerate || !query.data || Boolean(editing)}
            onClick={() => {
              setGenerating(true);
              setError(null);
              const attempt = generation.current ?? { key: crypto.randomUUID(), sourceVersion };
              generation.current = attempt;
              void generateBusinessModules(
                tenantId,
                projectId,
                requirementId,
                attempt.sourceVersion,
                attempt.key,
              )
                .then((result) => {
                  setCandidates(result);
                  setSelected(result.names);
                  generation.current = null;
                  setGenerationUncertain(false);
                })
                .catch((cause: unknown) => {
                  const rejected =
                    cause instanceof ApiError &&
                    cause.status !== null &&
                    cause.status >= 400 &&
                    cause.status < 500;
                  if (rejected) generation.current = null;
                  setGenerationUncertain(!rejected);
                  setError(cause instanceof Error ? cause.message : '生成失败，请重试。');
                })
                .finally(() => setGenerating(false));
            }}
          >
            {generating ? <Spinner /> : <Sparkles data-icon="inline-start" />}
            {generationUncertain ? '重试原请求' : 'AI 生成'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={disabled || !query.data || Boolean(editing)}
            onClick={() => {
              setError(null);
              setEditing('new');
              setName('');
            }}
          >
            <Plus data-icon="inline-start" />
            新增模块
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-2 rounded-lg bg-primary/5 px-4 py-3">
          {query.isPending ? (
            <p className="text-sm text-muted-foreground">加载中…</p>
          ) : query.isError ? (
            <p role="alert" className="text-sm text-destructive">
              模块加载失败。
              <Button size="sm" variant="link" onClick={() => void query.refetch()}>
                重试
              </Button>
            </p>
          ) : (
            <>
              {!query.data.items.length && !editing && (
                <p className="text-sm text-muted-foreground">
                  暂无业务模块，请手动添加或使用 AI 生成。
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
          {error && !candidates && !editing && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
      </CardContent>
      <Dialog
        open={Boolean(editing)}
        onOpenChange={(open) => {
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
            <DialogDescription>填写业务模块名称后保存。</DialogDescription>
          </DialogHeader>
          {editing && (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (!name.trim()) return;
                void run(async () => {
                  if (editing === 'new') await save([name.trim()]);
                  else {
                    await updateBusinessModule(tenantId, projectId, requirementId, editing.id, {
                      name: name.trim(),
                      version: editing.version,
                    });
                    setEditing(null);
                    setName('');
                    await refresh();
                  }
                });
              }}
            >
              <div className="space-y-2">
                <Label htmlFor={`${checkboxId}-name`}>业务模块名称</Label>
                <Input
                  id={`${checkboxId}-name`}
                  aria-label="业务模块名称"
                  className="min-w-40 flex-1"
                  value={name}
                  maxLength={100}
                  disabled={busy || uncertain}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <DialogFooter>
                {editing !== 'new' && (
                  <Button
                    type="button"
                    variant="destructive"
                    className="sm:mr-auto"
                    aria-label={`删除模块 ${editing.name}`}
                    disabled={disabled || uncertain}
                    onClick={() => {
                      if (window.confirm(`删除“${editing.name}”？关联测试用例将改为未分类。`))
                        void run(async () => {
                          await deleteBusinessModule(
                            tenantId,
                            projectId,
                            requirementId,
                            editing.id,
                            editing.version,
                          );
                          setEditing(null);
                          setName('');
                          await refresh();
                        });
                    }}
                  >
                    <Trash2 data-icon="inline-start" />
                    删除模块
                  </Button>
                )}
                <Button type="submit" size="sm" disabled={disabled || !name.trim()}>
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
      <Dialog
        open={Boolean(candidates)}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setCandidates(null);
            pending.current = null;
            setUncertain(false);
          }
        }}
      >
        <DialogContent scrollable={false} className="flex max-h-[80dvh] flex-col sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>确认业务模块</DialogTitle>
            <DialogDescription>选择要保存的模块，已存在的同名模块会自动跳过。</DialogDescription>
          </DialogHeader>
          {candidates && (
            <>
              <label htmlFor={`${checkboxId}-all`} className="flex items-center gap-2 text-sm">
                <Checkbox
                  id={`${checkboxId}-all`}
                  checked={
                    candidates.names.length > 0 && selected.length === candidates.names.length
                  }
                  disabled={busy || uncertain}
                  onCheckedChange={(checked) =>
                    setSelected(checked === true ? candidates.names : [])
                  }
                />
                全选
              </label>
              <ScrollArea className="min-h-0 flex-1" contentClassName="space-y-3 py-2">
                {candidates.names.length ? (
                  candidates.names.map((value, index) => (
                    <label
                      key={value}
                      htmlFor={`${checkboxId}-${index}`}
                      className="flex items-center gap-2 text-sm"
                    >
                      <Checkbox
                        id={`${checkboxId}-${index}`}
                        checked={selected.includes(value)}
                        disabled={busy || uncertain}
                        onCheckedChange={(checked) =>
                          setSelected((old) =>
                            checked === true
                              ? [...old, value]
                              : old.filter((item) => item !== value),
                          )
                        }
                      />
                      <span className="break-words">{value}</span>
                    </label>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">
                    未生成业务模块，请核对需求内容或手动添加。
                  </p>
                )}
              </ScrollArea>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <DialogFooter>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setCandidates(null);
                    pending.current = null;
                    setUncertain(false);
                  }}
                >
                  取消
                </Button>
                <Button
                  disabled={disabled || !selected.length}
                  onClick={() => void run(() => save(selected, candidates))}
                >
                  {busy && <Spinner />}确认保存（{selected.length}）
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
