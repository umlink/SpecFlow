import { fromMarkdown } from 'mdast-util-from-markdown';
import type { Nodes } from 'mdast';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';

// A stable mention is [@label](aiflow-user:<id>); the label conveys no authority.
export function mentionIds(markdown: string): string[] {
  const ids = new Set<string>();
  const definitions = new Map<string, string>();
  const links: { url?: string; identifier?: string; label: string }[] = [];
  const visit = (node: Nodes) => {
    if (node.type === 'definition' && !definitions.has(node.identifier))
      definitions.set(node.identifier, node.url);
    if (node.type === 'link' || node.type === 'linkReference') {
      const label = node.children
        .map((child) => (child.type === 'text' ? child.value : ''))
        .join('');
      links.push({
        ...(node.type === 'link' ? { url: node.url } : { identifier: node.identifier }),
        label,
      });
    }
    if ('children' in node) node.children.forEach(visit);
  };
  visit(fromMarkdown(markdown));
  for (const link of links) {
    const url = link.url ?? definitions.get(link.identifier ?? '');
    if (!url?.toLowerCase().startsWith('aiflow-user:')) continue;
    const id = z.uuid().safeParse(url.slice('aiflow-user:'.length));
    if (!link.label.startsWith('@') || !id.success) throw new BusinessError(400, 'INVALID_MENTION');
    ids.add(id.data.toLowerCase());
  }
  if (ids.size > 100) throw new BusinessError(400, 'TOO_MANY_MENTIONS');
  return [...ids].sort();
}
