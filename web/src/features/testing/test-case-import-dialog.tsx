import { FeedbackDialog } from '@/components/common/error-dialog';
import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, FileUp, Upload } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';
import { Spinner } from '@/components/ui/spinner';
import { ApiError, isWriteOutcomeUnknown } from '@/lib/api/client';
import { testingScope } from './queries';
import { downloadTestCaseImportTemplate, importTestCases } from './test-case-import-api';
import type { TestCaseImportFormat, TestCaseImportResult } from './test-case-import-schemas';

const maxSize = 5 * 1024 * 1024;
const extension: Record<TestCaseImportFormat, string> = { xlsx: '.xlsx', xmind: '.xmind' };
const formatLabels: Record<TestCaseImportFormat, string> = {
  xlsx: 'Excel（.xlsx）',
  xmind: 'XMind（.xmind）',
};

function failureMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return '导入未完成，请检查网络后重试。';
  if (error.status === 413) return '上传文件不能超过 5 MiB。';
  return error.message;
}

export function TestCaseImportDialog({
  tenantId,
  projectId,
  requirementId,
  canImport,
  open,
  onOpenChange,
}: {
  tenantId: string;
  projectId: string;
  requirementId: string | undefined;
  canImport: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const client = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const idempotency = useRef<{
    key: string;
    scope: string;
    file: File;
    format: TestCaseImportFormat;
  } | null>(null);
  const [format, setFormat] = useState<TestCaseImportFormat>('xlsx');
  const [file, setFile] = useState<File | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [result, setResult] = useState<TestCaseImportResult | null>(null);
  const [templatePending, setTemplatePending] = useState<TestCaseImportFormat | null>(null);
  const scope = `${tenantId}:${projectId}:${requirementId ?? ''}`;
  function selectFile(next: File | undefined) {
    if (inputLocked) return;
    setError(null);
    setLocalError(null);
    setResult(null);
    idempotency.current = null;
    if (!next) {
      setFile(null);
      return;
    }
    if (next.size > maxSize) {
      setFile(null);
      setLocalError('上传文件不能超过 5 MiB。');
      return;
    }
    if (!next.name.toLowerCase().endsWith(extension[format])) {
      setFile(null);
      setLocalError(`当前格式请选择 ${extension[format]} 文件。`);
      return;
    }
    setFile(next);
  }
  const mutation = useMutation({
    mutationFn: () => {
      if (!canImport || !requirementId || !file) throw new Error('请先选择导入文件。');
      const current = idempotency.current;
      const intent =
        current && current.scope === scope && current.file === file && current.format === format
          ? current
          : { key: crypto.randomUUID(), scope, file, format };
      idempotency.current = intent;
      return importTestCases(tenantId, projectId, requirementId, format, file, intent.key);
    },
    onSuccess: (data) => {
      idempotency.current = null;
      setUncertain(false);
      setError(null);
      setResult(data);
      void client.invalidateQueries({ queryKey: testingScope(tenantId, projectId) });
    },
    onError: (cause) => {
      const unknown = uncertain || isWriteOutcomeUnknown(cause);
      setUncertain(unknown);
      if (!unknown) idempotency.current = null;
      setError(
        unknown
          ? '导入请求已发送。请使用原文件和请求标识核对本次导入统计。'
          : failureMessage(cause),
      );
    },
  });
  const inputLocked = !canImport || mutation.isPending || uncertain;
  function close() {
    if (mutation.isPending) return;
    onOpenChange(false);
  }
  function changeFormat(value: string | null) {
    if (inputLocked) return;
    if (value !== 'xlsx' && value !== 'xmind') return;
    setFormat(value);
    setFile(null);
    setError(null);
    setLocalError(null);
    setResult(null);
    idempotency.current = null;
  }
  function downloadTemplate(value: TestCaseImportFormat) {
    if (!requirementId) return;
    setTemplatePending(value);
    setError(null);
    setLocalError(null);
    void downloadTestCaseImportTemplate(tenantId, projectId, requirementId, value)
      .catch((cause: unknown) => setError(failureMessage(cause)))
      .finally(() => setTemplatePending(null));
  }
  return (
    <Dialog
      open={open}
      disablePointerDismissal
      onOpenChange={(next, details) => {
        if (!next && details.reason === 'escape-key') return;
        if (next) onOpenChange(true);
        else close();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>导入测试用例</DialogTitle>
          <DialogDescription>
            将新增到当前需求并分配新编码，默认有效且待执行；不会覆盖已有用例或沿用导出状态。业务模块必须与该需求现有模块名称完全一致。
          </DialogDescription>
        </DialogHeader>
        {!requirementId ? (
          <Alert variant="destructive">
            <AlertTitle>请先选择需求</AlertTitle>
            <AlertDescription>选择具体需求后才能导入测试用例。</AlertDescription>
          </Alert>
        ) : (
          <div className="flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor="test-case-import-format">导入格式</FieldLabel>
              <Select value={format} onValueChange={changeFormat} disabled={inputLocked}>
                <SelectTrigger
                  id="test-case-import-format"
                  className="w-full"
                  aria-label="导入格式"
                >
                  <SelectValue>{formatLabels[format]}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="xlsx">Excel（.xlsx）</SelectItem>
                  <SelectItem value="xmind">XMind（.xmind）</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <div className="flex flex-wrap gap-2">
              {(['xlsx', 'xmind'] as const).map((value) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={templatePending !== null || inputLocked}
                  onClick={() => downloadTemplate(value)}
                >
                  {templatePending === value ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <Download data-icon="inline-start" />
                  )}
                  下载 {value === 'xlsx' ? 'Excel' : 'XMind'} 模板
                </Button>
              ))}
            </div>
            <div
              role="button"
              tabIndex={0}
              aria-label="选择导入文件"
              aria-disabled={inputLocked}
              className={`flex min-h-36 flex-col items-center justify-center rounded-lg border border-dashed p-5 text-center outline-none transition-colors focus-visible:control-focus ${inputLocked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${dragging ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50'}`}
              onClick={() => {
                if (!inputLocked) fileInput.current?.click();
              }}
              onKeyDown={(event) => {
                if (inputLocked) return;
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  fileInput.current?.click();
                }
              }}
              onDragEnter={(event) => {
                event.preventDefault();
                if (!inputLocked) setDragging(true);
              }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={() => {
                if (!inputLocked) setDragging(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (inputLocked) return;
                setDragging(false);
                selectFile(event.dataTransfer.files[0]);
              }}
            >
              <FileUp className="mb-2 size-5 text-muted-foreground" />
              <p className="text-sm font-medium">点击选择或拖拽 {extension[format]} 文件到此处</p>
              <p className="mt-1 text-xs text-muted-foreground">单个文件最大 5 MiB</p>
              {file && <p className="mt-3 text-sm text-foreground">已选择：{file.name}</p>}
            </div>
            <input
              ref={fileInput}
              hidden
              type="file"
              accept={extension[format]}
              disabled={inputLocked}
              onChange={(event) => {
                selectFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            {localError && (
              <Alert variant="destructive">
                <AlertTitle>导入失败</AlertTitle>
                <AlertDescription>{localError}</AlertDescription>
              </Alert>
            )}
            {error && (
              <FeedbackDialog
                type={uncertain ? 'warning' : 'error'}
                title={uncertain ? '导入结果待核实' : '导入失败'}
                message={error}
                onClose={() => setError(null)}
              />
            )}
            {result && result.invalidCount === 0 && (
              <div aria-label="导入报告" className="text-sm text-muted-foreground">
                新增 {result.importedCount} 条，重复跳过 {result.duplicateCount} 条。
              </div>
            )}
            {result && result.invalidCount > 0 && (
              <FeedbackDialog
                type="warning"
                title="导入完成"
                eventKey={result}
                message={
                  <div className="space-y-2">
                    <p>
                      成功导入 {result.importedCount} 条，重复跳过 {result.duplicateCount}{' '}
                      条，校验失败 {result.invalidCount} 条。
                    </p>
                    {result.errors.length > 0 && (
                      <ul className="max-h-48 list-inside list-disc space-y-1 overflow-y-auto pr-1">
                        {result.errors.map((item, index) => (
                          <li key={`${item.row}:${item.title ?? ''}:${index}`}>
                            第 {item.row} 行{item.title ? `「${item.title}」` : ''}：{item.reason}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                }
              />
            )}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="secondary" disabled={mutation.isPending} onClick={close}>
            {result ? '完成' : uncertain ? '收起' : '取消'}
          </Button>
          <Button
            type="button"
            disabled={
              !canImport ||
              !requirementId ||
              !file ||
              mutation.isPending ||
              result !== null ||
              templatePending !== null
            }
            busy={mutation.isPending}
            busyLabel={uncertain ? '核对中…' : '导入中…'}
            onClick={() => {
              setError(null);
              setLocalError(null);
              setResult(null);
              mutation.mutate();
            }}
          >
            <Upload data-icon="inline-start" />
            {result ? '已导入' : uncertain ? '核对原导入结果' : '开始导入'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
