import { FeedbackDialog } from '@/components/common/error-dialog';
import { useDeferredValue, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { projectCandidatesQuery } from '@/features/projects';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from '@/components/common/option-dropdown';
import { ApiError } from '@/lib/api/client';
import { updateRequirementFields } from './api';
import { invalidateRequirementScope, requirementDetailQuery } from './queries';
import type { RequirementDetail } from './schemas';

export function RequirementAssigneeField({
  tenantId,
  projectId,
  requirement,
  disabled,
}: {
  tenantId: string;
  projectId: string;
  requirement: RequirementDetail;
  disabled: boolean;
}) {
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const deferred = useDeferredValue(search);
  const [open, setOpen] = useState(false);
  const members = useQuery(
    projectCandidatesQuery(tenantId, projectId, deferred, open && !disabled),
  );
  const [intent, setIntent] = useState<string | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  async function save(value: string) {
    if (pending || disabled) return;
    setIntent(value);
    setPending(true);
    setMessage(null);
    setFailed(false);
    try {
      await updateRequirementFields(
        tenantId,
        projectId,
        requirement.id,
        { assigneeId: value === 'unassigned' ? null : value },
        requirement.version,
      );
      await invalidateRequirementScope(client, tenantId, projectId, requirement.id);
      setIntent(undefined);
      setMessage(null);
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof ApiError ? error.message : '保存失败，本次选择已保留。');
    } finally {
      setPending(false);
    }
  }
  const selected = intent ?? requirement.assignee?.id ?? 'unassigned';
  const chosen = members.data?.items.find((member) => member.userId === selected);
  return (
    <Field>
      <FieldLabel htmlFor="requirement-assignee">负责人</FieldLabel>
      <Select
        open={open}
        onOpenChange={setOpen}
        value={selected}
        disabled={disabled || pending}
        onValueChange={(value) => {
          if (value) void save(value);
        }}
      >
        <SelectTrigger id="requirement-assignee" className="w-full">
          <SelectValue>
            {selected === 'unassigned'
              ? '未分配'
              : (chosen?.displayName ?? requirement.assignee?.displayName ?? '所选成员')}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          <Input
            aria-label="搜索需求负责人"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索项目成员"
            onKeyDown={(event) => event.stopPropagation()}
          />
          <SelectGroup>
            <SelectItem value="unassigned">未分配</SelectItem>
            {members.data?.items.map((member) => (
              <SelectItem key={member.userId} value={member.userId}>
                {member.displayName}
              </SelectItem>
            ))}
          </SelectGroup>
          {members.isPending && <p className="p-2 text-xs">正在加载成员…</p>}
          {members.isError && (
            <Button variant="ghost" size="sm" onClick={() => void members.refetch()}>
              重试加载成员
            </Button>
          )}
        </SelectContent>
      </Select>
      {pending && (
        <p role="status" className="text-xs text-muted-foreground">
          正在保存负责人…
        </p>
      )}
      <FeedbackDialog message={!pending ? message : null} onClose={() => setMessage(null)} />
      {members.isError && (
        <FeedbackDialog title="成员加载失败" message="请重试加载成员。" eventKey={members.error} />
      )}
      {failed && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={pending || disabled}
            onClick={() =>
              void client.refetchQueries({
                queryKey: requirementDetailQuery(tenantId, projectId, requirement.id).queryKey,
              })
            }
          >
            加载最新值
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={pending || disabled}
            onClick={() => intent && void save(intent)}
          >
            重新保存选择
          </Button>
        </div>
      )}
    </Field>
  );
}
