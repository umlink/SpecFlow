import { FeedbackDialog } from '@/components/common/error-dialog';
/* eslint-disable jsx-a11y/media-has-caption -- Uploaded media has no caption-track API; retain native playback controls. */
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { Download } from 'lucide-react';
import { FileIcon } from '@/components/business/file-icon';
import { Button } from '@/components/ui/button';
import { fetchAttachmentContent } from './api';

/** Each tab fetches fresh bytes through the existing authenticated content API. */
export function AttachmentPage() {
  const { tenantId = '', projectId = '', attachmentId = '' } = useParams();
  const [params] = useSearchParams();
  const name = params.get('name') || '附件';
  const [file, setFile] = useState<{ url: string; mime: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    void fetchAttachmentContent(tenantId, projectId, attachmentId, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setFile({ url, mime: blob.type.split(';')[0] ?? '' });
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : '附件打开失败，请重试。');
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [tenantId, projectId, attachmentId]);
  const previewable =
    file &&
    (file.mime === 'application/pdf' ||
      file.mime.startsWith('image/') ||
      file.mime.startsWith('text/') ||
      ['application/json', 'application/xml'].includes(file.mime));
  return (
    <main className="flex h-dvh flex-col bg-background">
      <header className="flex shrink-0 items-center gap-2 border-b px-5 py-3">
        <FileIcon name={name} />
        <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</h1>
        {file && (
          <Button
            render={<a href={file.url} download={name} aria-label="下载" />}
            nativeButton={false}
          >
            <Download />
            下载
          </Button>
        )}
      </header>
      {error ? (
        <FeedbackDialog title="附件打开失败" message={error} />
      ) : !file ? (
        <p role="status" className="p-5 text-sm text-muted-foreground">
          正在打开附件…
        </p>
      ) : previewable ? (
        <iframe sandbox="" title={name} src={file.url} className="min-h-0 w-full flex-1 border-0" />
      ) : file.mime.startsWith('video/') ? (
        <video controls src={file.url} className="min-h-0 flex-1" />
      ) : file.mime.startsWith('audio/') ? (
        <audio controls src={file.url} className="m-5" />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-5">
          <FileIcon name={name} className="size-12" />
          <p className="text-sm text-muted-foreground">此格式暂不支持浏览器预览，请下载后打开。</p>
          <Button
            render={<a href={file.url} download={name} aria-label="下载文件" />}
            nativeButton={false}
          >
            <Download />
            下载文件
          </Button>
        </div>
      )}
    </main>
  );
}
