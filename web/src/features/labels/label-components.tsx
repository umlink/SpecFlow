import { FeedbackDialog } from '@/components/common/error-dialog';
import { ConflictReview } from '@/components/business/conflict-review';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FilterTrigger } from '@/components/common/filter-trigger';
import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Checkbox } from '@/components/ui/checkbox';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel, FieldSet, FieldLegend } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { labelKey, labelsQuery } from './queries';
import { createLabel, deleteLabel, updateLabel } from './api';
import { labelColors, labelColorNames, labelColorSchema } from './schemas';
import type { ItemLabel, ProjectLabel, LabelColor } from './schemas';
import { ApiError, isReadAccessFailure } from '@/lib/api/client';
const message = (error: unknown) =>
  error instanceof ApiError
    ? error.code === serverErrorCodes.VERSION_CONFLICT
      ? '标签已被更新，请核对最新内容后重试。'
      : error.message
    : '保存未完成，请重试。';
function ColorSelect({
  value,
  onChange,
  disabled,
}: {
  value: LabelColor;
  onChange: (color: LabelColor) => void;
  disabled?: boolean;
}) {
  return (
    <Select
      value={value}
      onValueChange={(color) => {
        const parsed = labelColorSchema.safeParse(color);
        if (parsed.success) onChange(parsed.data);
      }}
      disabled={disabled}
    >
      <SelectTrigger aria-label="标签颜色" className="w-28">
        <SelectValue>{labelColorNames[value]}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {labelColorSchema.options.map((color) => (
            <SelectItem key={color} value={color}>
              {labelColorNames[color]}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
export function LabelBadges({ labels }: { labels: ItemLabel[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {labels.map((label) => (
        <Badge key={label.id} variant="secondary" className="max-w-36">
          <span
            className="size-1.5 rounded-full"
            style={{ backgroundColor: labelColors[label.color] }}
          />
          <span className="truncate">{label.name}</span>
        </Badge>
      ))}
    </div>
  );
}
export function LabelFilter({
  tenantId,
  projectId,
  value,
  onChange,
  variant = 'select',
  className,
}: {
  tenantId: string;
  projectId: string;
  value: string;
  onChange: (id: string | null) => void;
  variant?: 'select' | 'dropdown';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const query = useQuery({ ...labelsQuery(tenantId, projectId), enabled: open || Boolean(value) });
  function changeOpen(next: boolean) {
    setOpen(next);
    if (next) setHasOpened(true);
  }
  const feedback = (
    <FeedbackDialog
      title="标签加载失败"
      message={hasOpened && query.isError && !query.isFetching ? '未能加载项目标签。' : null}
      eventKey={query.error}
    />
  );
  const options = isReadAccessFailure(query.error) ? [] : (query.data?.items ?? []);
  const selectedLabel = options.find((label) => label.id === value)?.name;
  if (variant === 'dropdown')
    return (
      <DropdownMenu open={open} onOpenChange={changeOpen}>
        {feedback}
        <DropdownMenuTrigger
          render={
            <FilterTrigger
              className={cn('w-36', className)}
              aria-label="按标签筛选"
              tooltip={selectedLabel ?? ''}
            />
          }
        >
          <span className="truncate">{selectedLabel ?? (value ? '已选标签' : '全部标签')}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {query.isPending && (
            <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
              正在加载标签…
            </p>
          )}
          <DropdownMenuRadioGroup
            value={value || 'all'}
            onValueChange={(id: unknown) => {
              if (typeof id === 'string') onChange(id === 'all' ? null : id);
            }}
          >
            <DropdownMenuRadioItem value="all">全部标签</DropdownMenuRadioItem>
            {options.map((label) => (
              <DropdownMenuRadioItem key={label.id} value={label.id}>
                {label.name}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  return (
    <Select
      open={open}
      onOpenChange={changeOpen}
      value={value || 'all'}
      onValueChange={(id) => onChange(id === 'all' ? null : id)}
    >
      {feedback}
      <SelectTrigger aria-label="按标签筛选" className={cn('w-36', className)}>
        <SelectValue>{selectedLabel ?? (value ? '已选标签' : '全部标签')}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {query.isPending && (
            <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
              正在加载标签…
            </p>
          )}
          <SelectItem value="all">全部标签</SelectItem>
          {options.map((label) => (
            <SelectItem key={label.id} value={label.id}>
              {label.name}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
export function ItemLabels({
  tenantId,
  projectId,
  labels,
  disabled,
  onSave,
}: {
  tenantId: string;
  projectId: string;
  labels: ItemLabel[];
  disabled: boolean;
  onSave: (ids: string[]) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const query = useQuery({ ...labelsQuery(tenantId, projectId), enabled: open });
  const accessLost = isReadAccessFailure(query.error);
  const options = accessLost ? [] : (query.data?.items ?? []);
  const [ids, setIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => onSave(ids),
    onSuccess: () => setOpen(false),
    onError: (error: unknown) => setError(message(error)),
  });
  return (
    <section className="flex flex-wrap items-center gap-2" aria-label="事项标签">
      {!accessLost && labels.length > 0 && <LabelBadges labels={labels} />}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={labels.length === 0 ? 'px-0' : undefined}
        disabled={disabled}
        onClick={() => {
          setIds(labels.map((label) => label.id));
          setError(null);
          setOpen(true);
        }}
      >
        设置标签
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>设置项目标签</DialogTitle>
            <DialogDescription>
              最多选择 20 个标签；标签由项目管理者在项目设置维护。
            </DialogDescription>
          </DialogHeader>
          <FieldSet className="max-h-[50vh] overflow-y-auto">
            <FieldLegend>可用标签</FieldLegend>
            {query.isPending && <Spinner aria-label="正在加载标签" />}
            <FieldGroup>
              {options.map((label) => (
                <Field key={label.id} orientation="horizontal">
                  <Checkbox
                    id={`label-${label.id}`}
                    checked={ids.includes(label.id)}
                    disabled={save.isPending || (!ids.includes(label.id) && ids.length >= 20)}
                    onCheckedChange={(checked) =>
                      setIds((current) =>
                        checked ? [...current, label.id] : current.filter((id) => id !== label.id),
                      )
                    }
                  />
                  <FieldLabel htmlFor={`label-${label.id}`}>{label.name}</FieldLabel>
                </Field>
              ))}
            </FieldGroup>
          </FieldSet>
          {query.isSuccess && !query.data.items.length && (
            <p className="text-sm text-muted-foreground">项目尚无标签。</p>
          )}
          <FeedbackDialog
            title="标签加载失败"
            eventKey={query.error}
            message={open && query.isError && !query.isFetching ? '未能加载项目标签。' : null}
          />
          {error && (
            <FeedbackDialog eventKey={error} message={error} onClose={() => setError(null)} />
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button
              type="button"
              disabled={disabled || !query.isSuccess}
              busy={save.isPending}
              busyLabel="保存中…"
              onClick={() => save.mutate()}
            >
              保存标签
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
function LabelRow({
  tenantId,
  projectId,
  label,
  changed,
}: {
  tenantId: string;
  projectId: string;
  label: ProjectLabel;
  changed: () => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const [version, setVersion] = useState(label.version);
  const [name, setName] = useState(label.name);
  const [color, setColor] = useState(label.color);
  const [removing, setRemoving] = useState(false);
  const edit = useMutation({
    mutationFn: () => updateLabel(tenantId, projectId, label.id, { name, color, version }),
    onSuccess: async (next) => {
      setVersion(next.version);
      await changed();
    },
  });
  const remove = useMutation({
    mutationFn: () => deleteLabel(tenantId, projectId, label.id, version),
    onSuccess: changed,
  });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Input
          value={name}
          maxLength={32}
          aria-label={`标签名称 ${label.name}`}
          onChange={(event) => setName(event.target.value)}
          className="min-w-24 flex-1"
        />
        <ColorSelect value={color} onChange={setColor} />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={edit.isPending || !name.trim()}
          onClick={() => edit.mutate()}
        >
          保存
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setRemoving(true)}>
          删除
        </Button>
      </div>
      {edit.error instanceof ApiError && edit.error.code === serverErrorCodes.VERSION_CONFLICT && (
        <ConflictReview
          draft={`名称：${name}\n颜色：${labelColorNames[color]}`}
          load={async () => {
            const next = await queryClient.fetchQuery({
              ...labelsQuery(tenantId, projectId),
              staleTime: 0,
            });
            const current = next.items.find((item) => item.id === label.id);
            if (!current) throw new Error('Label unavailable');
            return {
              version: current.version,
              content: `名称：${current.name}\n颜色：${labelColorNames[current.color]}`,
            };
          }}
          onReviewed={(next) => {
            setVersion(next);
            edit.reset();
          }}
        />
      )}
      {edit.error && (
        <FeedbackDialog
          eventKey={edit.error}
          message={<>{message(edit.error)} 输入已保留，请先核对最新内容。</>}
        />
      )}
      <Dialog open={removing} onOpenChange={setRemoving}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除标签“{label.name}”？</DialogTitle>
            <DialogDescription>该标签将从需求和任务中解绑，事项本身会保留。</DialogDescription>
          </DialogHeader>
          {remove.error && (
            <FeedbackDialog eventKey={remove.error} message={message(remove.error)} />
          )}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setRemoving(false)}>
              取消
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
export function ProjectLabelsPanel({
  tenantId,
  projectId,
}: {
  tenantId: string;
  projectId: string;
}) {
  const client = useQueryClient();
  const query = useQuery(labelsQuery(tenantId, projectId));
  const [name, setName] = useState('');
  const [color, setColor] = useState<LabelColor>('neutral');
  const [key, setKey] = useState(() => crypto.randomUUID());
  const changed = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: labelKey(tenantId, projectId) }),
      client.invalidateQueries({
        predicate: (query) => {
          const k = query.queryKey;
          return (
            k[0] === 'tenant' &&
            k[1] === tenantId &&
            k[2] === 'project' &&
            k[3] === projectId &&
            ['task', 'tasks', 'task-children', 'requirement', 'requirements'].some(
              (topic) => topic === k[4],
            )
          );
        },
      }),
    ]);
  };
  const add = useMutation({
    mutationFn: () => createLabel(tenantId, projectId, { name, color }, key),
    onSuccess: async () => {
      setName('');
      setKey(crypto.randomUUID());
      await changed();
    },
  });
  return (
    <Card variant="section">
      <CardHeader>
        <CardTitle>项目标签</CardTitle>
        <CardDescription>
          用于需求和任务分类；项目成员分配，管理者维护，最多 100 个。
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {query.isError ? (
          <>
            <FeedbackDialog
              eventKey={query.error}
              title="标签加载失败"
              message={
                query.error instanceof ApiError ? query.error.message : '暂时无法加载项目标签。'
              }
            />
            <p className="text-sm text-muted-foreground">暂不可用</p>
          </>
        ) : query.isPending ? (
          <Spinner aria-label="正在加载项目标签" />
        ) : query.data?.canManage ? (
          <>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="new-project-label">新增标签</FieldLabel>
                <div className="flex flex-wrap gap-2">
                  <Input
                    id="new-project-label"
                    value={name}
                    maxLength={32}
                    placeholder="例如：前端、待澄清"
                    onChange={(event) => {
                      setName(event.target.value);
                      setKey(crypto.randomUUID());
                    }}
                    className="min-w-24 flex-1"
                    disabled={add.isPending}
                  />
                  <ColorSelect
                    value={color}
                    onChange={(next) => {
                      setColor(next);
                      setKey(crypto.randomUUID());
                    }}
                    disabled={add.isPending}
                  />
                  <Button
                    type="button"
                    disabled={!name.trim() || query.data.items.length >= 100}
                    busy={add.isPending}
                    busyLabel="添加中…"
                    onClick={() => add.mutate()}
                  >
                    添加标签
                  </Button>
                </div>
              </Field>
            </FieldGroup>
            {add.error && <FeedbackDialog eventKey={add.error} message={message(add.error)} />}
            {query.data.items.map((label) => (
              <LabelRow
                key={label.id}
                tenantId={tenantId}
                projectId={projectId}
                label={label}
                changed={changed}
              />
            ))}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            标签管理只对有项目内容访问权的管理者开放；归档项目只读。
          </p>
        )}
      </CardContent>
    </Card>
  );
}
