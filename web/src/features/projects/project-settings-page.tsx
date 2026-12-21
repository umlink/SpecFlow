import { FeedbackDialog } from '@/components/common/error-dialog';
import { ProjectWebhookCard } from './project-webhook-card';
import { DatePicker } from '@/components/common/date-picker';
import { detailSectionHeadingClassName } from '@/components/common/section-heading';
import { detailTitleClassName, TitleInput } from '@/components/common/title-input';
import { TruncatedText } from '@/components/common/truncated-text';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useParams } from 'react-router';
import { Archive, ArchiveRestore, ArrowRightLeft, UserRound } from 'lucide-react';
import { Alert, AlertTitle } from '@/components/ui/alert';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ApiError } from '@/lib/api/client';
import { clientErrorCodes, serverErrorCodes } from '@/lib/api/error-codes';
import { paths } from '@/lib/paths';
import { Button, buttonVariants } from '@/components/ui/button';
import { archiveProject, restoreProject, updateProject } from './api';
import {
  invalidateProjectScope,
  projectKeys,
  projectManagementQuery,
  projectScope,
} from './queries';
import { projectSettingsFormSchema } from './schemas';
import type { Project, ProjectSettingsFormValues } from './schemas';
import { ProjectError } from './project-feedback';
import {
  ProjectMembersCard,
  ProjectMembersSkeleton,
  TransferLeaderDialog,
} from './project-settings-members';

const dateFieldsClassName =
  'grid w-full max-w-[21rem] grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-4';

