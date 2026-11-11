import type { JSONContent } from '@tiptap/core';
import type { Nodes } from 'mdast';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { imageWidthFromTitle } from './markdown-image-size';

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);

/** Same URL boundary for Markdown and JSON mark views; never execute a body URL. */
export function safeBodyHref(value: string): string {
  const normalized = Array.from(value)
    .filter((char) => char.charCodeAt(0) > 32 && char.charCodeAt(0) !== 127)
    .join('');
  const scheme = /^([a-z][a-z\d+.-]*):/i.exec(normalized)?.[1]?.toLowerCase();
  return !scheme ||
    ['http', 'https', 'mailto', 'tel', 'irc', 'ircs', 'xmpp', 'aiflow-attachment'].includes(scheme)
    ? value
    : '';
}

/** Read-only adapter: Markdown stays the stored source; only the TipTap view consumes this JSON. */
export function markdownReadDocument(source: string, prefix: string): JSONContent {
  const tree = parser.parse(source);
  const definitions = new Map(
    tree.children.filter((n) => n.type === 'definition').map((n) => [n.identifier, n]),
  );
  const footnotes = new Map(
    tree.children.filter((n) => n.type === 'footnoteDefinition').map((n) => [n.identifier, n]),
  );
  const order: string[] = [];
  const references = new Map<string, string[]>();
  const text = (value: string): JSONContent[] => (value ? [{ type: 'text', text: value }] : []);
  const children = (node: Nodes): JSONContent[] =>
    'children' in node ? node.children.flatMap(convert) : [];
  const marked = (content: JSONContent[], type: string, attrs?: Record<string, string>) =>
    content.map((node) => ({ ...node, marks: [...(node.marks ?? []), { type, attrs }] }));
  function link(node: Nodes, href: string, title?: string | null) {
    const content = children(node);
    const safe = safeBodyHref(href);
    return safe ? marked(content, 'link', { href: safe, title: title ?? '' }) : content;
  }
  function convert(node: Nodes): JSONContent[] {
    switch (node.type) {
      case 'text':
        return text(node.value);
      case 'paragraph':
        return [{ type: 'paragraph', content: children(node) }];
      case 'heading':
        return [
          {
            type: 'heading',
            attrs: { level: node.depth, id: `${prefix}-line-${node.position?.start.line ?? 0}` },
            content: children(node),
          },
        ];
      case 'strong':
        return marked(children(node), 'bold');
      case 'emphasis':
        return marked(children(node), 'italic');
      case 'delete':
        return marked(children(node), 'strike');
      case 'inlineCode':
        return marked(text(node.value), 'code');
      case 'break':
        return [{ type: 'hardBreak' }];
      case 'thematicBreak':
        return [{ type: 'horizontalRule' }];
      case 'blockquote':
        return [{ type: 'blockquote', content: children(node) }];
      case 'code':
        return [
          { type: 'codeBlock', attrs: { language: node.lang ?? '' }, content: text(node.value) },
        ];
      case 'link':
        return link(node, node.url, node.title);
      case 'linkReference': {
        const target = definitions.get(node.identifier);
        return target ? link(node, target.url, target.title) : children(node);
      }
      case 'image':
        return [
          {
            type: 'image',
            attrs: {
              src: node.url,
              alt: node.alt ?? '',
              title: node.title,
              width: imageWidthFromTitle(node.title ?? undefined),
            },
          },
        ];
      case 'imageReference': {
        const target = definitions.get(node.identifier);
        return target
          ? convert({ type: 'image', url: target.url, alt: node.alt, title: target.title })
          : text(node.alt ?? '');
      }
      case 'list': {
        const groups: JSONContent[] = [];
        for (const [index, item] of node.children.entries()) {
          const task = typeof item.checked === 'boolean';
          const type = task ? 'taskList' : node.ordered ? 'orderedList' : 'bulletList';
          let group = groups.at(-1);
          if (group?.type !== type) {
            group = {
              type,
              attrs: type === 'orderedList' ? { start: (node.start ?? 1) + index } : undefined,
              content: [],
            };
            groups.push(group);
          }
          group.content?.push({
            type: task ? 'taskItem' : 'listItem',
            attrs: task ? { checked: item.checked } : undefined,
            content: children(item),
          });
        }
        return groups;
      }
      case 'table':
        return [
          {
            type: 'table',
            content: node.children.map((row, index) => ({
              type: 'tableRow',
              content: row.children.map((cell, column) => ({
                type: index === 0 ? 'tableHeader' : 'tableCell',
                attrs: { textAlign: node.align?.[column] ?? null },
                content: [{ type: 'paragraph', content: children(cell) }],
              })),
            })),
          },
        ];
      case 'math':
        return [{ type: 'readBlockMath', attrs: { latex: node.value } }];
      case 'inlineMath':
        return [{ type: 'readInlineMath', attrs: { latex: node.value } }];
      case 'footnoteReference': {
        if (!footnotes.has(node.identifier)) return text(`[^${node.identifier}]`);
        if (!order.includes(node.identifier)) order.push(node.identifier);
        const number = order.indexOf(node.identifier) + 1;
        const refs = references.get(node.identifier) ?? [];
        const refId = `${prefix}-fnref-${number}-${refs.length + 1}`;
        refs.push(refId);
        references.set(node.identifier, refs);
        return [
          {
            type: 'readFootnoteReference',
            attrs: { number, id: refId, target: `${prefix}-fn-${number}` },
          },
        ];
      }
      // Raw HTML is deliberately not parsed; no script, event attribute or external image DOM.
      case 'html':
      case 'definition':
      case 'footnoteDefinition':
        return [];
      default:
        return children(node);
    }
  }
  const content = tree.children.flatMap(convert);
  const notes: JSONContent[] = [];
  for (let index = 0; index < order.length; index++) {
    const identifier = order[index];
    if (identifier === undefined) continue;
    const definition = footnotes.get(identifier);
    if (definition)
      notes.push({
        type: 'readFootnoteDefinition',
        attrs: { id: `${prefix}-fn-${index + 1}`, identifier },
        content: children(definition),
      });
  }
  // References inside definitions may introduce additional notes and backlinks.
  notes.forEach((note, index) => {
    note.attrs = {
      id: `${prefix}-fn-${index + 1}`,
      references: references.get(order[index] ?? '') ?? [],
    };
  });
  if (notes.length) content.push({ type: 'readFootnotes', content: notes });
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}
