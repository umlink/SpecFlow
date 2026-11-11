import type { RichDocument } from '@/lib/rich-text';
import RichDocumentPreview from './rich-document-preview';

/** All read paths use the same TipTap schema/view; stored Markdown is never rewritten. */
export function MarkdownPreview({
  source,
  document,
  headingPrefix,
}: {
  source: string;
  document?: RichDocument | null;
  headingPrefix?: string;
}) {
  return <RichDocumentPreview source={source} document={document} headingPrefix={headingPrefix} />;
}
