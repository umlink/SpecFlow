import { FeedbackDialog } from '@/components/common/error-dialog';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { downloadExport } from '@/features/exports/api';
import type { TestCaseListQuery } from './schemas';

function errorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return '导出未完成，请稍后重试。';
  if (error.status === 403) return '当前角色无权导出测试用例。';
  if (error.code === serverErrorCodes.EXPORT_TOO_LARGE)
    return '导出数据超过大小限制，请缩小筛选范围后重试。';
  return error.message;
}

export function TestCaseExportMenu({
  tenantId,
  projectId,
  filters,
  disabled,
}: {
  tenantId: string;
  projectId: string;
  filters: Omit<TestCaseListQuery, 'cursor' | 'limit' | 'requirementId'> & {
    requirementId: string;
  };
  disabled: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const scope = `${tenantId}:${projectId}:${filters.requirementId ?? ''}`;
  useEffect(() => () => controller.current?.abort(), [scope]);
  function download(format: 'xlsx' | 'xmind') {
    setPending(true);
    setError(null);
    const request = new AbortController();
    controller.current = request;
    void downloadExport(
      tenantId,
      projectId,
      { kind: 'test-cases', format, filters },
      request.signal,
    )
      .catch((cause: unknown) => {
        if (!request.signal.aborted) setError(errorMessage(cause));
      })
      .finally(() => setPending(false));
  }
  return (
    <div className="flex items-center gap-2">
      <DropdownMenu>
        <Tooltip disabled={Boolean(filters.requirementId)}>
          <TooltipTrigger
            render={
              <span className="inline-flex" tabIndex={filters.requirementId ? undefined : 0} />
            }
          >
            <DropdownMenuTrigger
              disabled={disabled || pending}
              render={
                <Button type="button" size="sm" variant="secondary">
                  {pending ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <Download data-icon="inline-start" />
                  )}
                  导出
                  <ChevronDown data-icon="inline-end" />
                </Button>
              }
            />
          </TooltipTrigger>
          <TooltipContent>请先选择需求再导出</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => download('xlsx')}>Excel</DropdownMenuItem>
          <DropdownMenuItem onClick={() => download('xmind')}>XMind</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {error && <FeedbackDialog message={error} />}
    </div>
  );
}
