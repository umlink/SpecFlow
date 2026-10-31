import { useBlocker, useBeforeUnload } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';

/** One blocker per editor surface; the board owns its own dialog blocker. */
export function UnsavedNavigation({
  dirty,
  description = '正文、排期或评论还有未保存输入，离开会丢失本次编辑。',
}: {
  dirty: boolean;
  description?: string;
}) {
  const blocker = useBlocker(dirty);
  useBeforeUnload((event) => {
    if (dirty) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  return (
    <Dialog
      open={blocker.state === 'blocked'}
      onOpenChange={(open) => {
        if (!open && blocker.state === 'blocked') blocker.reset();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>放弃未保存的修改？</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => blocker.state === 'blocked' && blocker.reset()}>
            继续编辑
          </Button>
          <Button
            variant="destructive"
            onClick={() => blocker.state === 'blocked' && blocker.proceed()}
          >
            放弃并离开
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
