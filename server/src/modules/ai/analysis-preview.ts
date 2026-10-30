/** Decode only a leading answerMd JSON string. Partial escapes wait for the next chunk. */
export function analysisPreview(content: string): string {
  const prefix = /^\s*\{\s*"answerMd"\s*:\s*"/.exec(content);
  if (!prefix) return '';
  let encoded = '';
  for (let i = prefix[0].length; i < content.length; i++) {
    const char = content[i];
    if (char === '"') break;
    if (char === '\\') {
      const next = content[i + 1];
      if (!next) break;
      if (next === 'u') {
        const hex = content.slice(i + 2, i + 6);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) break;
        encoded += content.slice(i, i + 6);
        i += 5;
      } else {
        if (!'"\\/bfnrt'.includes(next)) break;
        encoded += char + next;
        i++;
      }
    } else encoded += char;
    if (encoded.length > 131072) break;
  }
  try {
    const parsed: unknown = JSON.parse('"' + encoded + '"');
    // Avoid displaying an unmatched high surrogate while its low surrogate is still in flight.
    return typeof parsed === 'string' ? parsed.slice(0, 65536).replace(/[\uD800-\uDBFF]$/, '') : '';
  } catch {
    return '';
  }
}
