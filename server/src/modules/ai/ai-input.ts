import { fromMarkdown } from 'mdast-util-from-markdown';
import type { Nodes } from 'mdast';

/** Replace actual Markdown images and raw HTML before any model input is built. */
export function modelMarkdown(markdown: string | null): string {
  if (!markdown) return '';
  const tree = fromMarkdown(markdown);
  const imageDefinitions = new Set<string>();
  const replacements: { start: number; end: number; value: string }[] = [];
  function scan(node: Nodes) {
    if (node.type === 'imageReference') imageDefinitions.add(node.identifier);
    if ('children' in node) node.children.forEach(scan);
  }
  scan(tree);
  function collect(node: Nodes) {
    const value =
      node.type === 'image' || node.type === 'imageReference'
        ? '[图片已省略]'
        : node.type === 'html'
          ? '[HTML已省略]'
          : node.type === 'definition' && imageDefinitions.has(node.identifier)
            ? ''
            : undefined;
    const start = node.position?.start.offset,
      end = node.position?.end.offset;
    if (value !== undefined && start !== undefined && end !== undefined)
      replacements.push({ start, end, value });
    else if ('children' in node) node.children.forEach(collect);
  }
  collect(tree);
  let result = markdown;
  for (const item of replacements.sort((a, b) => b.start - a.start))
    result = result.slice(0, item.start) + item.value + result.slice(item.end);
  return result;
}
