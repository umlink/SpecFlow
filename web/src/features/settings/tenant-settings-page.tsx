import { FeedbackDialog } from '@/components/common/error-dialog';
import { detailSectionHeadingClassName } from '@/components/common/section-heading';
import { detailTitleClassName } from '@/components/common/title-input';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { ConflictReview } from '@/components/business/conflict-review';
import { Checkbox } from '@/components/ui/checkbox';
import { notificationTypeLabels } from '@/features/notifications/format';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useParams, useSearchParams } from 'react-router';
import { MailPlus, ScrollText, SlidersHorizontal, UsersRound } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, isReadAccessFailure } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { cn } from '@/lib/utils';
import { updateTenantSettings } from './api';
import { MembersPanel } from './settings-members-panel';
import { InvitationsPanel } from './settings-invitations-panel';
import { AuditPanel } from '@/features/audit/audit-panel';
import { settingsQuery } from './queries';
import { workCalendarScope } from '@/features/timesheets/queries';
import { notificationDefaultKeys, tenantSettingsFormSchema, workdayLabels } from './schemas';
import type { TenantSettings, TenantSettingsForm } from './schemas';

const notificationLabels: Record<string, string> = {
  ...notificationTypeLabels,
  mention: '提及',
};

const settingsActionsClassName = 'flex shrink-0 items-center gap-2 border-t pt-4';
const notificationOptionsClassName =
  'grid overflow-hidden rounded-lg border border-border sm:grid-cols-2';
const notificationOptionClassName =
  'flex min-w-0 items-center justify-between gap-4 border-border px-4 py-3 text-sm not-first:border-t sm:nth-2:border-t-0 sm:even:border-l sm:last:odd:col-span-2';
