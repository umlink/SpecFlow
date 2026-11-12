import { InlineImage, inlineAttachmentId, useAttachmentImageUrl } from './attachment-image';
import { imageWidthFromTitle } from './markdown-image-size';

const VIDEO_PATTERN = /\.(mp4|webm|mov|m4v)$/i;

/** Video attachments ride the same image node; the file extension decides. */
function InlineVideo({ attachmentId, alt }: { attachmentId: string; alt?: string }) {
  const { url, loading, failed } = useAttachmentImageUrl(attachmentId);
  if (loading) {
    return (
      <span
        role="status"
        aria-label={`正在加载 ${alt ?? '内嵌视频'}`}
        className="inline-block h-32 w-48 animate-pulse rounded-md bg-muted align-middle"
      />
    );
  }
  if (failed || !url) {
    return (
      <span className="text-xs text-muted-foreground">
        （内嵌视频无法加载{failed ? '或已无权访问' : ''}）
      </span>
    );
  }
  return (
    <video
      src={url}
      controls
      preload="metadata"
      className="max-h-96 max-w-full rounded-lg border border-border"
    >
      {/* Blob content has no caption asset; an empty track satisfies the a11y contract. */}
      <track kind="captions" />
    </video>
  );
}

export function InlineMedia({ src, alt, title }: { src?: string; alt?: string; title?: string }) {
  const attachmentId = inlineAttachmentId(src);
  if (attachmentId && VIDEO_PATTERN.test((alt ?? '').trim())) {
    return <InlineVideo attachmentId={attachmentId} alt={alt} />;
  }
  return <InlineImage src={src} alt={alt} width={imageWidthFromTitle(title)} />;
}