function SettingsLoading() {
  return (
    <div className="flex min-w-0 flex-col gap-4" aria-busy="true">
      <span role="status" className="sr-only">
        正在加载项目设置
      </span>
      <Card variant="section" className="pt-0" aria-hidden="true">
        <CardHeader>
          <div className={detailSectionHeadingClassName}>
            <Skeleton className="h-5 w-20" />
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center gap-3">
            <Skeleton className="h-8 w-52 max-w-full" />
            <Skeleton className="h-4 w-14" />
          </div>
          <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
            <div className={dateFieldsClassName}>
              {[0, 1].map((index) => (
                <div key={index} className="flex flex-col gap-2">
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ))}
            </div>
            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-20" />
              <div className="flex h-8 items-center gap-2">
                <Skeleton className="size-6 rounded-full" />
                <Skeleton className="h-4 w-20" />
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-16" />
            <Skeleton className="h-24 w-full" />
          </div>
          <Skeleton className="h-8 w-20" />
        </CardContent>
      </Card>
      <ProjectMembersSkeleton />
    </div>
  );
}
function conflictMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.code === serverErrorCodes.VERSION_CONFLICT)
    return '项目信息已被他人更新，请刷新后重试。';
  return error instanceof ApiError ? error.message : fallback;
}
function BasicInfoCard({ tenantId, project }: { tenantId: string; project: Project }) {
  const archived = project.status === 'archived';
  const version = useRef(project.version);
  const transferTrigger = useRef<HTMLButtonElement>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [dateRangeError, setDateRangeError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const queryClient = useQueryClient();
  const form = useForm<ProjectSettingsFormValues>({
    resolver: zodResolver(projectSettingsFormSchema),
    defaultValues: {
      name: project.name,
      description: project.description ?? '',
      startDate: project.startDate ?? '',
      endDate: project.endDate ?? '',
    },
  });
  const { errors, isSubmitting, isDirty } = form.formState;
  useEffect(() => {
    // A just-saved response can be newer than the props during background refresh.
    if (isDirty || project.version <= version.current) return;
    version.current = project.version;
    form.reset({
      name: project.name,
      description: project.description ?? '',
      startDate: project.startDate ?? '',
      endDate: project.endDate ?? '',
    });
  }, [project, isDirty, form]);
  const mutation = useMutation({
    mutationFn: (values: ProjectSettingsFormValues) =>
      updateProject(tenantId, project.id, values, version.current),
  });
  async function submit(values: ProjectSettingsFormValues): Promise<void> {
    if (mutation.isPending) return;
    form.clearErrors('root');
    try {
      const updated = await mutation.mutateAsync(values);
      version.current = updated.version;
      queryClient.setQueryData<Project>(projectKeys.management(tenantId, project.id), (current) =>
        current && current.version > updated.version ? current : { ...current, ...updated },
      );
      form.reset({
        name: updated.name,
        description: updated.description ?? '',
        startDate: updated.startDate ?? '',
        endDate: updated.endDate ?? '',
      });
      await invalidateProjectScope(queryClient, tenantId, project.id);
    } catch (error) {
      setStale(error instanceof ApiError && error.code === serverErrorCodes.VERSION_CONFLICT);
      form.setError('root', { message: conflictMessage(error, '保存项目信息未完成，请重试。') });
    }
  }
  async function reload(): Promise<void> {
    setStale(false);
    const latest = await queryClient.fetchQuery(projectManagementQuery(tenantId, project.id));
    version.current = latest.version;
    form.reset({
      name: latest.name,
      description: latest.description ?? '',
      startDate: latest.startDate ?? '',
      endDate: latest.endDate ?? '',
    });
    await invalidateProjectScope(queryClient, tenantId, project.id);
  }
  return (
    <Card variant="section" className="pt-0" role="region" aria-labelledby="project-settings-basic">
      <CardHeader>
        <h2 id="project-settings-basic" className={detailSectionHeadingClassName}>
          基本信息
        </h2>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-col gap-5"
          noValidate
          onSubmit={(event) => {
            void form.handleSubmit(submit, ({ endDate }) => {
              if (endDate?.type === 'custom') setDateRangeError(endDate.message ?? null);
            })(event);
          }}
        >
          <FieldGroup>
            <Field data-invalid={Boolean(errors.name)}>
              <FieldLabel htmlFor="settings-name" className="sr-only">
                项目名称
              </FieldLabel>
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <TitleInput
                  id="settings-name"
                  className={detailTitleClassName}
                  placeholder="例如 研发协作平台"
                  autoComplete="off"
                  disabled={archived || mutation.isPending}
                  aria-invalid={Boolean(errors.name)}
                  {...form.register('name')}
                />
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {project.key}
                </span>
              </div>
              <FieldError errors={[errors.name]} />
            </Field>
            <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
              <div className={dateFieldsClassName}>
                <Field data-invalid={Boolean(errors.startDate)}>
                  <FieldLabel htmlFor="settings-start">开始日期</FieldLabel>
                  <DatePicker
                    id="settings-start"
                    ariaLabel="开始日期"
                    className="w-full"
                    disabled={archived || mutation.isPending}
                    value={useWatch({ control: form.control, name: 'startDate' }) || null}
                    onChange={(value) =>
                      form.setValue('startDate', value ?? '', {
                        shouldDirty: true,
                        shouldValidate: true,
                      })
                    }
                  />
                  <FieldError errors={[errors.startDate]} />
                </Field>
                <Field data-invalid={Boolean(errors.endDate)}>
                  <FieldLabel htmlFor="settings-end">结束日期</FieldLabel>
                  <DatePicker
                    id="settings-end"
                    ariaLabel="结束日期"
                    className="w-full"
                    disabled={archived || mutation.isPending}
                    value={useWatch({ control: form.control, name: 'endDate' }) || null}
                    onChange={(value) =>
                      form.setValue('endDate', value ?? '', {
                        shouldDirty: true,
                        shouldValidate: true,
                      })
                    }
                  />
                  <FieldError
                    errors={[errors.endDate?.type === 'custom' ? undefined : errors.endDate]}
                  />
                </Field>
              </div>
              <div className="flex min-w-0 max-w-full flex-col gap-2">
                <h3 className="text-sm font-medium">项目负责人</h3>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex min-w-0 max-w-full items-center gap-2">
                    <Avatar size="sm" className="shrink-0">
                      <AvatarImage
                        src={project.leader.avatarUrl ?? undefined}
                        alt=""
                        referrerPolicy="no-referrer"
                      />
                      <AvatarFallback>
                        <UserRound className="size-3" aria-hidden="true" />
                      </AvatarFallback>
                    </Avatar>
                    <TruncatedText text={project.leader.displayName} />
                  </span>
                  {project.canGovern === true && (
                    <Button
                      ref={transferTrigger}
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={mutation.isPending}
                      onClick={() => setTransferOpen(true)}
                    >
                      <ArrowRightLeft data-icon="inline-start" />
                      项目转交
                    </Button>
                  )}
                </div>
              </div>
            </div>
            <Field data-invalid={Boolean(errors.description)}>
              <FieldLabel htmlFor="settings-description">项目描述</FieldLabel>
              <Textarea
                id="settings-description"
                placeholder="简要说明项目目标与范围"
                rows={4}
                disabled={archived || mutation.isPending}
                aria-invalid={Boolean(errors.description)}
                {...form.register('description')}
              />
              <FieldError errors={[errors.description]} />
            </Field>
          </FieldGroup>
          {archived && (
            <Alert>
              <AlertTitle>归档项目的基本信息只读</AlertTitle>
            </Alert>
          )}
          <FeedbackDialog
            title="日期范围无效"
            message={dateRangeError}
            onClose={() => setDateRangeError(null)}
          />
          {errors.root?.message && (
            <>
              <FeedbackDialog
                title="保存未完成"
                eventKey={errors.root}
                message={<>{errors.root.message}</>}
              />
              <div className="flex flex-wrap gap-2">
                {stale && (
                  <Button type="button" variant="secondary" size="sm" onClick={() => void reload()}>
                    加载最新内容
                  </Button>
                )}
              </div>
            </>
          )}
          <div>
            <Button type="submit" disabled={archived || mutation.isPending || isSubmitting}>
              {mutation.isPending && <Spinner data-icon="inline-start" />}
              保存修改
            </Button>
            {isDirty && !archived && (
              <p className="mt-2 text-xs text-muted-foreground">有未保存的修改。</p>
            )}
          </div>
        </form>
      </CardContent>
      {project.canGovern === true && (
        <TransferLeaderDialog
          tenantId={tenantId}
          projectId={project.id}
          open={transferOpen}
          version={project.version}
          leader={project.leader}
          triggerRef={transferTrigger}
          onOpenChange={setTransferOpen}
          onTransferred={(updated, previousVersion) => {
            // The transfer changed only ownership. Other project changes still require conflict review.
            if (version.current === previousVersion) version.current = updated.version;
          }}
        />
      )}
    </Card>
  );
}
function LifecycleCard({ tenantId, project }: { tenantId: string; project: Project }) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [pending, setPending] = useState(false);
  const idempotency = useRef<string | null>(null);
  const queryClient = useQueryClient();
  const archived = project.status === 'archived';
  async function submit(): Promise<void> {
    if (pending) return;
    setError(null);
    setStale(false);
    setPending(true);
    const key = (idempotency.current ??= crypto.randomUUID());
    try {
      const operation = archived ? restoreProject : archiveProject;
      await operation(tenantId, project.id, project.version, key);
      idempotency.current = null;
      setConfirmOpen(false);
      await invalidateProjectScope(queryClient, tenantId, project.id);
    } catch (cause) {
      if (!(cause instanceof ApiError) || cause.code !== clientErrorCodes.NETWORK_ERROR)
        idempotency.current = null;
      setStale(cause instanceof ApiError && cause.code === serverErrorCodes.VERSION_CONFLICT);
      setError(conflictMessage(cause, '操作未完成，请重试。'));
    } finally {
      setPending(false);
    }
  }
  return (
    <Card variant="section" role="region" aria-labelledby="project-settings-lifecycle">
      <CardHeader>
        <h2 id="project-settings-lifecycle" className={detailSectionHeadingClassName}>
          {archived ? '恢复项目' : '归档项目'}
        </h2>
        <CardDescription>
          {archived
            ? '恢复后可继续编辑项目内容。'
            : '归档后项目业务内容只读，仍可管理成员与负责人；可随时恢复。'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button
          type="button"
          variant={archived ? 'default' : 'destructive'}
          className="w-fit"
          onClick={() => {
            setError(null);
            setConfirmOpen(true);
          }}
        >
          {archived ? (
            <ArchiveRestore data-icon="inline-start" />
          ) : (
            <Archive data-icon="inline-start" />
          )}
          {archived ? '恢复项目' : '归档项目'}
        </Button>
      </CardContent>
      <Dialog
        open={confirmOpen}
        onOpenChange={(next) => {
          if (!next && pending) return;
          setConfirmOpen(next);
          if (!next) idempotency.current = null;
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{archived ? '恢复项目' : '归档项目'}</DialogTitle>
            <DialogDescription>
              {archived
                ? `确定恢复「${project.name}」？恢复后成员可继续编辑业务内容。`
                : `确定归档「${project.name}」？归档后业务内容变为只读，已有数据保留。`}
            </DialogDescription>
          </DialogHeader>
          {error && (
            <>
              <FeedbackDialog title="操作未完成" eventKey={error} message={<>{error}</>} />
              <div className="flex flex-wrap gap-2">
                {stale && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="mt-2"
                    onClick={() =>
                      void queryClient.refetchQueries({
                        queryKey: projectScope(tenantId, project.id),
                      })
                    }
                  >
                    刷新设置
                  </Button>
                )}
              </div>
            </>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => setConfirmOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              variant={archived ? 'default' : 'destructive'}
              disabled={pending}
              onClick={() => void submit()}
            >
              {pending && <Spinner data-icon="inline-start" />}
              {archived ? '确认恢复' : '确认归档'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export function ProjectSettingsPage() {
  const { tenantId = '', projectId = '' } = useParams();
  const query = useQuery(projectManagementQuery(tenantId, projectId));
  if (query.isPending) return <SettingsLoading />;
  const lostAccess =
    query.error instanceof ApiError && [401, 403, 404].includes(query.error.status ?? 0);
  if (query.isError && (!query.data || lostAccess)) {
    const denied = query.error instanceof ApiError && query.error.status === 403;
    if (denied)
      return (
        <>
          <FeedbackDialog
            title="没有管理权限"
            message="项目设置仅项目负责人、项目管理员与组织管理员可访问；普通成员可使用概览与业务页签。"
            eventKey={query.error}
          />
          <Link
            to={paths.project(tenantId, projectId)}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            返回项目概览
          </Link>
        </>
      );
    return (
      <ProjectError
        error={query.error}
        title="无法打开项目设置"
        onRetry={() => void query.refetch()}
      />
    );
  }
  const project = query.data;
  if (!project) return <SettingsLoading />;
  return (
    <div key={`${tenantId}:${projectId}`} className="flex min-w-0 flex-col gap-4">
      {query.isError && (
        <>
          <FeedbackDialog
            title="项目信息刷新失败"
            eventKey={query.error}
            message={
              <>
                <p>上次确认的内容与当前输入已保留，请重试刷新。</p>
              </>
            }
          />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              重试刷新
            </Button>
          </div>
        </>
      )}
      <BasicInfoCard tenantId={tenantId} project={project} />
      {project.canManageWebhook === true && (
        <ProjectWebhookCard
          tenantId={tenantId}
          projectId={project.id}
          archived={project.status === 'archived'}
        />
      )}
      {project.canGovern === true && <LifecycleCard tenantId={tenantId} project={project} />}
      <ProjectMembersCard
        tenantId={tenantId}
        projectId={project.id}
        leader={project.leader}
        version={project.version}
        canGovern={project.canGovern === true}
      />
    </div>
  );
}
