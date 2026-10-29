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
import { Spinner } from '@/components/ui/spinner';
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
          tasks: selected.map((index) => drafts[index]!).filter(Boolean),
        },
        crypto.randomUUID(),
      ),
    onSuccess: async (result) => {
      setCreated(result.createdTasks.length);
      setDrafts([]);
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
            草稿只作参考，勾选后才会创建任务；数字与排期以服务端数据为准，AI 不会自动写入。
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
            {drafts.map((draft, index) => (
              <label
                key={`${draft.title}-${index}`}
                className="flex items-start gap-3 rounded-lg p-2 ring-1 ring-border"
              >
                <input
                  type="checkbox"
                  className="mt-1 size-4 accent-[var(--primary)]"
                  checked={selected.includes(index)}
                  onChange={(event) =>
                    setSelected((previous) =>
                      event.target.checked
                        ? [...previous, index]
                        : previous.filter((value) => value !== index),
                    )
                  }
                  aria-label={`选择草稿 ${draft.title}`}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-sm font-medium">{draft.title}</span>
                  {draft.descriptionMd && (
                    <span className="line-clamp-2 text-xs text-muted-foreground">
                      {draft.descriptionMd}
                    </span>
                  )}
                  <span className="text-xs text-muted-foreground">
                    {draft.priority} · 预估 {draft.estimateHours ?? '未估'} h
                  </span>
                </span>
              </label>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            关闭
          </Button>
          {drafts.length > 0 && (
            <Button
              type="button"
              disabled={selected.length === 0 || confirm.isPending}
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
