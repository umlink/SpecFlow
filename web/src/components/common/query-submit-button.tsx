import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function QuerySubmitButton({
  pending,
  label = '查询',
}: {
  pending: boolean;
  label?: '查询' | '搜索';
}) {
  return (
    <Button type="submit" size="sm" busy={pending} busyLabel={`${label}中…`}>
      <Search aria-hidden="true" />
      {label}
    </Button>
  );
}