function formFrom(settings: TenantSettings): TenantSettingsForm {
  return {
    developerAccessEnabled: settings.developerAccessEnabled,
    name: settings.name,
    timezone: settings.timezone,
    timesheetStepHours: settings.timesheetStepHours,
    timesheetDailyMaxHours: settings.timesheetDailyMaxHours,
    timesheetEditWindowDays: settings.timesheetEditWindowDays,
    workdays: settings.workdays,
    standardDailyHours: settings.standardDailyHours,
    notificationDefaults: Object.fromEntries(
      notificationDefaultKeys.map((key) => [key, settings.notificationDefaults[key] ?? true]),
    ),
  };
}
const settingsLabels: Record<keyof TenantSettingsForm, string> = {
  developerAccessEnabled: '允许 SpecFlow 接入',
  name: '组织名称',
  timezone: '时区',
  timesheetStepHours: '工时步长',
  timesheetDailyMaxHours: '每日工时上限',
  timesheetEditWindowDays: '工时编辑窗口天数',
  workdays: '工作日',
  standardDailyHours: '标准日工时',
  notificationDefaults: '默认通知',
};
function settingsContent(
  values: Partial<Omit<TenantSettingsForm, 'notificationDefaults'>> & {
    notificationDefaults?: Record<string, boolean | undefined>;
  },
): string {
  const fields: Record<string, unknown> = values;
  return Object.entries(settingsLabels)
    .map(([key, label]) => {
      let text = '';
      const value = fields[key];
      if (key === 'workdays')
        text = (values.workdays ?? [])
          .map((day) => workdayLabels.find((item) => item.value === day)?.label ?? '')
          .join('、');
      else if (key === 'notificationDefaults')
        text = Object.entries(values.notificationDefaults ?? {})
          .map(
            ([type, enabled]) =>
              `${notificationLabels[type] ?? '通知'}：${enabled ? '开启' : '关闭'}`,
          )
          .join('；');
      else if (typeof value === 'boolean') text = value ? '开启' : '关闭';
      else if (typeof value === 'string' || typeof value === 'number') text = String(value);
      return `${label}：${text}`;
    })
    .join('\n');
}
function SettingsForm({
  tenantId,
  settings,
  onReviewError,
}: {
  tenantId: string;
  settings: TenantSettings;
  onReviewError: (error: unknown) => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm<TenantSettingsForm>({
    resolver: zodResolver(tenantSettingsFormSchema),
    defaultValues: formFrom(settings),
  });
  const [message, setMessage] = useState<string | null>(null);
  const [version, setVersion] = useState(settings.version);
  const [conflict, setConflict] = useState(false);
  const save = useMutation({
    mutationFn: (values: TenantSettingsForm) =>
      updateTenantSettings(tenantId, { ...settings, version }, values),
    onSuccess: (next) => {
      queryClient.setQueryData(settingsQuery(tenantId).queryKey, next);
      void queryClient.invalidateQueries({ queryKey: workCalendarScope(tenantId) });
      form.reset(formFrom(next));
      setVersion(next.version);
      setConflict(false);
      setMessage(null);
    },
    onError: (error: unknown) => {
      if (error instanceof ApiError && error.code === serverErrorCodes.VERSION_CONFLICT) {
        setConflict(true);
        setMessage('设置已被其他人修改，请核对最新内容后重试；你的输入仍保留在表单中。');
        return;
      }
      setMessage(error instanceof ApiError ? error.message : '保存未完成，请稍后重试。');
    },
  });
  const workdays = useWatch({ control: form.control, name: 'workdays' });
  const developerEnabled = useWatch({ control: form.control, name: 'developerAccessEnabled' });
  const defaults = useWatch({ control: form.control, name: 'notificationDefaults' });
  const errors = form.formState.errors;
  const draft = useWatch({ control: form.control });
  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        void form.handleSubmit((values) => {
          setMessage(null);
          save.mutate(values);
        })(event);
      }}
    >
      <UnsavedNavigation dirty={form.formState.isDirty || save.isPending} />
      {conflict && (
        <ConflictReview
          draft={settingsContent(draft)}
          load={async () => {
            const next = await queryClient
              .fetchQuery({ ...settingsQuery(tenantId), staleTime: 0 })
              .catch((cause: unknown) => {
                onReviewError(cause);
                throw cause;
              });
            return { version: next.version, content: settingsContent(formFrom(next)) };
          }}
          onReviewed={(next) => {
            setVersion(next);
            setConflict(false);
            setMessage(null);
          }}
        />
      )}
      <ScrollArea
        className={cn('flex-1', conflict && 'mt-4')}
        contentClassName="flex flex-col gap-6"
        scrollbarVisibility="scroll"
      >
        <Card variant="section" className="pt-0">
          <CardHeader>
            <h2 className={detailSectionHeadingClassName}>基本信息</h2>
            <CardDescription>组织名称与时区影响日期、提醒与统计口径。</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <Field data-invalid={Boolean(errors.name)}>
                <FieldLabel htmlFor="tenant-name">组织名称</FieldLabel>
                <Input
                  id="tenant-name"
                  placeholder="例如 产品研发中心"
                  aria-invalid={Boolean(errors.name)}
                  {...form.register('name')}
                />
                <FieldError>{errors.name?.message}</FieldError>
              </Field>
              <Field data-invalid={Boolean(errors.timezone)}>
                <FieldLabel htmlFor="tenant-timezone">时区</FieldLabel>
                <Input
                  id="tenant-timezone"
                  placeholder="例如 Asia/Shanghai"
                  list="tenant-timezone-options"
                  aria-invalid={Boolean(errors.timezone)}
                  {...form.register('timezone')}
                />
                <datalist id="tenant-timezone-options">
                  {['Asia/Shanghai', 'Asia/Tokyo', 'Europe/London', 'America/New_York'].map(
                    (zone) => (
                      <option key={zone} value={zone} />
                    ),
                  )}
                </datalist>
                <FieldError>{errors.timezone?.message}</FieldError>
                <p className="text-xs text-muted-foreground">
                  IANA 时区名，例如 Asia/Shanghai；提醒与逾期按此时区计算。
                </p>
              </Field>
            </FieldGroup>
          </CardContent>
        </Card>
        <Card variant="section">
          <CardHeader>
            <h2 className={detailSectionHeadingClassName}>工时参数</h2>
            <CardDescription>修改只影响之后的录入与统计，不追改历史工时记录。</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field data-invalid={Boolean(errors.timesheetStepHours)}>
                <FieldLabel htmlFor="time-step">录入步长（小时）</FieldLabel>
                <Input
                  id="time-step"
                  placeholder="例如 0.5"
                  aria-invalid={Boolean(errors.timesheetStepHours)}
                  {...form.register('timesheetStepHours')}
                />
                <FieldError>{errors.timesheetStepHours?.message}</FieldError>
              </Field>
              <Field data-invalid={Boolean(errors.timesheetDailyMaxHours)}>
                <FieldLabel htmlFor="time-max">单日上限（小时）</FieldLabel>
                <Input
                  id="time-max"
                  placeholder="例如 12"
                  aria-invalid={Boolean(errors.timesheetDailyMaxHours)}
                  {...form.register('timesheetDailyMaxHours')}
                />
                <FieldError>{errors.timesheetDailyMaxHours?.message}</FieldError>
              </Field>
              <Field data-invalid={Boolean(errors.standardDailyHours)}>
                <FieldLabel htmlFor="time-standard">标准日工时（小时）</FieldLabel>
                <Input
                  id="time-standard"
                  placeholder="例如 8"
                  aria-invalid={Boolean(errors.standardDailyHours)}
                  {...form.register('standardDailyHours')}
                />
                <FieldError>{errors.standardDailyHours?.message}</FieldError>
              </Field>
              <Field data-invalid={Boolean(errors.timesheetEditWindowDays)}>
                <FieldLabel htmlFor="time-window">个人可编辑天数</FieldLabel>
                <Input
                  id="time-window"
                  placeholder="例如 7"
                  type="number"
                  min={1}
                  aria-invalid={Boolean(errors.timesheetEditWindowDays)}
                  {...form.register('timesheetEditWindowDays', { valueAsNumber: true })}
                />
                <FieldError>{errors.timesheetEditWindowDays?.message}</FieldError>
              </Field>
              <Field data-invalid={Boolean(errors.workdays)} className="sm:col-span-2">
                <FieldLabel>工作日</FieldLabel>
                <div className="flex flex-wrap gap-3">
                  {workdayLabels.map((day) => (
                    <label key={day.value} className="flex items-center gap-1.5 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 accent-[var(--primary)]"
                        checked={workdays.includes(day.value)}
                        onChange={(event) => {
                          const next = event.target.checked
                            ? [...workdays, day.value]
                            : workdays.filter((value) => value !== day.value);
                          form.setValue('workdays', next, {
                            shouldDirty: true,
                            shouldValidate: true,
                          });
                        }}
                        aria-label={day.label}
                      />
                      {day.label}
                    </label>
                  ))}
                </div>
                <FieldError>{errors.workdays?.message}</FieldError>
              </Field>
            </div>
          </CardContent>
        </Card>
        <Card variant="section">
          <CardHeader>
            <h2 className={detailSectionHeadingClassName}>SpecFlow 接入</h2>
            <CardDescription>
              由组织管理员管理，独立于模型服务
              模型开关；开启后，成员可创建个人组织令牌，在编码工具中读取有权项目的资料。关闭后阻止后续接入。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Field orientation="horizontal">
              <Checkbox
                id="developer-access-enabled"
                checked={developerEnabled}
                onCheckedChange={(checked) =>
                  form.setValue('developerAccessEnabled', checked === true, { shouldDirty: true })
                }
              />
              <FieldLabel htmlFor="developer-access-enabled">允许 SpecFlow 接入</FieldLabel>
            </Field>
          </CardContent>
        </Card>
        <Card variant="section" className="border-b-0">
          <CardHeader>
            <h2 className={detailSectionHeadingClassName}>通知默认值</h2>
            <CardDescription>
              只用于初始化尚未保存个人偏好的成员；已保存个人偏好的成员不受影响，也不会删除历史通知。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className={notificationOptionsClassName}>
              {notificationDefaultKeys.map((key) => (
                <label key={key} className={notificationOptionClassName}>
                  <span>{notificationLabels[key] ?? key}</span>
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-[var(--primary)]"
                    checked={defaults[key] ?? true}
                    onChange={(event) =>
                      form.setValue(
                        'notificationDefaults',
                        { ...defaults, [key]: event.target.checked },
                        { shouldDirty: true },
                      )
                    }
                    aria-label={`默认开启${notificationLabels[key] ?? key}`}
                  />
                </label>
              ))}
            </div>
          </CardContent>
        </Card>
      </ScrollArea>
      {message && (
        <FeedbackDialog
          title="保存未完成"
          eventKey={message}
          message={message}
          onClose={() => setMessage(null)}
        />
      )}
      <div className={settingsActionsClassName}>
        <Button type="submit" disabled={save.isPending || !form.formState.isDirty}>
          {save.isPending && <Spinner />}
          保存设置
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={save.isPending || !form.formState.isDirty}
          onClick={() => {
            form.reset(formFrom(settings));
            setMessage(null);
          }}
        >
          放弃修改
        </Button>
      </div>
    </form>
  );
}
const settingsTabs = [
  { id: 'basic', label: '基本信息与阈值', icon: SlidersHorizontal },
  { id: 'members', label: '成员', icon: UsersRound },
  { id: 'invitations', label: '邀请', icon: MailPlus },
  { id: 'audit', label: '审计日志', icon: ScrollText },
] as const;
type SettingsTab = (typeof settingsTabs)[number]['id'];

