import { FileLink } from './file-link';
import { FeedbackDialog } from '@/components/common/error-dialog';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';

export type AttachmentImageLoader = (attachmentId: string) => Promise<string>;
type AttachmentMedia = {
  tenantId: string;
  projectId: string;
  loader: AttachmentImageLoader;
  fileHref?: (id: string, name: string) => string;
  reportImageError: (attachmentId: string, error: unknown) => void;
};
const AttachmentMediaContext = createContext<AttachmentMedia | null>(null);

/**
 * Feature modules supply the loader (permission-checked content fetch); this
 * layer only knows how to turn an attachment id into a displayable object URL.
 * Object URLs live as long as the query cache entry: bytes are immutable and
 * the number of viewed attachments stays small in a session.
 */
export function AttachmentMediaProvider({
  tenantId,
  projectId,
  loader,
  fileHref,
  children,
}: {
  tenantId: string;
  projectId: string;
  loader: AttachmentImageLoader;
  fileHref?: (id: string, name: string) => string;
  children: ReactNode;
}) {
  const [failures, setFailures] = useState(() => new Map<string, unknown>());
  const scope = `${tenantId}:${projectId}:`;
  const reportImageError = useCallback(
    (attachmentId: string, error: unknown) => {
      const key = `${scope}${attachmentId}`;
      setFailures((previous) => {
        if (previous.has(key) && Object.is(previous.get(key), error)) return previous;
        return new Map(previous).set(key, error);
      });
    },
    [scope],
  );
  const value = useMemo(
    () => ({ tenantId, projectId, loader, fileHref, reportImageError }),
    [tenantId, projectId, loader, fileHref, reportImageError],
  );
  return (
    <AttachmentMediaContext.Provider value={value}>
      {children}
      {Array.from(failures, ([key, error]) =>
        key.startsWith(scope) ? (
          <FeedbackDialog
            key={key}
            title="图片加载未完成"
            message="内嵌图片无法加载或已无权访问。"
            eventKey={error}
          />
        ) : null,
      )}
    </AttachmentMediaContext.Provider>
  );
}

function useAttachmentMedia(): AttachmentMedia | null {
  return useContext(AttachmentMediaContext);
}

const ATTACHMENT_SCHEME = 'aiflow-attachment:';
export function inlineAttachmentId(src: string | undefined): string | null {
  if (!src || !src.toLowerCase().startsWith(ATTACHMENT_SCHEME)) return null;
  const id = src.slice(ATTACHMENT_SCHEME.length);
  return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

export function useAttachmentImageUrl(attachmentId: string | null): {
  url: string | null;
  loading: boolean;
  failed: boolean;
  error: unknown;
} {
  const media = useAttachmentMedia();
  const query = useQuery({
    queryKey: ['attachment-image', media?.projectId ?? null, attachmentId],
    queryFn: () => media!.loader(attachmentId!),
    enabled: Boolean(media && attachmentId),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 30 * 60 * 1000,
    retry: false,
  });
  if (!media || !attachmentId) return { url: null, loading: false, failed: false, error: null };
  return {
    url: query.data ?? null,
    loading: query.isPending,
    failed: query.isError,
    error: query.error,
  };
}

/** Body images stay placeholders without a provider; external URLs never load. */
export function InlineImage({
  src,
  alt,
  width,
  preview = true,
}: {
  src?: string;
  alt?: string;
  width?: number;
  preview?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const media = useAttachmentMedia();
  const attachmentId = inlineAttachmentId(src);
  const { url, loading, failed, error } = useAttachmentImageUrl(attachmentId);
  const reportImageError = media?.reportImageError;
  useEffect(() => {
    if (failed && attachmentId) reportImageError?.(attachmentId, error);
  }, [failed, attachmentId, error, reportImageError]);
  if (!attachmentId || !media) {
    return <span className="text-xs text-muted-foreground">（正文图片暂不可用）</span>;
  }
  if (loading) {
    return (
      <span
        role="status"
        aria-label={`正在加载 ${alt ?? '内嵌图片'}`}
        className="inline-block h-20 w-28 animate-pulse rounded-md bg-muted align-middle"
      />
    );
  }
  if (failed) return null;
  if (!url) {
    return <span className="text-xs text-muted-foreground">（内嵌图片无法加载）</span>;
  }
  // Width is the only adjustable dimension; height follows the intrinsic ratio.
  const image = (
    <img
      src={url}
      alt={alt ?? '内嵌图片'}
      draggable={false}
      style={{ width, height: 'auto' }}
      className="max-w-full"
    />
  );
  if (!preview) return image;
  return (
    <>
      <button
        type="button"
        aria-label={`预览图片 ${alt ?? '内嵌图片'}`}
        onClick={() => setOpen(true)}
        className="inline-flex max-w-full cursor-zoom-in rounded-lg align-middle focus-visible:outline-2 focus-visible:outline-primary"
      >
        {image}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[92vw] sm:max-w-[92vw]">
          <DialogHeader>
            <DialogTitle>{alt ?? '图片预览'}</DialogTitle>
            <DialogDescription className="sr-only">
              正文图片独立预览，可按 Escape 关闭。
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 items-center justify-center overflow-auto">
            <img
              src={url}
              alt={alt ?? '内嵌图片'}
              className="max-h-[75vh] max-w-full object-contain"
            />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Small clickable thumbnail fed by the same cached loader. */
export function AttachmentThumb({
  attachmentId,
  name,
  onOpen,
}: {
  attachmentId: string;
  name: string;
  onOpen: () => void;
}) {
  const { url, loading, failed } = useAttachmentImageUrl(attachmentId);
  if (failed) return null;
  if (loading || !url) {
    return (
      <span
        role="status"
        aria-label={`正在加载 ${name} 的缩略图`}
        className="block size-10 shrink-0 animate-pulse rounded-md bg-muted"
      />
    );
  }
  return (
    <button
      type="button"
      className="block size-10 shrink-0 overflow-hidden rounded-md border border-border"
      aria-label={`放大查看 ${name}`}
      onClick={onOpen}
    >
      <img src={url} alt={name} className="size-full object-cover" />
    </button>
  );
}

/** Body files use a scoped application link so new tabs authenticate independently. */
export function InlineFileLink({
  href,
  name,
  children,
}: {
  href: string;
  name: string;
  children: ReactNode;
}) {
  const media = useAttachmentMedia();
  const id = inlineAttachmentId(href);
  if (!id || !media?.fileHref)
    return <span className="text-muted-foreground">{children}（文件暂不可用）</span>;
  return (
    <FileLink href={media.fileHref(id, name)} name={name}>
      {children}
    </FileLink>
  );
}
