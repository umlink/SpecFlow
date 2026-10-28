import { fromMarkdown } from 'mdast-util-from-markdown';
import type { Nodes } from 'mdast';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';

export function inlineAttachmentIds(markdown: string): string[] {
  const root = fromMarkdown(markdown);
  const definitions = new Map<string, string>();
  const imageUrls: string[] = [];
  const imageLabels: string[] = [];
  const visit = (node: Nodes) => {
    if (node.type === 'definition' && !definitions.has(node.identifier))
      definitions.set(node.identifier, node.url);
    if (node.type === 'image') imageUrls.push(node.url);
    if (node.type === 'imageReference') imageLabels.push(node.identifier);
    if ('children' in node) node.children.forEach(visit);
  };
  visit(root);
  for (const label of imageLabels) {
    const url = definitions.get(label);
    if (url) imageUrls.push(url);
  }
  const ids = new Set<string>();
  for (const url of imageUrls) {
    // External images are not application attachments; frontend never auto-loads them.
    if (!url.toLowerCase().startsWith('aiflow-attachment:')) continue;
    const result = z.uuidv7().safeParse(url.slice('aiflow-attachment:'.length));
    if (!result.success) throw new BusinessError(400, 'INVALID_ATTACHMENT_REFERENCE');
    ids.add(result.data.toLowerCase());
  }
  if (ids.size > 100) throw new BusinessError(400, 'TOO_MANY_ATTACHMENTS');
  return [...ids];
}
