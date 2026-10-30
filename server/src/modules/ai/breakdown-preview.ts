import { breakdownPreviewSchema } from './dto/breakdown.dto.js';

/** Read a JSON prefix for display only. The real output still passes the complete strict schema. */
export function breakdownPreview(content: string) {
  if (content.length > 2 * 1024 * 1024) return null;
  let at = 0;
  const whitespace = () => {
    while (/\s/.test(content[at] ?? '') && at < content.length) at++;
  };
  function string(): { value: string; complete: boolean } {
    at++;
    let encoded = '';
    while (at < content.length) {
      const char = content[at++];
      if (char === '"') return { value: decode(encoded), complete: true };
      if (char === '\\') {
        const next = content[at];
        if (!next) break;
        if (next === 'u') {
          const hex = content.slice(at + 1, at + 5);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) break;
          encoded += '\\u' + hex;
          at += 5;
        } else {
          if (!'"\\/bfnrt'.includes(next)) throw new Error('Invalid escape');
          encoded += '\\' + next;
          at++;
        }
      } else encoded += char;
    }
    return { value: decode(encoded), complete: false };
  }
  function decode(encoded: string): string {
    const value: unknown = JSON.parse('"' + encoded + '"');
    return typeof value === 'string' ? value.replace(/[\uD800-\uDBFF]$/, '') : '';
  }
  function value(depth: number): { data: unknown; complete: boolean } {
    if (depth > 8) throw new Error('Too deep');
    whitespace();
    if (content[at] === '"') {
      const text = string();
      return { data: text.value, complete: text.complete };
    }
    if (content[at] === '{') {
      at++;
      const data: Record<string, unknown> = {};
      while (at < content.length) {
        whitespace();
        if (content[at] === '}') {
          at++;
          return { data, complete: true };
        }
        if (content[at] !== '"') break;
        const key = string();
        whitespace();
        if (!key.complete || content[at] !== ':') break;
        at++;
        const child = value(depth + 1);
        // Ignore prototype-related keys even though this is never used as an application object.
        if (!['__proto__', 'prototype', 'constructor'].includes(key.value))
          data[key.value] = child.data;
        if (!child.complete) break;
        whitespace();
        if (content[at] !== ',') {
          if (content[at] === '}') continue;
          break;
        }
        at++;
      }
      return { data, complete: false };
    }
    if (content[at] === '[') {
      at++;
      const data: unknown[] = [];
      while (at < content.length && data.length < 1000) {
        whitespace();
        if (content[at] === ']') {
          at++;
          return { data, complete: true };
        }
        if (at === content.length) break;
        const child = value(depth + 1);
        if (child.data !== undefined) data.push(child.data);
        if (!child.complete) break;
        whitespace();
        if (content[at] !== ',') {
          if (content[at] === ']') continue;
          break;
        }
        at++;
      }
      return { data, complete: false };
    }
    const scalar = /^(?:null|true|false|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(content.slice(at));
    if (!scalar) return { data: undefined, complete: false };
    at += scalar[0].length;
    const data: unknown = JSON.parse(scalar[0]);
    return { data, complete: true };
  }
  try {
    const result = breakdownPreviewSchema.safeParse(value(0).data);
    if (!result.success) return null;
    let remaining = 65536;
    const text = (value: string) => {
      const selected = value.slice(0, Math.max(0, remaining));
      remaining -= selected.length;
      return selected;
    };
    return {
      assessment: result.data.assessment.map((item) => ({
        requirement: text(item.requirement),
        explanation: text(item.explanation),
      })),
      questions: result.data.questions.map(text),
      drafts: result.data.drafts.map((item) => ({
        title: text(item.title),
        descriptionMd: item.descriptionMd === null ? null : text(item.descriptionMd),
      })),
    };
  } catch {
    return null;
  }
}
