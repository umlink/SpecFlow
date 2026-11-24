import { FeedbackDialog } from '@/components/common/error-dialog';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { ConflictReview } from '@/components/business/conflict-review';
import { Checkbox } from '@/components/ui/checkbox';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useParams, useSearchParams } from 'react-router';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, isReadAccessFailure } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { updateTenantSettings } from './api';
import { MembersPanel } from './settings-members-panel';
import { InvitationsPanel } from './settings-invitations-panel';
import { AuditPanel } from '@/features/audit/audit-panel';
import { settingsQuery } from './queries';
import { notificationDefaultKeys, tenantSettingsFormSchema, workdayLabels } from './schemas';
import type { TenantSettings, TenantSettingsForm } from './schemas';

const notificationLabels: Record<string, string> = {
  task_assigned: '任务指派',
  status_changed: '状态变更',
  comment: '新评论',
  mention: '提及',
  due_reminder: '到期提醒',
};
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
      className="flex flex-col gap-6"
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
      <Card variant="section">
        <CardHeader>
          <CardTitle>基本信息</CardTitle>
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
          <CardTitle>工时参数</CardTitle>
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
          <CardTitle>SpecFlow 接入</CardTitle>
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
      <Card variant="section">
        <CardHeader>
          <CardTitle>通知默认值</CardTitle>
          <CardDescription>
            只用于初始化尚未保存个人偏好的成员；已保存个人偏好的成员不受影响，也不会删除历史通知。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col divide-y rounded-xl ring-1 ring-border">
            {notificationDefaultKeys.map((key) => (
              <label
                key={key}
                className="flex items-center justify-between gap-4 px-4 py-3 text-sm"
              >
                <span>{notificationLabels[key] ?? key}</span>
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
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
      {message && (
        <FeedbackDialog
          title="保存未完成"
          eventKey={message}
          message={message}
          onClose={() => setMessage(null)}
        />
      )}
      <div className="flex items-center gap-2">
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
const tabIds = ['basic', 'members', 'invitations', 'audit'] as const;
type SettingsTab = (typeof tabIds)[number];
export function TenantSettingsPage() {
  const { tenantId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab') ?? 'basic';
  const tab: SettingsTab = (tabIds as readonly string[]).includes(rawTab)
    ? (rawTab as SettingsTab)
    : 'basic';
  const [reviewReadError, setReviewReadError] = useState<unknown>(null);
  const query = useQuery(settingsQuery(tenantId));
  if (query.isPending)
    return (
      <div role="status" aria-label="正在加载组织设置" className="flex flex-col gap-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-48 w-full rounded-xl" />
        ))}
        <span className="sr-only">正在加载组织设置</span>
      </div>
    );
  const denied = isReadAccessFailure(query.error);
  if (!query.data || denied) {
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
    <div className="flex min-w-0 w-full flex-col gap-6">
      {query.isRefetchError && query.error !== reviewReadError && (
        <FeedbackDialog
          title="组织设置刷新失败"
          message="已保留当前内容及未保存的修改。"
          eventKey={query.errorUpdatedAt}
        />
      )}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-2">
          <h1 className="text-[18px] leading-8 font-semibold tracking-tight">系统设置</h1>
          <p className="text-sm text-muted-foreground">
            仅组织 Owner 与 Admin 可修改；保存成功后工时与通知按新口径计算，历史记录不追改。
          </p>
        </div>
      </header>
      <Tabs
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
        <TabsList variant="line" className="h-auto">
          <TabsTrigger value="basic">基本信息与阈值</TabsTrigger>
          <TabsTrigger value="members">成员</TabsTrigger>
          <TabsTrigger value="invitations">邀请</TabsTrigger>
          <TabsTrigger value="audit">审计日志</TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === 'basic' ? (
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
    </div>
  );
}
