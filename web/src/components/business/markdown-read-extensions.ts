import { Extension, Node, mergeAttributes } from '@tiptap/core';
import katex from 'katex';
import 'katex/dist/katex.min.css';

function mathNode(name: string, inline: boolean) {
  return Node.create({
    name,
    inline,
    group: inline ? 'inline' : 'block',
    atom: true,
    addAttributes: () => ({ latex: { default: '' } }),
    renderHTML: ({ HTMLAttributes }) => [
      inline ? 'span' : 'div',
      mergeAttributes(HTMLAttributes, { 'data-math': name }),
    ],
    addNodeView:
      () =>
      ({ node }) => {
        const dom = document.createElement(inline ? 'span' : 'div');
        dom.setAttribute('data-math', name);
        // KaTeX is the only HTML producer here: no user HTML or trusted commands/macros.
        dom.innerHTML = katex.renderToString(String(node.attrs.latex ?? ''), {
          displayMode: !inline,
          throwOnError: false,
          trust: false,
          strict: 'ignore',
          maxExpand: 1000,
        });
        return { dom };
      },
  });
}
export const markdownReadExtensions = [
  Extension.create({
    name: 'readAttributes',
    addGlobalAttributes: () => [
      { types: ['heading'], attributes: { id: { default: null } } },
      {
        types: ['tableCell', 'tableHeader'],
        attributes: {
          textAlign: {
            default: null,
            renderHTML: (attrs) =>
              ['left', 'center', 'right'].includes(String(attrs.textAlign))
                ? { style: `text-align: ${String(attrs.textAlign)}` }
                : {},
          },
        },
      },
    ],
  }),
  mathNode('readInlineMath', true),
  mathNode('readBlockMath', false),
  Node.create({
    name: 'readFootnoteReference',
    group: 'inline',
    inline: true,
    atom: true,
    addAttributes: () => ({ number: { default: 1 }, id: { default: '' }, target: { default: '' } }),
    renderHTML: ({ node }) => [
      'sup',
      {},
      [
        'a',
        {
          id: String(node.attrs.id ?? ''),
          href: `#${String(node.attrs.target)}`,
          'data-footnote-ref': '',
          'aria-label': `脚注 ${String(node.attrs.number)}`,
        },
        String(node.attrs.number),
      ],
    ],
  }),
  Node.create({
    name: 'readFootnoteDefinition',
    content: 'block+',
    addAttributes: () => ({ id: { default: '' }, references: { default: [] } }),
    renderHTML: ({ node }) => [
      'div',
      { id: String(node.attrs.id ?? ''), 'data-footnote-definition': '' },
      ['div', {}, 0],
      ...(Array.isArray(node.attrs.references)
        ? node.attrs.references
            .filter((ref): ref is string => typeof ref === 'string')
            .map((ref, index) => [
              'a',
              { href: `#${ref}`, 'aria-label': `返回脚注引用 ${index + 1}` },
              '↩',
            ])
        : []),
    ],
  }),
  Node.create({
    name: 'readFootnotes',
    group: 'block',
    content: 'readFootnoteDefinition+',
    renderHTML: () => [
      'section',
      { 'data-footnotes': '', 'aria-label': '脚注' },
      ['h2', {}, '脚注'],
      ['div', {}, 0],
    ],
  }),
];
