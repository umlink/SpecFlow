import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/common/option-dropdown';

export const DEFAULT_TABLE_PAGE_SIZES = [10, 20, 30, 40, 50, 100] as const;

export interface DataTablePaginationOptions {
  pageSize: number;
  pageSizeOptions?: readonly number[];
  hasNextPage: boolean;
  canReset: boolean;
  isLoading?: boolean;
  onPageSizeChange: (pageSize: number) => void;
  onNextPage: () => void;
  onReset: () => void;
}

export function DataTablePagination({
  pagination,
  loadedCount,
  totalCount,
  label,
  showPageSizeSelector = true,
}: {
  pagination: DataTablePaginationOptions;
  loadedCount: number;
  totalCount: number;
  label: string;
  showPageSizeSelector?: boolean;
}) {
  const sizes = pagination.pageSizeOptions ?? DEFAULT_TABLE_PAGE_SIZES;
  return (
    <>
      <p aria-live="polite">
        本页 {loadedCount} 项 · 共 {totalCount} 项
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {showPageSizeSelector && (
          <Select
            items={sizes.map((size) => ({ value: String(size), label: `每页 ${size} 项` }))}
            value={String(pagination.pageSize)}
            disabled={pagination.isLoading}
            onValueChange={(value) => {
              const size = sizes.find((option) => String(option) === value);
              if (size !== undefined && size !== pagination.pageSize)
                pagination.onPageSizeChange(size);
            }}
          >
            <SelectTrigger aria-label={`${label}每页数量`} className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sizes.map((size) => (
                <SelectItem key={size} value={String(size)}>
                  每页 {size} 项
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!pagination.canReset || pagination.isLoading}
          onClick={pagination.onReset}
        >
          返回首屏
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!pagination.hasNextPage || pagination.isLoading}
          onClick={pagination.onNextPage}
        >
          下一页
          <ArrowRight data-icon="inline-end" />
        </Button>
      </div>
    </>
  );
}
