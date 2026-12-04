import { requirementKeys } from './queries';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { ConflictReview } from '@/components/business/conflict-review';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { invalidateTaskPlans } from '@/features/tasks';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import {
  Upload,
  RefreshCw,
  Maximize2,
  Download,
  Trash2,
  Replace,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { EditIcon } from '@/components/common/edit-icon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FeedbackDialog } from '@/components/common/error-dialog';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { FileIcon } from '@/components/business/file-icon';
import { useSession } from '@/lib/auth/session';
import { ApiError, isAbortError, isWriteOutcomeUnknown } from '@/lib/api/client';
import {
  createResource,
  uploadResource,
  patchResource,
  replaceResource,
  deleteResource,
  downloadResource,
  createPreviewTicket,
} from './resource-api';
import { resourceKeys, resourceTreeQuery, resourceMarkdownQuery } from './resource-queries';
import type { ResourceScope, ResourceCategory, ResourceNode } from './resource-schemas';

function PrdReader({ scope, node }: { scope: ResourceScope; node: ResourceNode }) {
  const query = useQuery(resourceMarkdownQuery(scope, node.id, node.contentRevision));
  const [params] = useSearchParams();
  const anchor = params.get('heading');
  useEffect(() => {
    if (query.data && anchor)
      document.getElementById(`${node.id}-${anchor}`)?.scrollIntoView({ block: 'start' });
  }, [query.data, node.id, anchor]);
  if (query.isPending)
    return (
      <p role="status" className="p-6 text-sm text-muted-foreground">
        正在读取 PRD…
      </p>
    );
  if (query.isError)
    return (
      <>
        <FeedbackDialog title="读取 PRD 失败" message="读取失败，请重试。" eventKey={query.error} />
        <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
          重试
        </Button>
      </>
    );
  return (
    <div className="flex flex-col gap-5 py-5">
      {query.data.headings.length > 0 && (
        <details className="border-b pb-3">
          <summary className="cursor-pointer text-xs text-muted-foreground">
            文档大纲 · {query.data.headings.length} 个章节
          </summary>
          <nav aria-label="文档大纲" className="mt-2 flex flex-col gap-1">
            {query.data.headings.map((h) => (
              <a
                key={h.id}
                className="py-1 text-sm text-muted-foreground hover:text-foreground"
                style={{ paddingLeft: (h.level - 1) * 12 }}
                href={`#${node.id}-${h.id}`}
                onClick={(event) => {
                  event.preventDefault();
                  document.getElementById(`${node.id}-${h.id}`)?.scrollIntoView({ block: 'start' });
                }}
              >
                {h.title}
              </a>
            ))}
          </nav>
        </details>
      )}
      <MarkdownPreview source={query.data.markdown} headingPrefix={node.id} />
      <p className="text-xs text-muted-foreground">
        相对路径图片不会随 MD 自动上传；系统内图片按原权限读取，外链图片不自动加载。
      </p>
    </div>
  );
}
function PrototypeReader({
  scope,
  node,
  available,
}: {
  scope: ResourceScope;
  node: ResourceNode;
  available: boolean;
}) {
  const container = useRef<HTMLDivElement>(null),
    form = useRef<HTMLFormElement>(null),
    frame = useRef<HTMLIFrameElement>(null);
  const session = useSession();
  const submitted = useRef<string | null>(null);
  const bundle = node.prototypeBundle;
  const [entryChoice, setEntryChoice] = useState<{
    id: string;
    revision: number;
    path: string;
  } | null>(null);
  const entryPath =
    entryChoice?.id === node.id && entryChoice.revision === node.contentRevision
      ? entryChoice.path
      : (bundle?.defaultEntry ?? undefined);
  const entryReady = !bundle || Boolean(entryPath);
  const previewQuery = useQuery({
    queryKey: [
      ...resourceKeys(scope),
      'preview',
      node.id,
      node.contentRevision,
      entryPath,
      session.scopeVersion,
    ],
    queryFn: () => createPreviewTicket(scope, node.id, node.contentRevision, entryPath),
    enabled: available && entryReady && session.status === 'authenticated',
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const ticket = previewQuery.data,
    busy = previewQuery.isFetching;
  const error = previewQuery.isError ? '预览加载失败，请刷新重试。' : '';
  useEffect(() => {
    if (ticket && submitted.current !== ticket.ticket) {
      submitted.current = ticket.ticket;
      form.current?.submit();
    }
  }, [ticket]);
  useEffect(() => {
    const currentFrame = frame.current;
    return () => {
      currentFrame?.setAttribute('src', 'about:blank');
    };
  }, []);
  // A revoked/changed global session destroys the live frame even when cached metadata remains.
  if (session.status !== 'authenticated')
    return <p className="p-6 text-sm text-muted-foreground">登录后可预览交互稿。</p>;
  return (
    <div ref={container} className="flex min-h-[560px] flex-col bg-background">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b py-3">
        <span className="text-xs text-muted-foreground">
          {bundle ? '静态包隔离预览' : 'HTML 隔离预览'}
        </span>
        <div className="flex flex-wrap gap-2">
          {bundle && (
            <Select
              value={entryPath ?? null}
              onValueChange={(path) => {
                if (typeof path === 'string')
                  setEntryChoice({ id: node.id, revision: node.contentRevision, path });
              }}
            >
              <SelectTrigger aria-label="预览入口" size="sm">
                <SelectValue placeholder="选择 HTML 入口" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {bundle.entries.map((path) => (
                    <SelectItem key={path} value={path}>
                      {path}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          )}
          <Button
            variant="secondary"
            size="sm"
            disabled={!available || !entryReady || busy}
            onClick={() => void previewQuery.refetch()}
          >
            <RefreshCw data-icon="inline-start" />
            {ticket ? '刷新预览' : '打开预览'}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="全屏查看交互稿"
            onClick={() => void container.current?.requestFullscreen()}
          >
            <Maximize2 />
          </Button>
        </div>
      </div>
      {!available && (
        <p className="p-6 text-sm text-muted-foreground">尚未配置独立预览来源，可下载文件查看。</p>
      )}
      <FeedbackDialog message={error} eventKey={previewQuery.error} />
      {ticket && (
        <>
          <form
            ref={form}
            action={`${ticket.renderOrigin}/api/requirement-preview/render`}
            method="post"
            target={`prototype-${node.id}`}
            hidden
          >
            <input name="ticket" value={ticket.ticket} readOnly />
            {entryPath && <input name="entryPath" value={entryPath} readOnly />}
          </form>
          <iframe
            ref={frame}
            name={`prototype-${node.id}`}
            title={`交互稿：${node.name}`}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            className="min-h-[560px] w-full flex-1 border-0 bg-white"
          />
        </>
      )}
      {available && !entryReady && (
        <p className="p-6 text-sm text-muted-foreground">请选择 ZIP 包内的 HTML 入口后预览。</p>
      )}
      {available && entryReady && !ticket && !busy && (
        <p className="p-6 text-sm text-muted-foreground">
          点击“打开预览”体验页面交互。脚本在隔离区域执行，不接入系统身份或真实接口。
        </p>
      )}
    </div>
  );
}

type ResourceSnapshot = { node: ResourceNode; treeVersion: number };

export function RequirementResourcesPanel({
  scope,
  category,
  archived,
}: {
  scope: ResourceScope;
  category: ResourceCategory;
  archived: boolean;
}) {
  const query = useQuery(resourceTreeQuery(scope, category)),
    client = useQueryClient(),
    session = useSession(),
    input = useRef<HTMLInputElement>(null);
  const [params, setParams] = useSearchParams();
  const [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [edit, setEdit] = useState<ResourceSnapshot | null>(null),
    [name, setName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<ResourceSnapshot | null>(null),
    [replace, setReplace] = useState<ResourceNode | null>(null);
  const [dialogError, setDialogError] = useState('');
  const [unknownResult, setUnknownResult] = useState(false);

  const [conflict, setConflict] = useState(false);
  const [missingTarget, setUnavailable] = useState(false);
  const queryUnavailable = query.error instanceof ApiError && query.error.status === 404;
  const unavailable = missingTarget || queryUnavailable;
  const [restricted, setRestricted] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const candidate = useRef<ResourceSnapshot | null>(null);
  function resetRecovery() {
    setDialogError('');
    setConflict(false);
    setUnavailable(false);
    candidate.current = null;
  }
  function terminal(cause: unknown) {
    if (!(cause instanceof ApiError)) return;
    if (cause.status === 403) {
      setRestricted(true);
      setEdit(null);
      setConfirmDelete(null);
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
    const current = edit ?? confirmDelete;
    if (!current || archived || readOnly || restricted || unavailable)
      throw new Error('不可继续核对');
    try {
      const result = await query.refetch({ throwOnError: true });
      const latest = result.data?.items.find((item) => item.id === current.node.id);
      if (!latest || !result.data)
        throw new ApiError(404, serverErrorCodes.NOT_FOUND, '资料已删除，不能继续写入。');
      const author = latest.nodeType === 'file' ? latest.uploaderId : latest.createdBy;
      if (
        session.status !== 'authenticated' ||
        !session.user?.id ||
        (!result.data.canManage && author !== session.user.id)
      )
        throw new ApiError(403, serverErrorCodes.FORBIDDEN, '已失去资料维护权限。');
      candidate.current = { node: latest, treeVersion: result.data.treeVersion };
      return { version: latest.version, content: latest.name };
    } catch (cause) {
      setReviewReadError(cause);
      terminal(cause);
      if (cause instanceof ApiError && cause.status === 404) setDialogError(cause.message);
      throw cause;
    }
  }
  function reviewed(version: number) {
    const next = candidate.current;
    if (
      !next ||
      next.node.version !== version ||
      next.node.id !== (edit ?? confirmDelete)?.node.id ||
      archived ||
      readOnly ||
      restricted ||
      unavailable
    )
      return;
    if (edit) setEdit(next);
    else if (confirmDelete) setConfirmDelete(next);
    setConflict(false);
    setDialogError('');
    candidate.current = null;
  }
  // Keep a flat list, but keep legacy siblings adjacent: the server only reorders
  // within the original parent. Stable sorting preserves server order per parent.
  const files = (query.data?.items ?? [])
      .filter((n) => n.nodeType === 'file')
      .sort((a, b) => (a.parentId ?? '').localeCompare(b.parentId ?? '')),
    selected = files.find((n) => n.id === params.get('resourceId')) ?? files[0];
  const choose = (node: Pick<ResourceNode, 'id'>) =>
    setParams(
      (old) => {
        const next = new URLSearchParams(old);
        next.set('resourceId', node.id);
        next.delete('heading');
        return next;
      },
      { replace: true },
    );
  const [treePending, setTreePending] = useState(false);
  const [mountUnknownScope, setMountUnknownScope] = useState<string | null>(null);
  const scopeKey = [scope.tenantId, scope.projectId, scope.requirementId, category].join('/');
  const pendingMount = useRef<{
    scopeKey: string;
    remaining: number;
    send: () => Promise<Awaited<ReturnType<typeof createResource>>>;
  } | null>(null);
  const mountBlocked = mountUnknownScope === scopeKey;
  const previousPrdVersion = useRef<number | undefined>(undefined);
  async function refreshTree(confirmed = true) {
    setTreePending(true);
    try {
      await client.cancelQueries({ queryKey: [...resourceKeys(scope), 'tree'] });
      await client.invalidateQueries({
        queryKey: [...resourceKeys(scope), 'tree'],
        refetchType: 'none',
      });
      const latest = await client.fetchQuery(resourceTreeQuery(scope, category));
      setTreePending(false);
      void client.invalidateQueries({
        queryKey: requirementKeys.detail(scope.tenantId, scope.projectId, scope.requirementId),
        exact: true,
      });
      void client.invalidateQueries({
        queryKey: [
          'tenant',
          scope.tenantId,
          'project',
          scope.projectId,
          'testing',
          'content-changes',
          scope.requirementId,
        ],
      });
      if (
        previousPrdVersion.current === undefined ||
        latest.prdVersion !== previousPrdVersion.current
      )
        void invalidateTaskPlans(client, scope.tenantId, scope.projectId, scope.requirementId);
    } catch (cause) {
      if (isAbortError(cause)) return;
      terminal(cause);
      setReviewReadError(cause);
      setError(
        confirmed
          ? '已保存，资料列表刷新失败，请重新加载。'
          : '保存结果尚未确认，资料回查失败，请重新加载核对。',
      );
    }
  }
  const mutation = useMutation({
    mutationFn: async (action: () => Promise<unknown>) => action(),
    onSuccess: () => {
      void refreshTree();
    },
    onError: (cause) => {
      if (isAbortError(cause)) return;
      terminal(cause);
      const uncertain = isWriteOutcomeUnknown(cause);
      setUnknownResult(uncertain);
      if (uncertain) void refreshTree(false);
      const errorMessage = cause instanceof Error ? cause.message : '操作失败，请重试。';
      const message = uncertain
        ? '保存结果尚未确认，请先核对最新资料，避免重复提交。'
        : errorMessage;
      if (edit || confirmDelete) {
        setDialogError(message);
        if (
          cause instanceof ApiError &&
          cause.status === 409 &&
          cause.code === serverErrorCodes.RESOURCE_VERSION_CONFLICT
        ) {
          candidate.current = null;
          setConflict(true);
        }
      } else setError(message);
    },
  });
  function run(action: () => Promise<unknown>) {
    if (treePending || mountBlocked || mutation.isPending) return;
    previousPrdVersion.current = query.data?.prdVersion;
    setUnknownResult(false);
    setError('');
    setDialogError('');
    setNotice('');
    mutation.mutate(action);
  }
  async function uploaded(files: File[]) {
    let treeVersion = query.data?.treeVersion ?? 0;
    let succeeded = 0;
    const failures: string[] = [];
    for (const [index, file] of files.entries()) {
      try {
        const uploaded = await uploadResource(scope, category, file);
        const key = crypto.randomUUID();
        const expectedTreeVersion = treeVersion;
        const send = replace
          ? () =>
              replaceResource(
                scope,
                replace.id,
                {
                  version: replace.version,
                  treeVersion: expectedTreeVersion,
                  attachmentId: uploaded.id,
                },
                key,
              )
          : () =>
              createResource(
                scope,
                {
                  category,
                  nodeType: 'file',
                  name: file.name,
                  parentId: null,
                  attachmentId: uploaded.id,
                  treeVersion: expectedTreeVersion,
                },
                key,
              );
        pendingMount.current = { scopeKey, remaining: files.length - index - 1, send };
        const result = await send();
        pendingMount.current = null;
        treeVersion = result.treeVersion;
        succeeded++;
        choose(result.node);
      } catch (cause) {
        if (isAbortError(cause)) throw cause;
        terminal(cause);
        const uncertainMount =
          pendingMount.current?.scopeKey === scopeKey && isWriteOutcomeUnknown(cause);
        if (uncertainMount) setMountUnknownScope(scopeKey);
        else pendingMount.current = null;
        const failureMessage = cause instanceof Error ? cause.message : '上传失败';
        const detail = isWriteOutcomeUnknown(cause)
          ? '结果尚未确认，请核对后再继续'
          : failureMessage;
        failures.push(`${file.name}：${detail}`);
        if (
          uncertainMount ||
          isWriteOutcomeUnknown(cause) ||
          (cause instanceof ApiError && [401, 403, 409].includes(cause.status ?? 0))
        )
          break;
      }
    }
    setReplace(null);
    if (failures.length) {
      const unprocessed = files.length - succeeded - failures.length;
      setNotice(
        `已确认完成 ${succeeded} 份；待核对或失败：${failures.join('、')}${unprocessed ? '；另有 ' + unprocessed + ' 份尚未处理' : ''}`,
      );
      return;
    }
    setNotice('');
  }
  if (restricted || (query.error instanceof ApiError && query.error.status === 403))
    return <FeedbackDialog message="无权访问资料。" eventKey={query.error ?? mutation.error} />;
  if (query.isPending)
    return (
      <p role="status" className="p-6 text-sm text-muted-foreground">
        正在加载资料…
      </p>
    );
  if (!query.data)
    return (
      <>
        <FeedbackDialog
          title="资料加载失败"
          message="资料加载失败，请重试。"
          eventKey={query.error}
        />
        <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
          重试
        </Button>
      </>
    );
  const canManage = (node: ResourceNode) => {
    const current = query.data.items.find((item) => item.id === node.id);
    if (
      !current ||
      treePending ||
      mountBlocked ||
      query.isError ||
      queryUnavailable ||
      archived ||
      readOnly ||
      restricted ||
      session.status !== 'authenticated' ||
      !session.user?.id
    )
      return false;
    const author = current.nodeType === 'file' ? current.uploaderId : current.createdBy;
    return query.data.canManage || author === session.user.id;
  };
  return (
    <section
      aria-label={category === 'prd' ? 'PRD 文档' : '需求交互稿'}
      className="min-w-0 space-y-3"
    >
      <FeedbackDialog
        type={unknownResult ? 'warning' : 'error'}
        message={error || dialogError}
        eventKey={mutation.error ?? (error || dialogError)}
        onClose={() => {
          setError('');
          setDialogError('');
        }}
      />
      <FeedbackDialog message={notice} type="warning" onClose={() => setNotice('')} />
      {query.isError && query.error !== reviewReadError && (
        <>
          <FeedbackDialog title="资料加载失败" message="请重新加载资料。" eventKey={query.error} />
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            重试
          </Button>
        </>
      )}
      {mountBlocked && (
        <Button
          variant="secondary"
          size="sm"
          disabled={mutation.isPending}
          onClick={() => {
            const pending = pendingMount.current;
            if (!pending || pending.scopeKey !== scopeKey) return;
            mutation.mutate(async () => {
              try {
                const saved = await pending.send();
                pendingMount.current = null;
                setMountUnknownScope(null);
                setNotice(
                  pending.remaining
                    ? '原挂载已确认，尚有 ' + pending.remaining + ' 份文件未处理，请重新选择上传。'
                    : '',
                );
                choose(saved.node);
                return saved;
              } catch (cause) {
                if (!isWriteOutcomeUnknown(cause)) {
                  pendingMount.current = null;
                  setMountUnknownScope(null);
                }
                throw cause;
              }
            });
          }}
        >
          核对原挂载结果
        </Button>
      )}
      {treePending && !query.isFetching && (
        <Button variant="secondary" size="sm" onClick={() => void refreshTree()}>
          重新加载资料
        </Button>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {category === 'prd'
            ? '完整需求文档，选择文件阅读与定位章节'
            : 'HTML 或 ZIP 静态包；ZIP 保留相对路径依赖'}{' '}
          · {files.length} 份
        </p>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={
              archived ||
              readOnly ||
              queryUnavailable ||
              query.isError ||
              treePending ||
              mountBlocked ||
              mutation.isPending
            }
            onClick={() => {
              setReplace(null);
              input.current?.click();
            }}
          >
            <Upload data-icon="inline-start" />
            上传{category === 'prd' ? ' PRD' : '交互稿'}
          </Button>
          <input
            ref={input}
            type="file"
            accept={category === 'prd' ? '.md' : '.html,.zip'}
            multiple={!replace}
            hidden
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = '';
              if (files.length) run(() => uploaded(files));
            }}
          />
        </div>
      </div>
      <div className="grid min-h-[600px] min-w-0 gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside
          aria-label="资料列表"
          className="min-w-0 border-b pb-4 lg:border-r lg:border-b-0 lg:pr-5"
        >
          <ul className="space-y-1">
            {files.map((node) => (
              <li key={node.id}>
                <button
                  type="button"
                  aria-current={selected?.id === node.id ? 'page' : undefined}
                  className={`flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-muted ${selected?.id === node.id ? 'bg-muted font-medium' : ''}`}
                  onClick={() => choose(node)}
                >
                  <FileIcon name={node.name} />
                  <span className="truncate">{node.name}</span>
                </button>
              </li>
            ))}
          </ul>
          {files.length === 0 && (
            <p className="px-2 py-5 text-xs text-muted-foreground">暂无资料，上传文件开始整理。</p>
          )}
        </aside>
        <div className="min-w-0">
          {selected ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-medium">{selected.name}</h3>
                  <p className="text-xs text-muted-foreground">
                    修订 {selected.contentRevision} · {Math.ceil((selected.sizeBytes ?? 0) / 1024)}{' '}
                    KB
                  </p>
                </div>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="下载当前文件"
                    onClick={() => {
                      void downloadResource(scope, selected).catch((cause: unknown) => {
                        if (isAbortError(cause)) return;
                        terminal(cause);
                        setError(cause instanceof Error ? cause.message : '下载失败，请重试。');
                      });
                    }}
                  >
                    <Download />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="重命名文件"
                    disabled={!canManage(selected) || mutation.isPending}
                    onClick={() => {
                      if (!canManage(selected)) return;
                      resetRecovery();
                      setEdit({ node: selected, treeVersion: query.data.treeVersion });
                      setName(selected.name);
                    }}
                  >
                    <EditIcon />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="替换当前文件"
                    disabled={!canManage(selected) || mutation.isPending}
                    onClick={() => {
                      setReplace(selected);
                      setTimeout(() => input.current?.click(), 0);
                    }}
                  >
                    <Replace />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="删除当前文件"
                    disabled={!canManage(selected) || mutation.isPending}
                    onClick={() => {
                      if (!canManage(selected)) return;
                      resetRecovery();
                      setConfirmDelete({ node: selected, treeVersion: query.data.treeVersion });
                    }}
                  >
                    <Trash2 />
                  </Button>
                  {[
                    { direction: -1, Icon: ArrowUp, label: '上移' },
                    { direction: 1, Icon: ArrowDown, label: '下移' },
                  ].map(({ direction, Icon, label }) => {
                    const siblings = files;
                    const index = siblings.findIndex((n) => n.id === selected.id);
                    const target = siblings[index + direction];
                    const sibling = target?.parentId === selected.parentId ? target : undefined;
                    return (
                      <Button
                        key={label}
                        variant="ghost"
                        size="icon-sm"
                        aria-label={label}
                        title={target && !sibling ? '仅支持在原目录内调整顺序' : label}
                        disabled={!canManage(selected) || mutation.isPending || !sibling}
                        onClick={() => {
                          if (sibling && canManage(selected))
                            run(() =>
                              patchResource(scope, selected.id, {
                                version: selected.version,
                                treeVersion: query.data.treeVersion,
                                sortOrder: sibling.sortOrder,
                              }),
                            );
                        }}
                      >
                        <Icon />
                      </Button>
                    );
                  })}
                </div>
              </div>
              {category === 'prd' ? (
                <PrdReader
                  key={`${selected.id}-${selected.contentRevision}`}
                  scope={scope}
                  node={selected}
                />
              ) : (
                <PrototypeReader
                  key={`${selected.id}-${selected.contentRevision}-${session.scopeVersion}`}
                  scope={scope}
                  node={selected}
                  available={query.data.previewAvailable}
                />
              )}
            </>
          ) : (
            <div className="flex min-h-[400px] items-center justify-center p-8 text-center text-sm text-muted-foreground">
              {category === 'prd'
                ? '上传 MD 文档后，在此阅读完整 PRD。'
                : '上传 HTML 或 ZIP 静态包后，在此查看交互效果。'}
            </div>
          )}
        </div>
      </div>
      <Dialog
        open={edit !== null}
        onOpenChange={(open) => {
          if (!open && !mutation.isPending) setEdit(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>编辑资料</DialogTitle>
            <DialogDescription>名称在同一列表内不可重复。</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const current = edit;
              if (
                !current ||
                !canManage(current.node) ||
                conflict ||
                unavailable ||
                mutation.isPending
              )
                return;
              run(async () => {
                const result = await patchResource(scope, current.node.id, {
                  version: current.node.version,
                  treeVersion: current.treeVersion,
                  name,
                });
                setEdit(null);
                return result;
              });
            }}
            className="space-y-4"
          >
            <label htmlFor="resource-edit-name" className="block text-sm">
              名称
              <Input
                id="resource-edit-name"
                placeholder="例如 验收清单"
                value={name}
                maxLength={200}
                required
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            {conflict && !unavailable && !archived && !readOnly && (
              <ConflictReview draft={name} load={loadLatest} onReviewed={reviewed} />
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                disabled={mutation.isPending}
                onClick={() => setEdit(null)}
              >
                取消
              </Button>
              <Button
                type="submit"
                disabled={
                  mutation.isPending ||
                  !edit ||
                  !canManage(edit.node) ||
                  conflict ||
                  unavailable ||
                  !name.trim()
                }
              >
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <FeedbackDialog
        type="confirm"
        title="删除文件"
        eventKey={confirmDelete}
        message={
          confirmDelete ? (
            <>
              <p>{confirmDelete.node.name} 删除后不可恢复；旧 AI 回答会标记其来源不可用。</p>
              {conflict && !unavailable && !archived && !readOnly && (
                <ConflictReview
                  draft={confirmDelete.node.name}
                  load={loadLatest}
                  onReviewed={reviewed}
                />
              )}
            </>
          ) : null
        }
        destructive
        pending={mutation.isPending}
        onClose={() => setConfirmDelete(null)}
        confirmLabel="确认删除"
        onConfirm={
          conflict || unavailable || !confirmDelete || !canManage(confirmDelete.node)
            ? undefined
            : () => {
                if (
                  confirmDelete &&
                  canManage(confirmDelete.node) &&
                  !conflict &&
                  !unavailable &&
                  !mutation.isPending
                )
                  run(async () => {
                    await deleteResource(
                      scope,
                      confirmDelete.node.id,
                      confirmDelete.node.version,
                      confirmDelete.treeVersion,
                    );
                    setConfirmDelete(null);
                  });
              }
        }
      />
    </section>
  );
}
