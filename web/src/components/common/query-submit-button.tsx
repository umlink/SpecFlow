import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';

export function QuerySubmitButton({
  pending,
  label = '查询',
}: {
  pending: boolean;
  label?: '查询' | '搜索';
}) {
  return (
    <Button type="submit" size="sm" busy={pending}>
      {pending ? (
        <Spinner data-icon="inline-start" className="size-3.5" aria-hidden="true" />
      ) : (
        <Search data-icon="inline-start" aria-hidden="true" />
      )}
      {label}
    </Button>
  );
}
