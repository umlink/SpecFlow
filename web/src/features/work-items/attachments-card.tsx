import { copyText } from '@/lib/copy-text';
import { ATTACHMENT_ACCEPT } from '@/lib/attachment-file-types';
import { useRef, useState, type ComponentProps } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Download, Eye, Paperclip, Trash2 } from 'lucide-react';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { DataTable, DataTableValue } from '@/components/common/data-table';
import type { ColumnDef } from '@tanstack/react-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { EmptyState } from '@/components/common/empty-state';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { unlinkAttachmentReference, fetchAttachmentContent, uploadAttachment } from './api';
import { fetchAttachmentObjectUrl } from './attachment-media';
import { AttachmentThumb } from '@/components/business/attachment-image';
import { FileLink } from '@/components/business/file-link';
import { paths } from '@/lib/paths';
import { documentAttachmentsQuery, documentKeys } from './queries';
import type { AttachmentDocumentType, DocumentAttachment } from './schemas';

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}
function AttachmentAction({
  label,
  iconOnly,
  children,
  ...props
}: ComponentProps<typeof Button> & { label: string; iconOnly: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button type="button" variant="ghost" size={iconOnly ? 'icon-sm' : 'sm'} {...props} />
        }
      >
        {children}
        {!iconOnly && label}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
/**
 * Attachments live on requirement/task documents; mounting is delegated to the
 * owning feature through `onAttach`, which submits the full mount set with the
 * document's optimistic-lock version.
 */
export function DocumentAttachmentsCard({
  tenantId,
  projectId,
  documentType,
  documentId,
  entityLabel,
  version,
  onChanged,
  disabled,
  onAttach,
  hideHints = false,
  iconActions = false,
  variant = 'card',
}: {
  tenantId: string;
  projectId: string;
  documentType: AttachmentDocumentType;
  documentId: string;
  entityLabel: string;
  version: number;
  onChanged: () => Promise<unknown>;
  disabled?: boolean;
  onAttach: (mountIds: string[]) => Promise<unknown>;
  /** Tabs already label the panel; drop the secondary guidance text. */
  hideHints?: boolean;
  iconActions?: boolean;
  variant?: 'card' | 'section';
}) {
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const actionLock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<{
    referenceId: string;
    originalName: string;
    version: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncWarning, setSyncWarning] = useState<number | null>(null);
  const refreshRevision = useRef(0);
  // A second upload must include confirmed mounts even while the list is refreshing.
  const [mountChanges, setMountChanges] = useState<{ added: string[]; removed: string[] }>({
    added: [],
    removed: [],
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ url: string; name: string; mime: string } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const query = useQuery(documentAttachmentsQuery(tenantId, projectId, documentType, documentId));
  const upload = useMutation({
    mutationFn: (file: File) => uploadAttachment(tenantId, projectId, file),
  });
  const download = useMutation({
    mutationFn: (input: { id: string; name: string }) =>
      fetchAttachmentContent(tenantId, projectId, input.id, new AbortController().signal).then(
        (blob) => ({ blob, name: input.name }),
      ),
  });
  const remove = useMutation({
    mutationFn: (target: { referenceId: string; version: number }) =>
      unlinkAttachmentReference(tenantId, projectId, target.referenceId, target.version),
  });
  function refreshViews(): void {
    const revision = ++refreshRevision.current;
    void Promise.all([
      onChanged(),
      queryClient.invalidateQueries(
        { queryKey: documentKeys.attachments(tenantId, projectId, documentType, documentId) },
        { throwOnError: true },
      ),
    ]).then(
      () => {
        if (refreshRevision.current === revision) {
          setMountChanges({ added: [], removed: [] });
          setSyncWarning(null);
        }
      },
      () => {
        if (refreshRevision.current === revision) setSyncWarning(revision);
      },
    );
  }
  async function onPick(files: FileList | null): Promise<void> {
    const file = files?.[0];
    if (!file || disabled || actionLock.current || !query.isSuccess) return;
    actionLock.current = true;
    setBusy(true);
    setError(null);
    try {
      // Keep this render's onAttach/version while obtaining a complete current set.
      // A concurrent document update must conflict, not rebase an older set onto its version.
      const latest = await query.refetch();
      if (latest.isError || !latest.data) return;
      const attachment = await upload.mutateAsync(file);
      // Mounting activates the temp upload server-side; resubmit the full mount set.
      const listed = latest.data.items
        .filter((item) => item.referenceType === 'mount')
        .map((item) => item.id);
      const existing = [...new Set([...listed, ...mountChanges.added])].filter(
        (id) => !mountChanges.removed.includes(id),
      );
      await onAttach([...existing, attachment.id]);
      setMountChanges((previous) => ({
        ...previous,
        added: [...previous.added, attachment.id],
      }));
      refreshViews();
    } catch (cause) {
      const message =
        cause instanceof ApiError
          ? cause.code === serverErrorCodes.FILE_TOO_LARGE
            ? '文件超过 20MB 上限。'
            : cause.code === serverErrorCodes.STORAGE_NOT_CONFIGURED
              ? '对象存储未配置，当前环境不支持上传。'
              : cause.code === serverErrorCodes.VERSION_CONFLICT
                ? `${entityLabel}已被他人更新，请刷新后重新上传。`
                : cause.message
          : '上传未完成，请重试。';
      setError(message);
    } finally {
      actionLock.current = false;
      setBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }
  async function onDownload(input: { id: string; name: string }): Promise<void> {
    setError(null);
    try {
      const { blob, name } = await download.mutateAsync(input);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = name;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : '下载未完成，请重试。');
    }
  }
  /**
   * Body images use `aiflow-attachment:<id>` inside an image node, so
   * copying the exact Markdown is what turns an upload into an inline image.
   */
  async function copyInlineReference(item: { id: string; originalName: string }): Promise<void> {
    try {
      await copyText(`![${item.originalName}](aiflow-attachment:${item.id})`);
      setCopiedId(item.id);
    } catch {
      setCopiedId(null);
      setError('复制失败，请手动复制引用格式：![文件名](aiflow-attachment:附件ID)。');
    }
  }
  async function onPreview(item: {
    id: string;
    originalName: string;
    mimeType: string;
  }): Promise<void> {
    setError(null);
    setPreviewBusy(true);
    try {
      const url = await fetchAttachmentObjectUrl(
        tenantId,
        projectId,
        item.id,
        new AbortController().signal,
      );
      setPreview({ url, name: item.originalName, mime: item.mimeType });
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : '预览未完成，请稍后重试。');
    } finally {
      setPreviewBusy(false);
    }
  }
  async function onRemove(): Promise<void> {
    if (!removeTarget || disabled || actionLock.current) return;
    actionLock.current = true;
    setBusy(true);
    setError(null);
    const removedId = query.data?.items.find(
      (item) => item.referenceId === removeTarget.referenceId,
    )?.id;
    try {
      await remove.mutateAsync(removeTarget);
      if (removedId)
        setMountChanges((previous) => ({
          added: previous.added.filter((id) => id !== removedId),
          removed: [...previous.removed, removedId],
        }));
      setRemoveTarget(null);
      refreshViews();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : '移除附件未完成，请重试。');
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  }
  const items = (query.data?.items ?? []).filter(
    (item) => item.referenceType === 'mount' && !mountChanges.removed.includes(item.id),
  );
  const tableLayout = documentType === 'task';
  const compactRequirement = documentType === 'requirement' && variant === 'section';
  const actionIcons = iconActions || compactRequirement;
  const defaultRemoveLabel = iconActions ? '移除' : '移除挂载';
  const sectionClassName = compactRequirement
    ? 'gap-3 rounded-none border-b bg-transparent py-0 ring-0'
    : 'gap-3 rounded-none border-b bg-transparent py-0 pb-4 ring-0';
  function fileCell(item: DocumentAttachment) {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {!tableLayout && item.mimeType.startsWith('image/') && (
          <AttachmentThumb
            attachmentId={item.id}
            name={item.originalName}
            onOpen={() => void onPreview(item)}
          />
        )}
        <FileLink
          className="min-w-0 flex-1 bg-transparent px-0 hover:bg-transparent"
          href={paths.attachment(tenantId, projectId, item.id, item.originalName)}
          name={item.originalName}
        />
      </div>
    );
  }
  function actionsCell(item: DocumentAttachment) {
    return (
      <span className="flex shrink-0 gap-1">
        {!actionIcons && item.mimeType.startsWith('image/') && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`复制 ${item.originalName} 的正文引用`}
            onClick={() => void copyInlineReference(item)}
          >
            {copiedId === item.id ? <Check /> : <Copy />}
            {copiedId === item.id ? '已复制' : '复制引用'}
          </Button>
        )}
        {!compactRequirement &&
          (item.mimeType.startsWith('image/') || item.mimeType === 'application/pdf') && (
            <AttachmentAction
              label="预览"
              iconOnly={actionIcons}
              aria-label={`预览 ${item.originalName}`}
              disabled={previewBusy}
              onClick={() => void onPreview(item)}
            >
              <Eye />
            </AttachmentAction>
          )}
        <AttachmentAction
          label="下载"
          iconOnly={actionIcons}
          aria-label={`下载 ${item.originalName}`}
          disabled={download.isPending}
          onClick={() => void onDownload({ id: item.id, name: item.originalName })}
        >
          <Download />
        </AttachmentAction>
        <AttachmentAction
          label={compactRequirement ? '删除' : defaultRemoveLabel}
          iconOnly={actionIcons}
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
          aria-label={
            compactRequirement ? `删除 ${item.originalName}` : `移除 ${item.originalName} 的挂载`
          }
          disabled={disabled || busy}
          onClick={() => {
            setError(null);
            setRemoveTarget({ ...item, version });
          }}
        >
          <Trash2 />
        </AttachmentAction>
      </span>
    );
  }
  const columns: ColumnDef<DocumentAttachment>[] = [
    { id: 'name', header: '文件名', size: 320, accessorFn: fileCell, cell: DataTableValue },
    {
      id: 'size',
      header: '大小',
      size: 96,
      accessorFn: (item) => (
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatSize(item.sizeBytes)}
        </span>
      ),
      cell: DataTableValue,
    },
    {
      id: 'actions',
      header: '操作',
      size: iconActions ? 128 : 288,
      accessorFn: actionsCell,
      cell: DataTableValue,
    },
  ];
  let removeMessage: string | null = null;
  if (removeTarget) {
    removeMessage = compactRequirement
      ? `从本${entityLabel}删除附件 ${removeTarget.originalName}？其他位置对该文件的引用不受影响。`
      : `从本${entityLabel}移除 ${removeTarget.originalName}？其他正文引用仍会保留；没有引用的文件将自动清理。`;
  }
  return (
    <Card className={variant === 'section' ? sectionClassName : undefined}>
      <CardHeader className={variant === 'section' ? 'px-0' : undefined}>
        <div
          className={`flex flex-wrap justify-between gap-3 ${tableLayout || compactRequirement ? 'items-center' : 'items-start'}`}
        >
          <div className="min-w-0">
            {!compactRequirement && (
              <CardTitle className={variant === 'section' ? 'text-sm font-bold' : undefined}>
                附件
              </CardTitle>
            )}
            {!hideHints && (
              <CardDescription>
                {compactRequirement ? (
                  '单个文件不超过 20MB。'
                ) : (
                  <>
                    单个文件不超过 20MB；上传后立即挂载到本{entityLabel}
                    。图片可「复制引用」后粘贴到描述中，保存即内嵌显示。
                  </>
                )}
              </CardDescription>
            )}
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={disabled || busy || !query.isSuccess}
            onClick={() => fileInput.current?.click()}
          >
            {upload.isPending ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Paperclip data-icon="inline-start" />
            )}
            上传附件
          </Button>
          <input
            ref={fileInput}
            type="file"
            className="sr-only"
            aria-label="选择要上传的文件"
            accept={ATTACHMENT_ACCEPT}
            disabled={disabled || busy || !query.isSuccess}
            onChange={(event) => void onPick(event.target.files)}
          />
        </div>
      </CardHeader>
      <CardContent
        className={variant === 'section' ? 'flex flex-col gap-3 px-0' : 'flex flex-col gap-3'}
      >
        {syncWarning && (
          <>
            <FeedbackDialog
              type="warning"
              title="附件已保存，界面未同步"
              message="请重新同步附件列表；不会重复上传。"
              eventKey={syncWarning}
            />
            <Button type="button" variant="secondary" size="sm" onClick={refreshViews}>
              重新同步
            </Button>
          </>
        )}
        <FeedbackDialog message={error} onClose={() => setError(null)} />
        {query.isError && (
          <>
            {!syncWarning && (
              <FeedbackDialog
                title="附件加载失败"
                message="尚未确认完整附件列表，暂时无法上传，请重新加载。"
                eventKey={query.error}
              />
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              重新加载附件
            </Button>
          </>
        )}
        {tableLayout ? (
          (query.isPending || query.isSuccess || items.length > 0) && (
            <DataTable
              label="附件列表"
              showHeading={false}
              showFooter={false}
              columns={columns}
              data={items}
              isLoading={query.isPending}
              getRowId={(item) => item.referenceId}
              resetKey={documentId}
              growColumnId="name"
              stickyLastColumn
              maxVisibleRows={6}
              emptyState="还没有附件"
            />
          )
        ) : (
          <>
            {query.isPending && (
              <p
                role="status"
                aria-label="正在加载附件"
                className="py-2 text-sm text-muted-foreground"
              >
                正在加载附件…
              </p>
            )}
            {items.length > 0 && (
              <ul className="flex list-none flex-col divide-y divide-border p-0">
                {items.map((item) => (
                  <li
                    key={item.referenceId}
                    className="flex flex-wrap items-center gap-3 py-2.5 text-sm"
                  >
                    {fileCell(item)}
                    {!compactRequirement && <Badge variant="outline">普通附件</Badge>}
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      {formatSize(item.sizeBytes)}
                    </span>
                    {actionsCell(item)}
                  </li>
                ))}
              </ul>
            )}
            {query.isSuccess && !items.length && <EmptyState icon={Paperclip} title="还没有附件" />}
          </>
        )}
      </CardContent>
      <FeedbackDialog
        type="confirm"
        title={compactRequirement ? '删除附件' : '移除附件挂载'}
        confirmLabel={compactRequirement ? '删除' : undefined}
        message={removeMessage}
        destructive
        pending={remove.isPending}
        confirmLabel="确认移除"
        cancelLabel="返回"
        onClose={() => setRemoveTarget(null)}
        onConfirm={disabled ? undefined : () => void onRemove()}
      />
      <Dialog
        open={preview !== null}
        onOpenChange={(open) => {
          if (!open) setPreview(null);
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>预览 {preview?.name}</DialogTitle>
            <DialogDescription>
              {preview?.mime === 'application/pdf'
                ? 'PDF 由浏览器内建阅读器渲染；内容通过鉴权接口取回。'
                : '内容通过鉴权接口取回，不使用七牛签名地址。'}
            </DialogDescription>
          </DialogHeader>
          {preview?.mime === 'application/pdf' ? (
            <iframe
              src={preview.url}
              title={preview.name}
              className="h-[60vh] w-full rounded-lg border border-border"
            />
          ) : (
            <img
              src={preview?.url}
              alt={preview?.name}
              className="max-h-[60vh] w-full rounded-lg object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
