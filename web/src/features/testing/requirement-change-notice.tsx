import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { TruncatedText } from '@/components/common/truncated-text';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { paths } from '@/lib/paths';
import { updateLabel } from '@/features/projects/format';
import { settingsQuery } from '@/features/settings/queries';
import { markTestCaseChangeRead } from './api';
import { contentChangeContextQuery } from './queries';

const changeFieldLabels: Record<string, string> = {
  title: '需求名称',
  descriptionMd: '需求概述',
  acceptanceCriteriaMd: '验收标准',
  content: '资料内容',
};

function changeFieldsLabel(fields: string[]): string {
  return fields.map((field) => changeFieldLabels[field] ?? field).join('、');
}

export function RequirementChangeNotice({
  tenantId,
  projectId,
  requirementId,
}: {
  tenantId: string;
  projectId: string;
  requirementId: string;
}) {
  const client = useQueryClient();
  const context = useQuery(contentChangeContextQuery(tenantId, projectId, requirementId));
  const settings = useQuery(settingsQuery(tenantId));
  const readIntent = useRef<{ revision: number; key: string } | null>(null);
  const [confirmRead, setConfirmRead] = useState(false);
  const [confirmRevision, setConfirmRevision] = useState<number | null>(null);
  const read = useMutation({
    mutationFn: (revision: number) => {
      if (readIntent.current?.revision !== revision)
        readIntent.current = { revision, key: crypto.randomUUID() };
      return markTestCaseChangeRead(
        tenantId,
        projectId,
        requirementId,
        revision,
        readIntent.current.key,
      );
    },
    onSuccess: async (saved) => {
      readIntent.current = null;
      setConfirmRevision(null);
      const key = contentChangeContextQuery(tenantId, projectId, requirementId).queryKey;
      await client.cancelQueries({ queryKey: key, exact: true });
      client.setQueryData<typeof saved>(key, (old) => {
        if (!old) return old;
        if (old.latestChangeRevision > saved.latestChangeRevision) return old;
        if (old.latestChangeRevision === saved.latestChangeRevision) {
          if (!old.changeNotice) return old;
          if (saved.changeNotice && old.changeNotice.fromRevision > saved.changeNotice.fromRevision)
            return old;
        }
        return saved;
      });
    },
  });
  const notice = context.data?.changeNotice;
  if (!notice) return null;
  const summary = notice.changes
    .map((change) => {
      const subject =
        change.sourceName ?? (change.sourceKind === 'requirement' ? '需求正文' : '需求资料');
      const fields = changeFieldsLabel(change.changedFields);
      const detail = fields ? `（${fields}）` : '';
      return `${subject}${detail}`;
    })
    .filter((value, index, values) => values.indexOf(value) === index);
  const latestChangeTime = notice.changes.reduce<string | null>(
    (latest, change) => (!latest || change.createdAt > latest ? change.createdAt : latest),
    null,
  );
  const time = latestChangeTime
    ? updateLabel(latestChangeTime, settings.data?.timezone ?? 'Asia/Shanghai')
    : null;
  return (
    <Alert className="shrink-0">
      <AlertTitle>需求内容有更新</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <TruncatedText text={summary.join('；') || '需求资料已更新'} className="flex-1" />
        {time && <span className="whitespace-nowrap text-muted-foreground">更新于 {time}</span>}
        <a
          href={paths.requirement(tenantId, projectId, requirementId)}
          className="inline-flex items-center gap-1 whitespace-nowrap underline underline-offset-3"
        >
          查看需求 <ExternalLink className="size-3" />
        </a>
        <Button
          size="sm"
          variant="secondary"
          disabled={read.isPending}
          onClick={() => {
            setConfirmRevision(notice.toRevision);
            setConfirmRead(true);
          }}
        >
          {read.isPending && <Spinner data-icon="inline-start" />}
          不再提示
        </Button>
      </AlertDescription>
      <Dialog open={confirmRead} onOpenChange={setConfirmRead}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>不再提示当前变更？</DialogTitle>
            <DialogDescription>
              仅隐藏你已看过的当前变更；后续需求内容更新仍会提示。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setConfirmRead(false)}>
              取消
            </Button>
            <Button
              type="button"
              disabled={read.isPending}
              onClick={() => {
                if (confirmRevision === null) return;
                setConfirmRead(false);
                read.mutate(confirmRevision);
              }}
            >
              确认不再提示
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <FeedbackDialog
        title="未能停止提示"
        eventKey={read.error}
        message={read.error instanceof Error ? read.error.message : null}
        actions={
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={read.isPending}
            onClick={() => {
              const revision = confirmRevision ?? notice.toRevision;
              if (revision !== null) read.mutate(revision);
            }}
          >
            重试
          </Button>
        }
      />
    </Alert>
  );
}
