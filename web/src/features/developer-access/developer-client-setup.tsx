import { MarkdownPreview } from '@/components/business/markdown-preview';
import { specflowSetupMarkdown } from './specflow-setup';
import { guideContext } from './guide-template';

export function DeveloperClientSetup({ tenantId }: { tenantId: string }) {
  return <MarkdownPreview source={specflowSetupMarkdown(guideContext(tenantId))} />;
}
