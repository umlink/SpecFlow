import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import {
  Folder,
  Upload,
  FolderPlus,
  RefreshCw,
  Maximize2,
  Download,
  Pencil,
  Trash2,
  Replace,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { ApiError, isAbortError } from '@/lib/api/client';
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

function ResourceTree({
  nodes,
  parentId,
  onFile,
  onFolder,
  selectedId,
  folderId,
}: {
  nodes: ResourceNode[];
  parentId: string | null;
  onFile: (node: ResourceNode) => void;
  onFolder: (id: string | null) => void;
  selectedId: string;
  folderId: string | null;
}) {
  return (
    <ul className="space-y-1">
      {nodes
        .filter((n) => n.parentId === parentId)
        .map((node) => (
          <li key={node.id}>
            {node.nodeType === 'folder' ? (
              <details open>
                <summary className="cursor-pointer rounded-md px-2 py-1.5 text-sm">
                  <button
                    type="button"
                    className={folderId === node.id ? 'font-semibold' : 'text-muted-foreground'}
                    onClick={() => onFolder(node.id)}
                  >
                    <Folder className="mr-2 inline size-4" />
                    {node.name}
                  </button>
                </summary>
                <div className="ml-3 border-l pl-2">
                  <ResourceTree
                    nodes={nodes}
                    parentId={node.id}
                    onFile={onFile}
                    onFolder={onFolder}
                    selectedId={selectedId}
                    folderId={folderId}
                  />
                </div>
              </details>
            ) : (
              <button
                type="button"
                aria-current={selectedId === node.id ? 'page' : undefined}
                className={`flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-muted ${selectedId === node.id ? 'bg-muted font-medium' : ''}`}
                onClick={() => onFile(node)}
              >
                <FileIcon name={node.name} />
                <span className="truncate">{node.name}</span>
              </button>
            )}
          </li>
        ))}
    </ul>
  );
}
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
      <Alert variant="destructive">
        <AlertDescription>
          读取失败，请重试。
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            重试
          </Button>
        </AlertDescription>
      </Alert>
    );
  return (
    <div className="flex flex-col gap-5 p-5 lg:p-7">
      {query.data.headings.length > 0 && (
        <details className="rounded-lg border px-3 py-2">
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
  const previewQuery = useQuery({
    queryKey: [
      ...resourceKeys(scope),
      'preview',
      node.id,
      node.contentRevision,
      session.scopeVersion,
    ],
    queryFn: () => createPreviewTicket(scope, node.id, node.contentRevision),
    enabled: available && session.status === 'authenticated',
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
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <span className="text-xs text-muted-foreground">
          隔离运行脚本 · 仅支持资源内嵌的单文件 HTML
        </span>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={!available || busy}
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
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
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
      {available && !ticket && !busy && (
        <p className="p-6 text-sm text-muted-foreground">
          点击“打开预览”体验页面交互。脚本在隔离区域执行，不接入系统身份或真实接口。
        </p>
      )}
    </div>
  );
}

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
  const [folderId, setFolderId] = useState<string | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [edit, setEdit] = useState<ResourceNode | 'folder' | null>(null),
    [name, setName] = useState(''),
    [moveTo, setMoveTo] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<ResourceNode | null>(null),
    [replace, setReplace] = useState<ResourceNode | null>(null);
  const nodes = query.data?.items ?? [],
    selected =
      nodes.find((n) => n.id === params.get('resourceId') && n.nodeType === 'file') ??
      nodes.find((n) => n.nodeType === 'file');
  const choose = (node: ResourceNode) =>
    setParams(
      (old) => {
        const next = new URLSearchParams(old);
        next.set('resourceId', node.id);
        next.delete('heading');
        return next;
      },
      { replace: true },
    );
  const mutation = useMutation({
    mutationFn: async (action: () => Promise<unknown>) => action(),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: resourceKeys(scope) });
    },
    onError: (cause) => {
      if (!isAbortError(cause))
        setError(
          cause instanceof ApiError
            ? cause.status === 409
              ? '资料已更新或名称重复，请刷新目录后重试。'
              : cause.message
            : cause instanceof Error
              ? cause.message
              : '操作失败，请重试。',
        );
    },
  });
  function run(action: () => Promise<unknown>) {
    setError('');
    setNotice('');
    mutation.mutate(action);
  }
  async function uploaded(files: File[]) {
    let treeVersion = query.data?.treeVersion ?? 0;
    let succeeded = 0;
    const failures: string[] = [];
    for (const file of files) {
      try {
        const uploaded = await uploadResource(scope, category, file);
        const result = replace
          ? await replaceResource(
              scope,
              replace.id,
              { version: replace.version, treeVersion, attachmentId: uploaded.id },
              crypto.randomUUID(),
            )
          : await createResource(
              scope,
              {
                category,
                nodeType: 'file',
                name: file.name,
                parentId: folderId,
                attachmentId: uploaded.id,
                treeVersion,
              },
              crypto.randomUUID(),
            );
        treeVersion = result.treeVersion;
        succeeded++;
        choose(result.node);
      } catch (cause) {
        if (isAbortError(cause)) throw cause;
        failures.push(file.name);
        if (cause instanceof ApiError && [401, 403, 409].includes(cause.status ?? 0)) break;
      }
    }
    setReplace(null);
    setNotice(`已完成 ${succeeded} 份${failures.length ? `；未完成：${failures.join('、')}` : ''}`);
  }
  if (query.isPending)
    return (
      <p role="status" className="p-6 text-sm text-muted-foreground">
        正在加载资料目录…
      </p>
    );
  if (query.isError)
    return (
      <Alert variant="destructive">
        <AlertDescription>
          目录加载失败。
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            重试
          </Button>
        </AlertDescription>
      </Alert>
    );
  const canManage = (node: ResourceNode) =>
    !archived && (query.data.canManage || (node.uploaderId ?? node.createdBy) === session.user?.id);
  return (
    <section
      aria-label={category === 'prd' ? 'PRD 文档' : '需求交互稿'}
      className="min-w-0 space-y-3"
    >
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {category === 'prd'
            ? '完整需求文档，按目录阅读与定位章节'
            : '自包含 HTML，文件之间独立预览'}{' '}
          · {nodes.filter((n) => n.nodeType === 'file').length} 份
        </p>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={archived || mutation.isPending}
            onClick={() => {
              setEdit('folder');
              setName('');
            }}
          >
            <FolderPlus data-icon="inline-start" />
            新建目录
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={archived || mutation.isPending}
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
            accept={category === 'prd' ? '.md' : '.html'}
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
      <div className="grid min-h-[600px] min-w-0 overflow-hidden rounded-xl border lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside aria-label="资料目录" className="min-w-0 border-b p-3 lg:border-r lg:border-b-0">
          <button
            type="button"
            className={`mb-2 w-full rounded-md px-2 py-2 text-left text-sm ${folderId === null ? 'font-medium' : 'text-muted-foreground'}`}
            onClick={() => setFolderId(null)}
          >
            全部目录
          </button>
          <ResourceTree
            nodes={nodes}
            parentId={null}
            onFile={choose}
            onFolder={setFolderId}
            selectedId={selected?.id ?? ''}
            folderId={folderId}
          />
          {nodes.length === 0 && (
            <p className="px-2 py-5 text-xs text-muted-foreground">暂无资料，上传文件开始整理。</p>
          )}
          {folderId && nodes.some((n) => n.id === folderId) && (
            <div className="mt-4 flex gap-2 border-t pt-3">
              <Button
                size="sm"
                variant="ghost"
                disabled={archived}
                onClick={() => {
                  const folder = nodes.find((n) => n.id === folderId);
                  if (folder) {
                    setEdit(folder);
                    setName(folder.name);
                    setMoveTo(folder.parentId ?? '');
                  }
                }}
              >
                编辑目录
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={!nodes.some((n) => n.id === folderId && canManage(n))}
                onClick={() => setConfirmDelete(nodes.find((n) => n.id === folderId) ?? null)}
              >
                删除
              </Button>
            </div>
          )}
        </aside>
        <div className="min-w-0">
          {selected ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3">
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
                    onClick={() => run(() => downloadResource(scope, selected))}
                  >
                    <Download />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="重命名或移动文件"
                    disabled={archived || mutation.isPending}
                    onClick={() => {
                      setEdit(selected);
                      setName(selected.name);
                      setMoveTo(selected.parentId ?? '');
                    }}
                  >
                    <Pencil />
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
                    onClick={() => setConfirmDelete(selected)}
                  >
                    <Trash2 />
                  </Button>
                  {[
                    { direction: -1, Icon: ArrowUp, label: '上移' },
                    { direction: 1, Icon: ArrowDown, label: '下移' },
                  ].map(({ direction, Icon, label }) => {
                    const siblings = nodes.filter((n) => n.parentId === selected.parentId);
                    const index = siblings.findIndex((n) => n.id === selected.id);
                    const target = siblings[index + direction];
                    return (
                      <Button
                        key={label}
                        variant="ghost"
                        size="icon-sm"
                        aria-label={label}
                        disabled={archived || mutation.isPending || !target}
                        onClick={() => {
                          if (target)
                            run(() =>
                              patchResource(scope, selected.id, {
                                version: selected.version,
                                treeVersion: query.data.treeVersion,
                                sortOrder: target.sortOrder,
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
                : '上传单文件 HTML 后，在此查看交互效果。'}
            </div>
          )}
        </div>
      </div>
      <Dialog
        open={edit !== null}
        onOpenChange={(open) => {
          if (!open) setEdit(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{edit === 'folder' ? '新建目录' : '编辑资料'}</DialogTitle>
            <DialogDescription>同目录名称不可重复，目录最多三层。</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const current = edit;
              run(async () => {
                const result =
                  current === 'folder'
                    ? await createResource(
                        scope,
                        {
                          category,
                          nodeType: 'folder',
                          name,
                          parentId: folderId,
                          treeVersion: query.data.treeVersion,
                        },
                        crypto.randomUUID(),
                      )
                    : current
                      ? await patchResource(scope, current.id, {
                          version: current.version,
                          treeVersion: query.data.treeVersion,
                          name,
                          parentId: moveTo || null,
                        })
                      : null;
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
                value={name}
                maxLength={200}
                required
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            {edit !== 'folder' && (
              <label className="block text-sm">
                所在目录
                <select
                  className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={moveTo}
                  onChange={(event) => setMoveTo(event.target.value)}
                >
                  <option value="">根目录</option>
                  {nodes
                    .filter((n) => n.nodeType === 'folder' && n.id !== edit?.id)
                    .map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setEdit(null)}>
                取消
              </Button>
              <Button type="submit" disabled={mutation.isPending || !name.trim()}>
                保存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={confirmDelete !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDelete(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>删除{confirmDelete?.nodeType === 'folder' ? '目录' : '文件'}</DialogTitle>
            <DialogDescription>
              {confirmDelete?.name} 删除后不可恢复。目录必须为空；旧 AI 回答会标记其来源不可用。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmDelete(null)}>
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={mutation.isPending}
              onClick={() => {
                if (confirmDelete)
                  run(async () => {
                    await deleteResource(
                      scope,
                      confirmDelete.id,
                      confirmDelete.version,
                      query.data.treeVersion,
                    );
                    if (folderId === confirmDelete.id) setFolderId(null);
                    setConfirmDelete(null);
                  });
              }}
            >
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
