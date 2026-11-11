import { Link, useLocation } from 'react-router';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { paths } from '@/lib/paths';
export function BreakdownButton({
  tenantId,
  projectId,
  requirementId,
  primary = false,
}: {
  tenantId: string;
  projectId: string;
  requirementId: string;
  primary?: boolean;
}) {
  const location = useLocation();
  const query = new URLSearchParams({
    returnTo: location.pathname + location.search + location.hash,
  });
  return (
    <Button
      type="button"
      variant={primary ? 'default' : 'outline'}
      size="sm"
      nativeButton={false}
      role="link"
      render={
        <Link
          to={
            paths.requirementBreakdown(tenantId, projectId, requirementId) + '?' + query.toString()
          }
        />
      }
    >
      <Sparkles data-icon="inline-start" />
      AI 助手
    </Button>
  );
}
