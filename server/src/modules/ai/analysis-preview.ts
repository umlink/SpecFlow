/** Find only the top-level answer field, regardless of model property order. */
function answerStart(content: string): number | null {
  if (!/^\s*\{/.test(content)) return null;
  let depth = 0;
  for (let i = 0; i < content.length; i++) {
    const char = content[i];
    if (char === '{' || char === '[') depth++;
    else if (char === '}' || char === ']') depth--;
    else if (char === '"') {
      const start = i;
      for (i++; i < content.length; i++) {
        if (content[i] === '\\') i++;
        else if (content[i] === '"') break;
      }
      if (i >= content.length) return null;
      if (depth !== 1) continue;
      let key: unknown;
      try {
        key = JSON.parse(content.slice(start, i + 1));
      } catch {
        return null;
      }
      if (key === 'answerMd') {
        const value = /^\s*:\s*"/.exec(content.slice(i + 1));
        if (value) return i + 1 + value[0].length;
      }
    }
  }
  return null;
}
/** Decode a partial answer string; incomplete escapes wait for the next chunk. */
export function analysisPreview(content: string): string {
  const start = answerStart(content);
  if (start === null) return '';
  let encoded = '';
  for (let i = start; i < content.length; i++) {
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
