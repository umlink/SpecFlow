import { FeedbackDialog } from '@/components/common/error-dialog';
import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { ApiError } from '@/lib/api/client';
import { downloadExport } from './api';
import type { ExportSelection } from './api';

function exportFailure(error: unknown): string {
  if (!(error instanceof ApiError)) return '导出未完成，请稍后重试。';
  if (error.status === 403) return '当前角色无权导出该内容。';
  if (error.code === serverErrorCodes.EXPORT_TOO_LARGE)
    return '导出数据超过大小限制，请缩小筛选范围后重试。';
  return error.message;
}

/** Exports all matches using the filters captured when clicked, across list pages. */
export function ExportExcelButton(
  props: {
    tenantId: string;
    projectId: string;
    label: string;
    tooltip?: string;
    disabled?: boolean;
  } & ExportSelection,
) {
  const { tenantId, projectId, kind, label, tooltip, disabled = false } = props;
  const scope = `${tenantId}/${projectId}/${kind}`;
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ scope: string; text: string } | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), [scope]);
  const button = (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      aria-label={tooltip ? `${tooltip} ${label}` : undefined}
      disabled={pending || disabled}
      onClick={() => {
        setPending(true);
        setMessage(null);
        const request = new AbortController();
        controller.current = request;
        void downloadExport(tenantId, projectId, props, request.signal)
          .catch((error: unknown) => {
            if (request.signal.aborted) return;
            setMessage({
              scope,
              text: exportFailure(error),
            });
          })
          .finally(() => setPending(false));
      }}
    >
      {pending ? <Spinner /> : <Download data-icon="inline-start" />}
      {label}
    </Button>
  );
  return (
    <div className="flex items-center gap-2">
      {tooltip ? (
        <Tooltip>
          <TooltipTrigger render={button} />
          <TooltipContent role="tooltip">{tooltip}</TooltipContent>
        </Tooltip>
      ) : (
        button
      )}
      {message?.scope === scope && (
        <FeedbackDialog
          title="导出未完成"
          message={message.text}
          onClose={() => setMessage(null)}
        />
      )}
    </div>
  );
}
