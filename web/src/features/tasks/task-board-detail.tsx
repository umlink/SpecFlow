import { lazy, Suspense, useState } from 'react';
import { useBlocker } from 'react-router';
import { Maximize, Minimize } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogHeader,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
const TaskDetailContent = lazy(() =>
  import('./task-detail-page').then((mod) => ({ default: mod.TaskDetailContent })),
);
export function BoardTaskDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const [full, setFull] = useState(false);
  const [dirty, setDirty] = useState(false);
  const blocker = useBlocker(dirty);
  return (
    <>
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
          finalFocus={false}
          className={cn(
            'sm:max-w-[min(960px,90vw)]',
            full ? 'h-[calc(100dvh-2rem)] sm:max-w-[calc(100vw-2rem)]' : 'max-h-[85vh]',
          )}
        >
          <DialogHeader>
            <div className="flex items-center justify-between gap-3 pr-6">
              <DialogTitle>任务详情</DialogTitle>
              <Button type="button" variant="ghost" size="sm" onClick={() => setFull(!full)}>
                {full ? (
                  <Minimize data-icon="inline-start" />
                ) : (
                  <Maximize data-icon="inline-start" />
                )}
                {full ? '退出全屏' : '全屏查看'}
              </Button>
            </div>
            <DialogDescription>
              关闭后返回原看板位置；编辑与状态规则和完整详情一致。
            </DialogDescription>
          </DialogHeader>
          <Suspense fallback={<Skeleton className="h-64 w-full" />}>
            <TaskDetailContent taskId={id} onDirtyChange={setDirty} />
          </Suspense>
        </DialogContent>
      </Dialog>
      <Dialog
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => {
          if (!open && blocker.state === 'blocked') blocker.reset();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>放弃未保存的编辑？</DialogTitle>
            <DialogDescription>
              标题、描述、排期或评论有未保存输入，关闭会丢失本次编辑。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (blocker.state === 'blocked') blocker.reset();
              }}
            >
              继续编辑
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (blocker.state === 'blocked') blocker.proceed();
              }}
            >
              放弃并关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