function SettingsLoading({ tab }: { tab: SettingsTab }) {
  return (
    <div
      role="status"
      aria-label="正在加载组织设置"
      className={cn('flex flex-col', tab === 'basic' && 'min-h-0 flex-1')}
    >
      {tab === 'basic' ? (
        <>
          <ScrollArea
            className="flex-1"
            contentClassName="flex flex-col gap-6"
            scrollbarVisibility="scroll"
          >
            {[
              { title: '基本信息', fields: 2 },
              { title: '工时参数', fields: 5 },
              { title: 'SpecFlow 接入', fields: 1 },
              { title: '通知默认值', fields: notificationDefaultKeys.length },
            ].map(({ title, fields }) => (
              <Card
                key={title}
                variant="section"
                className="first:pt-0 last:border-b-0"
                aria-hidden="true"
              >
                <CardHeader>
                  <div className={detailSectionHeadingClassName}>{title}</div>
                  <Skeleton className="h-4 w-96 max-w-full" />
                </CardHeader>
                <CardContent
                  className={cn(
                    title === '工时参数' && 'grid gap-5 sm:grid-cols-2',
                    title === '基本信息' && 'space-y-3',
                  )}
                >
                  {title === '通知默认值' ? (
                    <div className={notificationOptionsClassName}>
                      {Array.from({ length: fields }, (_, index) => (
                        <div key={index} className={notificationOptionClassName}>
                          <Skeleton className="h-4 w-20" />
                          <Skeleton className="size-4" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    Array.from({ length: fields }, (_, index) => (
                      <div key={index} className="space-y-2">
                        <Skeleton className="h-4 w-20" />
                        <Skeleton className="h-7 w-full" />
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            ))}
          </ScrollArea>
          <div aria-hidden="true" className={settingsActionsClassName}>
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-8 w-24" />
          </div>
        </>
      ) : (
        <div aria-hidden="true" className="flex flex-col gap-4">
          <Skeleton className="h-4 w-96 max-w-full" />
          <div className="flex flex-wrap gap-3">
            <Skeleton className="h-7 w-44" />
            <Skeleton className="h-7 w-36" />
          </div>
          <div className="overflow-hidden rounded-xl border">
            <Skeleton className="h-10 rounded-none" />
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="flex h-11 items-center gap-5 border-t px-3">
                <Skeleton className="h-3 w-1/3" />
                <Skeleton className="h-3 w-1/4" />
                <Skeleton className="h-3 w-20" />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
export function TenantSettingsPage() {
  const { tenantId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = settingsTabs.find(({ id }) => id === params.get('tab'))?.id ?? 'basic';
  const [reviewReadError, setReviewReadError] = useState<unknown>(null);
  const query = useQuery(settingsQuery(tenantId));
  const denied = isReadAccessFailure(query.error);
  if (!query.isPending && (!query.data || denied)) {
    return (
      <div className="flex flex-col gap-4">
        <>
          <FeedbackDialog
            title={denied ? '无权访问组织设置' : '组织设置加载失败'}
            eventKey={query.error}
            message={
              <>
                <p>
                  {denied
                    ? '组织设置仅组织 Owner 与 Admin 可查看和修改；如需调整请联系管理员。'
                    : '请稍后重试，或检查网络连接。'}
                </p>
              </>
            }
          />
          <div className="flex flex-wrap gap-2">
            {!denied && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                busy={query.isFetching}
                busyLabel="加载中…"
                onClick={() => void query.refetch()}
              >
                重新加载
              </Button>
            )}
          </div>
        </>
      </div>
    );
  }
  return (
    <div className={cn('flex min-w-0 w-full flex-col gap-6', tab === 'basic' && 'min-h-0 flex-1')}>
      {query.isRefetchError && query.error !== reviewReadError && (
        <FeedbackDialog
          title="组织设置刷新失败"
          message="已保留当前内容及未保存的修改。"
          eventKey={query.errorUpdatedAt}
        />
      )}
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-2">
          <h1 className={detailTitleClassName}>系统设置</h1>
          <p className="text-sm text-muted-foreground">
            仅组织 Owner 与 Admin 可修改；保存成功后工时与通知按新口径计算，历史记录不追改。
          </p>
        </div>
      </header>
      <Tabs
        className={cn('min-w-0 gap-4', tab === 'basic' && 'min-h-0 flex-1')}
        value={tab}
        onValueChange={(value) =>
          setParams((previous) => {
            const next = new URLSearchParams(previous);
            if (value === 'basic') next.delete('tab');
            else next.set('tab', String(value));
            return next;
          })
        }
      >
        <div className="min-w-0 shrink-0 overflow-x-auto">
          <TabsList variant="line" bordered aria-label="系统设置分区">
            {settingsTabs.map(({ id, label, icon: Icon }) => (
              <TabsTrigger key={id} value={id} className="px-2">
                <Icon aria-hidden="true" />
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {!query.data ? (
          <SettingsLoading tab={tab} />
        ) : tab === 'basic' ? (
          <SettingsForm
            key={tenantId}
            tenantId={tenantId}
            settings={query.data}
            onReviewError={setReviewReadError}
          />
        ) : tab === 'members' ? (
          <MembersPanel tenantId={tenantId} />
        ) : tab === 'invitations' ? (
          <InvitationsPanel tenantId={tenantId} />
        ) : (
          <AuditPanel tenantId={tenantId} />
        )}
      </Tabs>
    </div>
  );
}
