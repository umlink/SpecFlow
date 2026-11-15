import { parse } from 'parse5';
import type { DefaultTreeAdapterTypes } from 'parse5';

const excluded = new Set([
  'script',
  'style',
  'template',
  'noscript',
  'iframe',
  'object',
  'embed',
  'svg',
  'canvas',
  'head',
]);
const controls = new Set(['input', 'textarea', 'select', 'button', 'option']);
const blocks = new Set([
  'p',
  'div',
  'section',
  'article',
  'form',
  'li',
  'tr',
  'label',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
]);

/** Static AST only: no script evaluation, resource loading, DOM or browser session. */
export function prototypeSemantics(html: string): string {
  const parts: string[] = [];
  const stack: DefaultTreeAdapterTypes.Node[] = [...parse(html).childNodes].reverse();
  let visited = 0;
  while (stack.length) {
    const node = stack.pop();
    if (!node) break;
    if (++visited > 100000) throw new Error('Prototype has too many nodes');
    if (node.nodeName === '#text' && 'value' in node) parts.push(node.value);
    if ('tagName' in node) {
      const attrs = new Map(node.attrs.map((a) => [a.name, a.value]));
      if (
        excluded.has(node.tagName) ||
        attrs.has('hidden') ||
        attrs.get('aria-hidden') === 'true' ||
        (node.tagName === 'input' && ['hidden', 'password'].includes(attrs.get('type') ?? ''))
      )
        continue;
      if (blocks.has(node.tagName)) parts.push('\n');
      if (controls.has(node.tagName)) {
        const fields = ['type', 'aria-label', 'placeholder', 'required', 'disabled', 'multiple']
          .filter((key) => attrs.has(key))
          .map((key) => `${key}=${attrs.get(key) || 'true'}`);
        parts.push(`\n[${node.tagName}${fields.length ? ' ' + fields.join(' ') : ''}] `);
      }
    }
    if ('childNodes' in node) stack.push(...[...node.childNodes].reverse());
  }
  return parts
    .join(' ')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\n +/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
