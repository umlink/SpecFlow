import { Spinner } from '@/components/ui/spinner';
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
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import {
  Upload,
  RefreshCw,
  Maximize2,
  Minimize2,
  Download,
  Trash2,
  Replace,
  PanelLeftClose,
  PanelLeftOpen,
  ArrowUpToLine,
} from 'lucide-react';
import { EditIcon } from '@/components/common/edit-icon';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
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
import { RemoteSearchSelect } from '@/components/common/remote-search-select';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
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

const resourceUpdatedAtFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function ResourceIconButton({
  label,
  hint,
  children,
  ...props
}: ComponentProps<typeof Button> & { label: string; hint?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        delay={350}
        render={
          <Button type="button" variant="ghost" size="icon-sm" {...props} aria-label={label} />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent role="tooltip">{hint ?? label}</TooltipContent>
    </Tooltip>
  );
}

function ResourceSelector({
  portalContainer,
  scope,
  category,
  files,
  selected,
  treeVersion,
  disabled,
  onSelect,
}: {
  scope: ResourceScope;
  category: ResourceCategory;
  files: ResourceNode[];
  selected?: ResourceNode;
  treeVersion: number;
  disabled: boolean;
  onSelect: (node: Pick<ResourceNode, 'id'>) => void;
  portalContainer?: HTMLElement;
}) {
  const label = category === 'prd' ? 'PRD' : '交互稿';
  return (
    <RemoteSearchSelect
      portalContainer={portalContainer}
      label={category === 'prd' ? '选择 PRD' : '选择交互稿'}
      placeholder={`暂无${label}`}
      searchPlaceholder={`搜索${label}名称`}
      queryKey={[...resourceKeys(scope), 'resource-selector', category, treeVersion]}
      value={selected ? { value: selected.id, label: selected.name } : null}
      clearable={false}
      disabled={disabled || files.length === 0}
      loadOptions={({ search, offset, limit }) => {
        const filtered = files.filter((file) =>
          file.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
        );
        return Promise.resolve({
          items: filtered
            .slice(offset, offset + limit)
            .map((file) => ({ value: file.id, label: file.name })),
          total: filtered.length,
        });
      }}
      onChange={(option) => {
        if (option && option.value !== selected?.id) onSelect({ id: option.value });
      }}
    />
  );
}

function PrdReader({
  scope,
  node,
  outlineOpen,
  onOutlineChange,
  fullScreen,
  onFullScreenChange,
}: {
  scope: ResourceScope;
  node: ResourceNode;
  outlineOpen: boolean;
  onOutlineChange: (open: boolean) => void;
  fullScreen: boolean;
  onFullScreenChange: (open: boolean) => void;
}) {
  const query = useQuery(resourceMarkdownQuery(scope, node.id, node.contentRevision));
  const [readerRoot, setReaderRoot] = useState<HTMLDivElement | null>(null);
  const outline = useRef<HTMLElement>(null);
  const fullscreenPopup = useRef<HTMLDivElement>(null);
  const scrollViewport = useRef<HTMLElement | null>(null);
  const [outlineHeight, setOutlineHeight] = useState<number | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  useEffect(() => {
    const root = readerRoot;
    const viewport = root?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (!root || !viewport) return;
    const directory = outline.current;
    scrollViewport.current = viewport;
    const update = () => {
      setShowScrollTop(viewport.scrollTop > 160);
      if (viewport.clientHeight <= 0) return;
      const top = Math.max(
        16,
        (directory ?? root).getBoundingClientRect().top - viewport.getBoundingClientRect().top,
      );
      setOutlineHeight(Math.max(0, viewport.clientHeight - top - 16));
    };
    update();
    viewport.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(viewport);
    return () => {
      viewport.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      observer?.disconnect();
      scrollViewport.current = null;
    };
  }, [readerRoot, fullScreen]);

  const [params] = useSearchParams();
  const anchor = params.get('heading');
  useEffect(() => {
    if (query.data && anchor)
      document.getElementById(`${node.id}-${anchor}`)?.scrollIntoView({ block: 'start' });
  }, [query.data, node.id, anchor]);
  let content: ReactNode;
  if (query.isPending)
    content = (
      <p role="status" className="p-6 text-sm text-muted-foreground">
        正在读取 PRD…
      </p>
    );
  else if (query.isError)
    content = (
      <>
        <FeedbackDialog title="读取 PRD 失败" message="读取失败，请重试。" eventKey={query.error} />
        <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
          重试
        </Button>
      </>
    );
  else {
    const hasOutline = query.data.headings.length > 0;
    content = (
      <div
        ref={setReaderRoot}
        className={cn(
          'grid min-w-0 items-start gap-5 pb-4',
          fullScreen && 'mx-auto w-full max-w-[1240px] px-4 py-4 sm:px-6',
          hasOutline && outlineOpen && 'lg:grid-cols-[220px_minmax(0,1fr)]',
          hasOutline && !outlineOpen && 'lg:grid-cols-[2rem_minmax(0,1fr)]',
        )}
      >
        {hasOutline && (
          <aside
            ref={outline}
            aria-label="PRD 章节目录"
            style={outlineOpen && outlineHeight !== null ? { height: outlineHeight } : undefined}
            className="sticky top-4 flex min-h-0 min-w-0 self-start flex-col border-b pb-3 lg:border-r lg:border-b-0"
          >
            <div
              className={cn('mb-2 flex items-center justify-between gap-2', outlineOpen && 'pr-3')}
            >
              {outlineOpen && (
                <span className="text-xs font-medium text-muted-foreground">文档大纲</span>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={outlineOpen ? '收起大纲' : '展开大纲'}
                aria-expanded={outlineOpen}
                aria-controls={`${node.id}-outline`}
                onClick={() => onOutlineChange(!outlineOpen)}
              >
                {outlineOpen ? <PanelLeftClose /> : <PanelLeftOpen />}
              </Button>
            </div>
            <ScrollArea
              hidden={!outlineOpen}
              className={cn('min-h-0 w-full flex-1', !outlineOpen && 'hidden')}
              contentClassName="p-1 pr-3"
            >
              <nav id={`${node.id}-outline`} aria-label="文档大纲" className="flex flex-col gap-1">
                {query.data.headings.map((h) => (
                  <a
                    key={h.id}
                    className="py-1 text-sm text-muted-foreground break-words hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    style={{ paddingLeft: (h.level - 1) * 12 }}
                    href={`#${node.id}-${h.id}`}
                    onClick={(event) => {
                      event.preventDefault();
                      document
                        .getElementById(`${node.id}-${h.id}`)
                        ?.scrollIntoView({ block: 'start' });
                    }}
                  >
                    {h.title}
                  </a>
                ))}
              </nav>
            </ScrollArea>
          </aside>
        )}
        <div className={cn('min-w-0', fullScreen && 'mx-auto w-full max-w-[960px]')}>
          <MarkdownPreview source={query.data.markdown} headingPrefix={node.id} />
          <p className="mt-5 text-xs text-muted-foreground">
            相对路径图片不会随 MD 自动上传；系统内图片按原权限读取，外链图片不自动加载。
          </p>
        </div>
        {showScrollTop && (
          <ResourceIconButton
            label="回到顶部"
            hint="一键回到顶部"
            className={cn(
              'fixed right-6 bottom-6 z-40 size-9 border bg-background shadow-sm',
              fullScreen && 'right-8 bottom-8 z-50',
            )}
            onClick={() => scrollViewport.current?.scrollTo({ top: 0, behavior: 'smooth' })}
          >
            <ArrowUpToLine />
          </ResourceIconButton>
        )}
      </div>
    );
  }
  if (!fullScreen) return content;
  return (
    <Dialog open onOpenChange={onFullScreenChange}>
      <DialogContent
        ref={fullscreenPopup}
        initialFocus={fullscreenPopup}
        scrollable={false}
        showCloseButton={false}
        className="top-4 left-4 flex h-[calc(100dvh-2rem)] max-h-none w-[calc(100vw-2rem)] max-w-none translate-x-0 translate-y-0 flex-col gap-0 p-0 sm:max-w-none"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b p-4">
          <DialogHeader className="min-w-0 pr-0">
            <DialogTitle className="truncate text-sm">{node.name}</DialogTitle>
          </DialogHeader>
          <ResourceIconButton
            label="退出全屏"
            className="size-8 [&_svg]:size-5"
            hint="退出全屏阅读（Esc）"
            onClick={() => onFullScreenChange(false)}
          >
            <Minimize2 />
          </ResourceIconButton>
        </div>
        <ScrollArea className="min-h-0 flex-1" scrollbarVisibility="scroll">
          {content}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

function defaultPreviewEntry(node: ResourceNode) {
  const bundle = node.prototypeBundle;
  if (!bundle || node.mimeType !== 'application/zip') return bundle?.defaultEntry ?? undefined;
  if (bundle.entries.includes('index.html')) return 'index.html';

  const indexes = bundle.entries.filter((path) => /(^|\/)index\.html$/i.test(path));
  if (!indexes.length) return bundle.defaultEntry ?? undefined;
  const depth = Math.min(...indexes.map((path) => path.split('/').length));
  const candidates = indexes.filter((path) => path.split('/').length === depth);
  return candidates.length === 1 ? candidates[0] : undefined;
}

function PrototypeReader({
  scope,
  node,
  available,
  renderToolbar,
}: {
  scope: ResourceScope;
  node: ResourceNode;
  available: boolean;
  renderToolbar: (
    entrySelector: ReactNode,
    actions: ReactNode,
    portalContainer?: HTMLElement,
  ) => ReactNode;
}) {
  const container = useRef<HTMLDivElement>(null),
    form = useRef<HTMLFormElement>(null),
    frame = useRef<HTMLIFrameElement>(null);
  const session = useSession();
  const [fullscreenRoot, setFullscreenRoot] = useState<HTMLElement>();
  const fullscreen = Boolean(fullscreenRoot);
  const [fullscreenError, setFullscreenError] = useState('');
  useEffect(() => {
    const element = container.current;
    const updateFullscreen = () =>
      setFullscreenRoot(element && document.fullscreenElement === element ? element : undefined);
    document.addEventListener('fullscreenchange', updateFullscreen);
    return () => document.removeEventListener('fullscreenchange', updateFullscreen);
  }, [session.status]);
  async function toggleFullscreen() {
    setFullscreenError('');
    try {
      if (document.fullscreenElement === container.current) await document.exitFullscreen();
      else await container.current?.requestFullscreen();
    } catch {
      setFullscreenError('无法切换全屏，请重试。');
    }
  }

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
      : defaultPreviewEntry(node);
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
  const previewError = previewQuery.isError ? '预览加载失败，请刷新重试。' : '';
  const error = fullscreenError || previewError;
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
    <div
      ref={container}
      data-slot="prototype-reader"
      className={cn(
        'flex flex-col gap-4 bg-background',
        fullscreen ? 'h-dvh min-h-0 overflow-hidden p-4' : 'grow',
      )}
    >
      {renderToolbar(
        bundle && (
          <Select
            value={entryPath ?? null}
            onValueChange={(path) => {
              if (typeof path === 'string')
                setEntryChoice({ id: node.id, revision: node.contentRevision, path });
            }}
          >
            <SelectTrigger aria-label="预览入口" size="sm" className="max-w-[min(20rem,100%)]">
              <SelectValue placeholder="选择 HTML 入口" />
            </SelectTrigger>
            <SelectContent portalContainer={fullscreenRoot}>
              <SelectGroup>
                {bundle.entries.map((path) => (
                  <SelectItem key={path} value={path}>
                    {path}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        ),
        <>
          <Button
            variant="secondary"
            size="sm"
            disabled={!available || !entryReady || busy}
            onClick={() => void previewQuery.refetch()}
          >
            <RefreshCw data-icon="inline-start" />
            {ticket ? '刷新预览' : '打开预览'}
          </Button>
          <ResourceIconButton
            label={fullscreen ? '退出全屏' : '全屏查看交互稿'}
            hint={fullscreen ? '退出全屏（Esc）' : '全屏查看交互稿'}
            className={fullscreen ? 'size-8 [&_svg]:size-5' : undefined}
            onClick={() => void toggleFullscreen()}
          >
            {fullscreen ? <Minimize2 /> : <Maximize2 />}
          </ResourceIconButton>
        </>,
        fullscreenRoot,
      )}
      {!available && (
        <p className="p-6 text-sm text-muted-foreground">尚未配置独立预览来源，可下载文件查看。</p>
      )}
      <FeedbackDialog
        message={error}
        eventKey={fullscreenError || previewQuery.error}
        onClose={() => setFullscreenError('')}
      />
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
            key={`${node.id}-${node.contentRevision}`}
            ref={frame}
            name={`prototype-${node.id}`}
            title={`交互稿：${node.name}`}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            className={cn(
              'w-full flex-1 border-0 bg-white',
              fullscreen ? 'min-h-0' : 'min-h-64',
            )}
          />
        </>
      )}
      {available && !entryReady && (
        <p className="p-6 text-sm text-muted-foreground">请选择压缩包内的 HTML 入口后预览。</p>
      )}
      {available && entryReady && !ticket && !busy && (
        <p className="p-6 text-sm text-muted-foreground">
          点击“打开预览”体验页面交互。脚本在隔离区域执行，不接入系统身份或真实接口。
        </p>
      )}
    </div>
  );
}

type RefreshMode = 'saved' | 'deleted' | 'reconcile';
type ResourceAction = () => Promise<RefreshMode | 'skip'>;
type Receipt = Awaited<ReturnType<typeof createResource>>;
type Upload = Awaited<ReturnType<typeof uploadResource>>;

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
  const [confirmDelete, setConfirmDelete] = useState<ResourceSnapshot | null>(null);
  const replaceTarget = useRef<ResourceNode | null>(null);
  const [dialogError, setDialogError] = useState('');
  const [unknownResult, setUnknownResult] = useState(false);
  const [progress, setProgress] = useState<{
    name: string;
    current: number;
    total: number;
    stage: string;
  } | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [readerFullScreen, setReaderFullScreen] = useState(false);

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
  // Preserve the existing order, including files from legacy folders.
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
    send: () => Promise<Receipt>;
  } | null>(null);
  const mountBlocked = mountUnknownScope === scopeKey;
  const previousPrdVersion = useRef<number | undefined>(undefined);
  const treeKey = resourceTreeQuery(scope, category).queryKey;
  const refreshId = useRef(0);
  const refreshMode = useRef<RefreshMode>('reconcile');

  function applyReceipt(result: Receipt, name: string, upload?: Upload) {
    // Only merge confirmed values into an existing tree. Replays may be older than a refetch.
    refreshId.current++;
    void client.cancelQueries({ queryKey: treeKey });
    client.setQueryData(treeKey, (tree) => {
      if (!tree || tree.treeVersion >= result.treeVersion) return tree;
      const current = tree.items.find((item) => item.id === result.node.id);
      if (!current && !upload) return tree;
      const saved: ResourceNode = {
        category,
        nodeType: 'file',
        parentId: null,
        sortOrder: tree.items.length,
        createdBy: upload?.uploaderId ?? '',
        attachmentId: null,
        uploaderId: null,
        mimeType: null,
        sizeBytes: null,
        ...current,
        ...result.node,
        name,
        // Only the subsequent tree read supplies the actual editor and timestamp.
        updatedAt: '',
        updatedBy: null,
        ...(upload && {
          attachmentId: upload.id,
          uploaderId: upload.uploaderId,
          mimeType: upload.mimeType,
          sizeBytes: upload.sizeBytes,
          prototypeBundle: upload.prototypeBundle ?? null,
        }),
      };
      const items = current
        ? tree.items.map((item) => (item.id === saved.id ? saved : item))
        : [...tree.items, saved];
      return { ...tree, items, treeVersion: result.treeVersion, prdVersion: result.prdVersion };
    });
  }

  async function refreshTree(mode: RefreshMode, retry = false) {
    const id = ++refreshId.current;
    refreshMode.current = mode;
    // A DELETE has no version receipt. Failed or uncertain writes also require a fresh baseline.
    setTreePending(mode !== 'saved');
    const previousVersion = previousPrdVersion.current;
    try {
      await client.cancelQueries({ queryKey: [...resourceKeys(scope), 'tree'] });
      await client.invalidateQueries({
        queryKey: [...resourceKeys(scope), 'tree'],
        refetchType: 'none',
      });
      const latest = await client.fetchQuery(resourceTreeQuery(scope, category));
      if (id !== refreshId.current) return;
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
      if (previousVersion === undefined || latest.prdVersion !== previousVersion)
        void invalidateTaskPlans(client, scope.tenantId, scope.projectId, scope.requirementId);
    } catch (cause) {
      if (id !== refreshId.current || isAbortError(cause)) return;
      terminal(cause);
      setReviewReadError(cause);
      setTreePending(true);
      if (mode !== 'reconcile') setError('已保存，资料列表刷新失败，请重新加载。');
      else if (retry) setError('资料回查失败，请重新加载核对。');
    }
  }
  const mutation = useMutation({
    mutationFn: (action: ResourceAction) => action(),
    onSuccess: (mode) => {
      if (mode !== 'skip') void refreshTree(mode);
    },
    onSettled: () => {
      setProgress(null);
    },
    onError: (cause) => {
      if (isAbortError(cause)) return;
      terminal(cause);
      const uncertain = isWriteOutcomeUnknown(cause);
      setUnknownResult(uncertain);
      if (uncertain) void refreshTree('reconcile');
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
  function run(action: ResourceAction) {
    if (treePending || mountBlocked || mutation.isPending) return;
    previousPrdVersion.current = query.data?.prdVersion;
    setUnknownResult(false);
    setError('');
    setDialogError('');
    setNotice('');
    mutation.mutate(action);
  }
  function pickFiles(target: ResourceNode | null) {
    if (!input.current) return;
    replaceTarget.current = target;
    input.current.multiple = !target;
    input.current.click();
  }
  async function uploaded(files: File[], replace: ResourceNode | null): ReturnType<ResourceAction> {
    let treeVersion = query.data?.treeVersion ?? 0;
    let succeeded = 0;
    const failures: string[] = [];
    let uncertain = false;
    let mountAttempted = false;
    for (const [index, file] of files.entries()) {
      try {
        const item = { name: file.name, current: index + 1, total: files.length };
        setProgress({ ...item, stage: '正在上传并校验' });
        const uploaded = await uploadResource(scope, category, file);
        setProgress({ ...item, stage: replace ? '正在替换资料' : '正在保存资料' });
        const key = crypto.randomUUID();
        const expectedTreeVersion = treeVersion;
        const mount = replace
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
        const send = async () => {
          const result = await mount();
          applyReceipt(result, replace?.name ?? file.name, uploaded);
          return result;
        };
        pendingMount.current = { scopeKey, remaining: files.length - index - 1, send };
        mountAttempted = true;
        const result = await send();
        pendingMount.current = null;
        treeVersion = result.treeVersion;
        succeeded++;
        choose(result.node);
      } catch (cause) {
        if (isAbortError(cause)) throw cause;
        terminal(cause);
        uncertain = isWriteOutcomeUnknown(cause);
        const uncertainMount = pendingMount.current?.scopeKey === scopeKey && uncertain;
        if (uncertainMount) setMountUnknownScope(scopeKey);
        else pendingMount.current = null;
        const failureMessage = cause instanceof Error ? cause.message : '上传失败';
        const detail = uncertain ? '结果尚未确认，请核对后再继续' : failureMessage;
        failures.push(`${file.name}：${detail}`);
        if (uncertain || (cause instanceof ApiError && [401, 403, 409].includes(cause.status ?? 0)))
          break;
      }
    }
    if (failures.length) {
      const unprocessed = files.length - succeeded - failures.length;
      if (!succeeded && !uncertain && !unprocessed) {
        setError(failures.join('、'));
      } else {
        setNotice(
          `已确认完成 ${succeeded} 份；待核对或失败：${failures.join('、')}${unprocessed ? '；另有 ' + unprocessed + ' 份尚未处理' : ''}`,
        );
      }
      return mountAttempted ? 'reconcile' : 'skip';
    }
    return 'saved';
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
  const fileActions = selected ? (
    <div className="flex gap-1">
      <ResourceIconButton
        label="下载当前文件"
        hint="下载当前文件"
        onClick={() => {
          void downloadResource(scope, selected).catch((cause: unknown) => {
            if (isAbortError(cause)) return;
            terminal(cause);
            setError(cause instanceof Error ? cause.message : '下载失败，请重试。');
          });
        }}
      >
        <Download />
      </ResourceIconButton>
      <ResourceIconButton
        label="重命名文件"
        hint="重命名文件，不修改正文"
        disabled={!canManage(selected) || mutation.isPending}
        onClick={() => {
          if (!canManage(selected)) return;
          resetRecovery();
          setEdit({ node: selected, treeVersion: query.data.treeVersion });
          setName(selected.name);
        }}
      >
        <EditIcon />
      </ResourceIconButton>
      <ResourceIconButton
        label="替换当前文件"
        hint="上传新文件替换当前内容"
        disabled={!canManage(selected) || mutation.isPending}
        onClick={() => pickFiles(selected)}
      >
        <Replace />
      </ResourceIconButton>
      <ResourceIconButton
        label="删除当前文件"
        hint="删除当前文件，不可恢复"
        disabled={!canManage(selected) || mutation.isPending}
        onClick={() => {
          if (!canManage(selected)) return;
          resetRecovery();
          setConfirmDelete({ node: selected, treeVersion: query.data.treeVersion });
        }}
      >
        <Trash2 />
      </ResourceIconButton>
      {category === 'prd' && (
        <ResourceIconButton
          label="全屏查看 PRD"
          hint="全屏阅读 PRD，按 Esc 返回"
          onClick={() => setReaderFullScreen(true)}
        >
          <Maximize2 />
        </ResourceIconButton>
      )}
    </div>
  ) : null;
  const currentTreeVersion = query.data.treeVersion;
  function renderToolbar(
    entrySelector?: ReactNode,
    previewActions?: ReactNode,
    portalContainer?: HTMLElement,
  ) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
          <ResourceSelector
            portalContainer={portalContainer}
            scope={scope}
            category={category}
            files={files}
            selected={selected}
            treeVersion={currentTreeVersion}
            disabled={query.isError || queryUnavailable || treePending || mutation.isPending}
            onSelect={choose}
          />
          {selected && (
            <span className="min-w-0 text-xs text-muted-foreground break-words">
              {selected.updatedAt && (
                <>
                  {selected.updatedBy?.displayName ?? '未知用户'} ·{' '}
                  <time dateTime={selected.updatedAt}>
                    {resourceUpdatedAtFormatter.format(new Date(selected.updatedAt))}
                  </time>{' '}
                  ·{' '}
                </>
              )}
              修订 {selected.contentRevision} · {Math.ceil((selected.sizeBytes ?? 0) / 1024)} KB
            </span>
          )}
          {entrySelector}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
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
            onClick={() => pickFiles(null)}
          >
            <Upload data-icon="inline-start" />
            上传{category === 'prd' ? ' PRD' : '交互稿'}
          </Button>
          {fileActions}
          {previewActions}
        </div>
        {progress && (
          <div
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className="flex min-w-0 basis-full items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm"
          >
            <Spinner aria-hidden="true" className="shrink-0 text-primary" />
            <span className="shrink-0 font-medium">{progress.stage}</span>
            {progress.total > 1 && (
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {progress.current} / {progress.total}
              </span>
            )}
            <span className="truncate text-muted-foreground" title={progress.name}>
              {progress.name}
            </span>
          </div>
        )}
      </div>
    );
  }
  const previewLayout = category === 'prototype' && 'flex grow flex-col';
  return (
    <section
      aria-label={category === 'prd' ? 'PRD 文档' : '需求交互稿'}
      className={cn('min-w-0 space-y-4', previewLayout)}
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
                return 'saved';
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
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void refreshTree(refreshMode.current, true)}
        >
          重新加载资料
        </Button>
      )}
      {(category === 'prd' || !selected) && renderToolbar()}
      <input
        ref={input}
        type="file"
        accept={category === 'prd' ? '.md' : '.html,.zip,.7z,.rar,.tar.gz,.tgz'}
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          const target = replaceTarget.current;
          replaceTarget.current = null;
          if (files.length) run(() => uploaded(files, target));
        }}
      />
      <div className={cn('min-w-0', previewLayout || 'min-h-[600px]')}>
        <div className={cn('min-w-0', previewLayout)}>
          {selected ? (
            <>
              {category === 'prd' ? (
                <PrdReader
                  key={`${selected.id}-${selected.contentRevision}`}
                  scope={scope}
                  node={selected}
                  outlineOpen={outlineOpen}
                  onOutlineChange={setOutlineOpen}
                  fullScreen={readerFullScreen}
                  onFullScreenChange={setReaderFullScreen}
                />
              ) : (
                <PrototypeReader
                  key={`${scopeKey}-${session.scopeVersion}`}
                  scope={scope}
                  node={selected}
                  available={query.data.previewAvailable}
                  renderToolbar={renderToolbar}
                />
              )}
            </>
          ) : (
            !progress && (
              <div className="flex min-h-[400px] items-center justify-center p-8 text-center text-sm text-muted-foreground">
                {category === 'prd'
                  ? '上传 MD 文档后，在此阅读完整 PRD。'
                  : '支持 HTML、ZIP、7z、RAR、tar.gz 和 tgz，单份及解压后总大小均不超过 20 MiB。'}
              </div>
            )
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
                applyReceipt(result, name.trim());
                setEdit(null);
                return 'saved';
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
                    return 'deleted';
                  });
              }
        }
      />
    </section>
  );
}
