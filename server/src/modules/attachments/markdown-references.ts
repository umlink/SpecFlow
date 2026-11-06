import { fromMarkdown } from 'mdast-util-from-markdown';
import type { Nodes } from 'mdast';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';

/** Body resources stay distinct from independently mounted attachments. */
export function inlineAttachmentReferences(markdown: string): {
  ids: string[];
  imageIds: string[];
} {
  const root = fromMarkdown(markdown);
  const definitions = new Map<string, string>();
  const urls: { url: string; image: boolean }[] = [];
  const labels: { label: string; image: boolean }[] = [];
  const visit = (node: Nodes) => {
    if (node.type === 'definition' && !definitions.has(node.identifier))
      definitions.set(node.identifier, node.url);
    if (node.type === 'image' || node.type === 'link')
      urls.push({ url: node.url, image: node.type === 'image' });
    if (node.type === 'imageReference' || node.type === 'linkReference')
      labels.push({ label: node.identifier, image: node.type === 'imageReference' });
    if ('children' in node) node.children.forEach(visit);
  };
  visit(root);
  for (const item of labels) {
    const url = definitions.get(item.label);
    if (url) urls.push({ url, image: item.image });
  }
  const ids = new Set<string>(),
    imageIds = new Set<string>();
  for (const { url, image } of urls) {
    if (!url.toLowerCase().startsWith('aiflow-attachment:')) continue;
    const result = z.uuidv7().safeParse(url.slice('aiflow-attachment:'.length));
    if (!result.success) throw new BusinessError(400, 'INVALID_ATTACHMENT_REFERENCE');
    const id = result.data.toLowerCase();
    ids.add(id);
    if (image) imageIds.add(id);
  }
  if (ids.size > 100) throw new BusinessError(400, 'TOO_MANY_ATTACHMENTS');
  return { ids: [...ids], imageIds: [...imageIds] };
}

export function inlineAttachmentIds(markdown: string): string[] {
  return inlineAttachmentReferences(markdown).ids;
}
