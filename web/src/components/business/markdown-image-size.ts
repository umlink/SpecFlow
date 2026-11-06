/** Width metadata uses a standard Markdown image title, preserving ordinary titles. */
const WIDTH = /(?:^|\s)\[aiflow-width=(\d{2,4})\]$/;
export function imageWidthFromTitle(title: unknown): number | undefined {
  if (typeof title !== 'string') return undefined;
  const match = WIDTH.exec(title);
  const width = match ? Number(match[1]) : 0;
  return width >= 48 && width <= 4096 ? width : undefined;
}
export function imageTitleWithWidth(title: unknown, width: unknown): string {
  const original = typeof title === 'string' ? title.replace(WIDTH, '').trim() : '';
  const size =
    typeof width === 'number' && Number.isFinite(width)
      ? Math.max(48, Math.min(4096, Math.round(width)))
      : undefined;
  return [original, size ? `[aiflow-width=${size}]` : ''].filter(Boolean).join(' ');
}
