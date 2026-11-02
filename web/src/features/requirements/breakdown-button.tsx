import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { paths } from '@/lib/paths';
import { aiAvailabilityQuery, featureAvailability } from '@/features/ai/availability';
import { aiUnavailableMessage } from '@/features/ai/availability-notice';

/** Entry point for the conversational breakdown page. */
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
  const availability = useQuery(aiAvailabilityQuery(tenantId));
  const feature = featureAvailability(availability.data, 'breakdown');
  const title = feature.available
    ? '通过对话拆解需求，人工确认后创建任务'
    : aiUnavailableMessage(feature.reason);
  return (
    <Button
      type="button"
      variant={primary ? 'default' : 'outline'}
      size="sm"
      disabled={!feature.available}
      title={title}
      render={<Link to={paths.requirementBreakdown(tenantId, projectId, requirementId)} />}
    >
      <Sparkles data-icon="inline-start" />
      AI 拆解
    </Button>
  );
}
