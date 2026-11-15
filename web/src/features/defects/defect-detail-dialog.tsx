import { lazy, Suspense, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { Maximize, Minimize, XIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogDescription,
} from '@/components/ui/dialog';
import { TaskNavigationSurface, UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { TaskDetailHeaderSlotsProvider } from '@/features/tasks/task-detail-header-slot';
import { withoutDefectDialog } from '@/lib/defect-navigation';
import { cn } from '@/lib/utils';

const DefectDetailContent = lazy(() =>
  import('./defect-detail-content').then((mod) => ({ default: mod.DefectDetailContent })),
);

function DefectDetailDialog({
  tenantId,
  projectId,
  defectId,
  onClose,
}: {
  tenantId: string;
  projectId: string;
  defectId: string;
  onClose: () => void;
}) {
  const [full, setFull] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [meta, setMeta] = useState<{ code: string; title: string } | null>(null);
  const [titleContainer, setTitleContainer] = useState<HTMLSpanElement | null>(null);
  const [controlsContainer, setControlsContainer] = useState<HTMLDivElement | null>(null);
  const [footerContainer, setFooterContainer] = useState<HTMLDivElement | null>(null);
  return (
    <TaskNavigationSurface>
      <UnsavedNavigation
        dirty={dirty}
        description="缺陷标题或正文还有未保存输入，离开会丢失本次编辑。"
      />
      <Dialog
        open
        onOpenChange={(open, details) => {
          if (!open && full && details.reason === 'escape-key') {
            setFull(false);
            return;
          }
          if (!open) onClose();
        }}
      >
        <DialogContent
          scrollable={false}
          showCloseButton={false}
          className={cn(
            'flex flex-col gap-0 overflow-hidden p-0',
            'sm:max-w-[min(960px,90vw)]',
            // Fixed height so switching sections never resizes the dialog.
            full ? 'h-[calc(100dvh-2rem)] sm:max-w-[calc(100vw-2rem)]' : 'h-[85vh]',
          )}
        >
          <TaskDetailHeaderSlotsProvider
            title={titleContainer}
            controls={controlsContainer}
            footer={footerContainer}
          >
            <DialogHeader className="flex flex-col gap-3 border-b p-4">
              <div className="flex flex-row items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  {/* 可访问名保持「缺陷详情」稳定；可见文本由正文经插槽渲染（标题点击编辑）。 */}
                  <DialogTitle
                    className="h-8 text-[18px] leading-8 font-semibold"
                    aria-label="缺陷详情"
                  >
                    <span
                      ref={setTitleContainer}
                      className="block min-w-0 empty:hidden"
                      data-slot="defect-detail-title"
                    />
                    {!meta && (
                      <span
                        aria-hidden="true"
                        className="inline-block h-6 w-64 max-w-full animate-pulse rounded-md bg-muted align-middle"
                      />
                    )}
                  </DialogTitle>
                  <DialogDescription className="mt-1 flex items-center gap-2">
                    {meta ? (
                      <span className="font-mono">{meta.code}</span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className="inline-block h-5 w-80 max-w-full animate-pulse rounded-md bg-muted"
                      />
                    )}
                  </DialogDescription>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={full ? '退出全屏' : '全屏查看'}
                    title={full ? '退出全屏' : '全屏查看'}
                    onClick={() => setFull(!full)}
                  >
                    {full ? <Minimize className="size-5" /> : <Maximize className="size-5" />}
                  </Button>
                  <DialogClose
                    data-defect-detail-navigation
                    render={<Button type="button" variant="ghost" size="icon" />}
                  >
                    <XIcon className="size-5" />
                    <span className="sr-only">关闭</span>
                  </DialogClose>
                </div>
              </div>
              <div
                ref={setControlsContainer}
                data-slot="defect-detail-header-controls"
                className="empty:hidden"
              />
            </DialogHeader>
            <ScrollArea className="flex-1" viewportClassName="p-4">
              {!z.uuid().safeParse(projectId).success || !z.uuid().safeParse(defectId).success ? (
                <p role="alert">缺陷地址无效，请从原页面重新打开。</p>
              ) : (
                <Suspense
                  fallback={
                    <div role="status" className="flex flex-col gap-5">
                      <div className="h-6 w-2/3 animate-pulse rounded-md bg-muted" />
                      <div className="h-48 animate-pulse rounded-xl bg-muted" />
                      <div className="h-64 animate-pulse rounded-xl bg-muted" />
                    </div>
                  }
                >
                  <DefectDetailContent
                    tenantId={tenantId}
                    projectId={projectId}
                    defectId={defectId}
                    onDirtyChange={setDirty}
                    onMetaChange={setMeta}
                  />
                </Suspense>
              )}
            </ScrollArea>
            <div
              ref={setFooterContainer}
              data-slot="defect-detail-footer"
              className="empty:hidden shrink-0 border-t bg-popover"
            />
          </TaskDetailHeaderSlotsProvider>
        </DialogContent>
      </Dialog>
    </TaskNavigationSurface>
  );
}

export function DefectDetailDialogHost() {
  const { tenantId = '', projectId: routeProjectId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const defectId = params.get('defectId');
  const projectId = params.get('defectProjectId') ?? routeProjectId;
  if (!defectId) return null;
  return (
    <DefectDetailDialog
      key={`${tenantId}:${projectId}:${defectId}`}
      tenantId={tenantId}
      projectId={projectId}
      defectId={defectId}
      onClose={() =>
        void navigate(withoutDefectDialog(location.pathname + location.search + location.hash), {
          replace: true,
        })
      }
    />
  );
}
