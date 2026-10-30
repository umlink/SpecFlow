import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { ApiError } from '@/lib/api/client';
import { downloadExport } from './api';
import type { ExportKind, ExportRange } from './api';

/** Exports the whole project as Excel; the server enforces who may export what. */
export function ExportExcelButton({
  tenantId,
  projectId,
  kind,
  label,
  range,
}: {
  tenantId: string;
  projectId: string;
  kind: ExportKind;
  label: string;
  range?: ExportRange;
}) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() => {
          setPending(true);
          setMessage(null);
          void downloadExport(tenantId, projectId, kind, range)
            .catch((error: unknown) => {
              setMessage(
                error instanceof ApiError
                  ? error.status === 403
                    ? '当前角色无权导出该内容。'
                    : error.message
                  : '导出未完成，请稍后重试。',
              );
            })
            .finally(() => setPending(false));
        }}
      >
        {pending ? <Spinner /> : <Download data-icon="inline-start" />}
        {label}
      </Button>
      {message && (
        <span role="status" className="text-xs text-destructive">
          {message}
        </span>
      )}
    </div>
  );
}
