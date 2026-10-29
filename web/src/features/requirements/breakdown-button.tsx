import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Sparkles } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import { aiAvailabilityQuery, featureAvailability } from '@/features/ai/availability';
import { confirmBreakdown, generateBreakdown } from '@/features/ai/api';
import { invalidateRequirementScope } from './queries';
import type { BreakdownDraft } from '@/features/ai/schemas';

const reasonText: Record<string, string> = {
  AI_DISABLED: '组织尚未启用 AI 能力，请联系管理员在设置中开启。',
  AI_FEATURE_DISABLED: '「需求拆解」能力已关闭，请联系管理员开启。',
  AI_NOT_CONFIGURED: '尚未配置 AI 提供商或模型，请联系管理员完成配置。',
  AI_QUOTA_EXCEEDED: '本月 AI 用量已达上限，请联系管理员调整配额。',
};
const priorities = ['P0', 'P1', 'P2', 'P3'] as const;

/** Hours arrive as a decimal string; an empty field means "not estimated". */
function estimateValue(value: string | null): string {
  return value ?? '';
}
function normaliseEstimate(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed.toFixed(2) : null;
}
function draftIssue(draft: BreakdownDraft): string | null {
  if (!draft.title.trim()) return '标题不能为空';
  const raw = estimateValue(draft.estimateHours).trim();
  if (raw && !normaliseEstimate(raw)) return '预估工时需为大于 0 的数字';
  return null;
}

