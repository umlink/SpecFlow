import { Button } from '@/components/ui/button';
export function WorkbenchPageButtons({
  offset,
  total,
  onPage,
}: {
  offset: number;
  total: number;
  onPage: (offset: number) => void;
}) {
  if (!offset && total <= 5) return null;
  return (
    <div className="flex items-center gap-2">
      <Button
        size="sm"
        variant="ghost"
        disabled={!offset}
        onClick={() => onPage(Math.max(0, offset - 5))}
      >
        上一页
      </Button>
      <span>第 {Math.floor(offset / 5) + 1} 页</span>
      <Button
        size="sm"
        variant="ghost"
        disabled={offset + 5 >= total}
        onClick={() => onPage(offset + 5)}
      >
        下一页
      </Button>
    </div>
  );
}
