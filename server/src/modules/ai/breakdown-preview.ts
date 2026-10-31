import { jsonPrefix } from './json-prefix.js';
import { breakdownPreviewSchema } from './dto/breakdown.dto.js';

/** Read a JSON prefix for display only. The real output still passes the complete strict schema. */
export function breakdownPreview(content: string) {
  if (content.length > 2 * 1024 * 1024) return null;
  try {
    const result = breakdownPreviewSchema.safeParse(jsonPrefix(content));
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