export function BreakdownDialog({
  tenantId,
  projectId,
  requirementId,
  requirementVersion,
  open,
  onOpenChange,
}: {
  tenantId: string;
  projectId: string;
  requirementId: string;
  requirementVersion: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<BreakdownDraft[]>([]);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [created, setCreated] = useState(0);
  function updateDraft(index: number, patch: Partial<BreakdownDraft>): void {
    setDrafts((previous) =>
      previous.map((draft, current) => (current === index ? { ...draft, ...patch } : draft)),
    );
  }
  // Drafts are cleared right after a successful create, so guard against a
  // stale selection instead of assuming the index still exists.
  const selectedIssues = selected
    .filter((index) => Boolean(drafts[index]))
    .map((index) => ({ index, issue: draftIssue(drafts[index]!) }))
    .filter((entry) => entry.issue !== null);
  const generate = useMutation({
    mutationFn: () =>
      generateBreakdown(
        tenantId,
        projectId,
        requirementId,
        requirementVersion,
        crypto.randomUUID(),
      ),
    onSuccess: (result) => {
      setMessage(null);
      setCreated(0);
      if (result.status === 'success') {
        setDrafts(result.drafts);
        setRequestId(result.requestId);
        setSelected(result.drafts.map((_, index) => index));
      } else {
        setMessage('模型仍在生成，稍后重试；结果不会自动写入任务。');
      }
    },
    onError: (error: unknown) => {
      if (error instanceof ApiError && error.code === 1012)
        setMessage('需求内容已变化，请刷新后重新拆解。');
      else if (error instanceof ApiError && typeof error.code === 'number')
        setMessage(reasonText[String(error.code)] ?? error.message);
      else setMessage('拆解未完成，请稍后重试。');
    },
  });
  const confirm = useMutation({
    mutationFn: () =>
      confirmBreakdown(
        tenantId,
        projectId,
        requirementId,
        {
          requestId: requestId ?? '',
          sourceVersion: requirementVersion,
          tasks: selected.map((index) => {
            const draft = drafts[index]!;
            return {
              ...draft,
              title: draft.title.trim(),
              descriptionMd: draft.descriptionMd?.trim() ? draft.descriptionMd.trim() : null,
              estimateHours: normaliseEstimate(estimateValue(draft.estimateHours)),
            };
          }),
        },
        crypto.randomUUID(),
      ),
    onSuccess: async (result) => {
      setCreated(result.createdTasks.length);
      setDrafts([]);
      setSelected([]);
      setRequestId(null);
      await Promise.all([
        invalidateRequirementScope(queryClient, tenantId, projectId, requirementId),
        queryClient.invalidateQueries({
          queryKey: ['tenant', tenantId, 'project', projectId, 'tasks'],
        }),
        queryClient.invalidateQueries({
          queryKey: ['tenant', tenantId, 'project', projectId, 'dashboard'],
        }),
      ]);
    },
    onError: (error: unknown) =>
      setMessage(error instanceof ApiError ? error.message : '创建任务未完成，请稍后重试。'),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setDrafts([]);
          setRequestId(null);
          setMessage(null);
          setCreated(0);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>AI 需求拆解</DialogTitle>
          <DialogDescription>
            草稿可逐条修改标题、优先级、预估与描述；只有勾选的草稿会在确认后创建任务，AI
            不会自行写入。
          </DialogDescription>
        </DialogHeader>
        {message && (
          <Alert variant="destructive">
            <AlertCircle />
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        )}
        {created > 0 && (
          <Alert>
            <AlertTitle>已创建 {created} 个任务</AlertTitle>
            <AlertDescription>可在任务列表找到这些任务；草稿不会再保留。</AlertDescription>
          </Alert>
        )}
        {drafts.length === 0 ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              将按需求标题与描述生成 2–8 条任务草稿，估算与优先级为建议值。
            </p>
            <Button type="button" onClick={() => generate.mutate()} disabled={generate.isPending}>
              {generate.isPending && <Spinner />}
              {generate.isPending ? '正在生成…' : '开始拆解'}
            </Button>
          </div>
        ) : (
          <div className="flex max-h-[52vh] flex-col gap-2 overflow-y-auto">
            {drafts.map((draft, index) => {
              const issue = selected.includes(index) ? draftIssue(draft) : null;
              return (
                <div
                  key={index}
                  className="flex items-start gap-3 rounded-lg p-3 ring-1 ring-border"
                >
                  <input
                    type="checkbox"
                    className="mt-2 size-4 accent-[var(--primary)]"
                    checked={selected.includes(index)}
                    onChange={(event) =>
                      setSelected((previous) =>
                        event.target.checked
                          ? [...previous, index]
                          : previous.filter((value) => value !== index),
                      )
                    }
                    aria-label={`选择草稿 ${index + 1}`}
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <Input
                      value={draft.title}
                      aria-label={`草稿 ${index + 1} 标题`}
                      aria-invalid={Boolean(issue)}
                      onChange={(event) => updateDraft(index, { title: event.target.value })}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        value={draft.priority}
                        onValueChange={(value) =>
                          updateDraft(index, {
                            priority: value as BreakdownDraft['priority'],
                          })
                        }
                      >
                        <SelectTrigger className="w-28" aria-label={`草稿 ${index + 1} 优先级`}>
                          <SelectValue>{draft.priority}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {priorities.map((priority) => (
                            <SelectItem key={priority} value={priority}>
                              {priority}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Input
                        className="w-28"
                        inputMode="decimal"
                        placeholder="未估"
                        aria-label={`草稿 ${index + 1} 预估工时`}
                        value={estimateValue(draft.estimateHours)}
                        onChange={(event) =>
                          updateDraft(index, { estimateHours: event.target.value || null })
                        }
                      />
                      <span className="text-xs text-muted-foreground">小时</span>
                      {issue && <span className="text-xs text-destructive">{issue}</span>}
                    </div>
                    <Textarea
                      rows={2}
                      placeholder="描述（可选）"
                      aria-label={`草稿 ${index + 1} 描述`}
                      value={draft.descriptionMd ?? ''}
                      onChange={(event) =>
                        updateDraft(index, { descriptionMd: event.target.value || null })
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {selectedIssues.length > 0 && (
          <p className="text-xs text-destructive">
            选中的草稿还有 {selectedIssues.length} 条待修正（标题不能为空，预估工时需大于 0）。
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
          {drafts.length > 0 && (
            <Button
              type="button"
              disabled={selected.length === 0 || selectedIssues.length > 0 || confirm.isPending}
              onClick={() => confirm.mutate()}
            >
              {confirm.isPending && <Spinner />}
              确认创建 {selected.length} 个任务
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
export function BreakdownButton({
  tenantId,
  projectId,
  requirementId,
  requirementVersion,
}: {
  tenantId: string;
  projectId: string;
  requirementId: string;
  requirementVersion: number;
}) {
  const [open, setOpen] = useState(false);
  const availability = useQuery(aiAvailabilityQuery(tenantId));
  const feature = featureAvailability(availability.data, 'breakdown');
  const title = feature.available
    ? '用 AI 生成任务草稿，人工确认后创建'
    : (reasonText[feature.reason ?? ''] ?? 'AI 需求拆解当前不可用');
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!feature.available}
        title={title}
        onClick={() => setOpen(true)}
      >
        <Sparkles data-icon="inline-start" />
        AI 拆解
      </Button>
      <BreakdownDialog
        tenantId={tenantId}
        projectId={projectId}
        requirementId={requirementId}
        requirementVersion={requirementVersion}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  );
}
