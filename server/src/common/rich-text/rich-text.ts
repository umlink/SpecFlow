import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';
import { Image } from '@tiptap/extension-image';
import { TableKit } from '@tiptap/extension-table';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { z } from 'zod';
import { BusinessError } from '../errors/business-error.js';
import { commonErrorCodes } from '../errors/error-codes.js';

const attachment = /^aiflow-attachment:[0-9a-f-]{36}$/i;
const safeLink = /^(https?:\/\/|mailto:|\/(?!\/)|#|aiflow-attachment:[0-9a-f-]{36}$)/i;
const image = Image.configure({ inline: true, allowBase64: false }).extend({
  addAttributes() {
    return { ...this.parent?.(), width: { default: null }, align: { default: 'left' } };
  },
  parseMarkdown(token) {
    return {
      type: 'image',
      attrs: {
        src: typeof token.href === 'string' ? token.href : '',
        alt: typeof token.text === 'string' ? token.text : '',
        title: typeof token.title === 'string' ? token.title : null,
      },
    };
  },
  renderMarkdown(node) {
    const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
    const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : '';
    const originalTitle =
      typeof node.attrs?.title === 'string'
        ? node.attrs.title.replace(/(?:^|\s)\[aiflow-width=\d{2,4}\]$/, '').trim()
        : '';
    const width = typeof node.attrs?.width === 'number' ? node.attrs.width : undefined;
    const title = [originalTitle, width ? `[aiflow-width=${width}]` : ''].filter(Boolean).join(' ');
    return `![${alt.replace(/]/g, '\\]')}](${src}${title ? ` ${JSON.stringify(title)}` : ''})`;
  },
});
const extensions = [
  StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
  image,
  TableKit,
  TaskList,
  TaskItem.configure({ nested: true }),
];
const schema = getSchema(extensions);
const markdown = new MarkdownManager({ extensions, indentation: { style: 'space', size: 2 } });

function validateTree(value: unknown, depth = 0, count = { nodes: 0 }): void {
  if (++count.nodes > 10000 || depth > 32) throw new Error('Document is too complex.');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid node.');
  const node = z
    .object({
      type: z.string(),
      text: z.string().optional(),
      attrs: z.record(z.string(), z.json()).optional(),
      marks: z
        .array(
          z.object({ type: z.string(), attrs: z.record(z.string(), z.json()).optional() }).strict(),
        )
        .optional(),
      content: z.array(z.unknown()).optional(),
    })
    .strict()
    .parse(value);
  const type = schema.nodes[node.type];
  if (!type) throw new Error('Unsupported node.');
  const allowed = Object.keys(type.spec.attrs ?? {});
  if (Object.keys(node.attrs ?? {}).some((key) => !allowed.includes(key)))
    throw new Error('Unsupported node attribute.');
  if (node.type === 'heading' && ![1, 2, 3].includes(Number(node.attrs?.level)))
    throw new Error('Invalid heading.');
  if (node.type === 'image') {
    if (typeof node.attrs?.src !== 'string' || !attachment.test(node.attrs.src))
      throw new Error('Only internal image references are allowed.');
    if (node.attrs.align != null && node.attrs.align !== 'left' && node.attrs.align !== 'center')
      throw new Error('Invalid image alignment.');
    const width = node.attrs.width;
    if (
      width != null &&
      (typeof width !== 'number' || !Number.isInteger(width) || width < 48 || width > 4096)
    )
      throw new Error('Invalid image width.');
  }
  for (const key of ['colspan', 'rowspan']) {
    const size = node.attrs?.[key];
    if (
      size !== undefined &&
      (typeof size !== 'number' || !Number.isInteger(size) || size < 1 || size > 100)
    )
      throw new Error('Invalid cell span.');
  }
  if (
    node.attrs?.colwidth != null &&
    (!Array.isArray(node.attrs.colwidth) ||
      node.attrs.colwidth.length > 100 ||
      node.attrs.colwidth.some(
        (width) =>
          typeof width !== 'number' || !Number.isInteger(width) || width < 1 || width > 4096,
      ))
  )
    throw new Error('Invalid column widths.');
  for (const mark of node.marks ?? []) {
    const spec = schema.marks[mark.type];
    if (!spec || Object.keys(mark.attrs ?? {}).some((key) => !(key in (spec.spec.attrs ?? {}))))
      throw new Error('Unsupported mark.');
    if (
      mark.type === 'link' &&
      (typeof mark.attrs?.href !== 'string' || !safeLink.test(mark.attrs.href))
    )
      throw new Error('Unsafe link.');
  }
  for (const child of node.content ?? []) validateTree(child, depth + 1, count);
}
export const richDocumentSchema = z
  .object({
    version: z.literal(1),
    content: z.record(z.string(), z.json()).meta({
      additionalProperties: true,
      description:
        'Tiptap document tree; validated node, mark and attribute allowlist, depth 32, 10000 nodes, 512 KiB.',
    }),
  })
  .strict()
  .superRefine((doc, ctx) => {
    try {
      if (Buffer.byteLength(JSON.stringify(doc), 'utf8') > 512 * 1024)
        throw new Error('Document exceeds 512 KiB.');
      if (doc.content.type !== 'doc') throw new Error('Expected document root.');
      validateTree(doc.content);
      schema.nodeFromJSON(doc.content).check();
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Invalid or unsupported rich text document.' });
    }
  });
export type RichDocument = z.infer<typeof richDocumentSchema>;
export const documentFieldsSchema = (fields: readonly string[]) =>
  z
    .record(z.string(), richDocumentSchema.nullable())
    .refine(
      (map) => Object.keys(map).every((key) => fields.includes(key)),
      'Unknown document field.',
    )
    .optional();
export const documentResponseSchema = z.record(z.string(), richDocumentSchema).optional();

/** JSON is authoritative; callers cannot supply a different Markdown projection. */
export function projectDocuments<T extends { documents?: Record<string, RichDocument | null> }>(
  body: T,
): T {
  const projected: Record<string, unknown> = { ...body };
  for (const [field, doc] of Object.entries(body.documents ?? {})) {
    if (!doc) continue;
    projected[field] = markdown.serialize(doc.content);
    if (Buffer.byteLength(String(projected[field]), 'utf8') > 100 * 1024)
      throw new BusinessError(
        400,
        commonErrorCodes.FIELD_VALIDATION,
        'Markdown projection exceeds 100 KiB.',
      );
  }
  return Object.assign(body, projected);
}
/** Merge per field, clearing stale JSON whenever a legacy client changes Markdown. */
export function mergeDocuments(
  body: { documents?: Record<string, RichDocument | null>; [field: string]: unknown },
  fields: readonly string[],
  previous: unknown = null,
) {
  const parsed = z.record(z.string(), richDocumentSchema).safeParse(previous);
  const result = parsed.success ? { ...parsed.data } : {};
  for (const field of fields) {
    const doc = body.documents?.[field];
    if (doc) result[field] = doc;
    else if (doc === null || Object.hasOwn(body, field)) delete result[field];
  }
  return z.record(z.string(), z.json()).parse(result);
}

export function readDocuments(value: unknown): Record<string, RichDocument> {
  const parsed = z.record(z.string(), richDocumentSchema).safeParse(value);
  return parsed.success ? parsed.data : {};
}

/** Attachment lifecycle follows the JSON tree, independent of lossy Markdown projection. */
export function resourceMarkdown(
  document: RichDocument | undefined,
  fallback: string | null | undefined,
): string {
  if (!document) return fallback ?? '';
  const images = new Set<string>();
  const links = new Set<string>();
  const visit = (value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return;
    if (
      'type' in value &&
      value.type === 'image' &&
      'attrs' in value &&
      value.attrs &&
      typeof value.attrs === 'object' &&
      'src' in value.attrs &&
      typeof value.attrs.src === 'string' &&
      attachment.test(value.attrs.src)
    )
      images.add(value.attrs.src);
    if ('marks' in value && Array.isArray(value.marks)) {
      const marks: unknown[] = value.marks;
      for (const mark of marks) {
        if (
          mark &&
          typeof mark === 'object' &&
          'type' in mark &&
          mark.type === 'link' &&
          'attrs' in mark &&
          mark.attrs &&
          typeof mark.attrs === 'object' &&
          'href' in mark.attrs &&
          typeof mark.attrs.href === 'string' &&
          attachment.test(mark.attrs.href)
        )
          links.add(mark.attrs.href);
      }
    }
    if ('content' in value && Array.isArray(value.content)) {
      const children: unknown[] = value.content;
      for (const child of children) visit(child);
    }
  };
  visit(document.content);
  return [...images]
    .map((src) => `![](${src})`)
    .concat([...links].filter((src) => !images.has(src)).map((src) => `[](${src})`))
    .join('\n');
}
