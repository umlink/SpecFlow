import { fromMarkdown } from 'mdast-util-from-markdown';

export function resourceHeadings(markdown: string) {
  const lines = markdown.split('\n');
  return fromMarkdown(markdown).children.flatMap((node) => {
    if (node.type !== 'heading' || !node.position) return [];
    const line = node.position.start.line;
    return [
      {
        id: `line-${line}`,
        title: (lines[line - 1] ?? '')
          .replace(/^#{1,6}\s+/u, '')
          .replace(/\s+#+\s*$/u, '')
          .trim(),
        level: node.depth,
      },
    ];
  });
}
