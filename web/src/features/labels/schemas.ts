import { z } from 'zod';
export const labelColorSchema = z.enum(['neutral', 'blue', 'green', 'amber', 'red', 'purple']);
export const labelSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  color: labelColorSchema,
});
export const labelSchema = labelSummarySchema.extend({ version: z.number().int() });
export const labelsSchema = z.object({
  items: z.array(labelSchema),
  total: z.number().int(),
  canManage: z.boolean(),
});
export type ProjectLabel = z.infer<typeof labelSchema>;
export type ItemLabel = z.infer<typeof labelSummarySchema>;
export type LabelColor = z.infer<typeof labelColorSchema>;
export const labelColorNames: Record<LabelColor, string> = {
  neutral: '中性',
  blue: '蓝色',
  green: '绿色',
  amber: '琥珀',
  red: '红色',
  purple: '紫色',
};
export const labelColors: Record<LabelColor, string> = {
  neutral: 'var(--muted-foreground)',
  blue: 'var(--chart-1)',
  green: 'var(--chart-2)',
  amber: 'var(--chart-3)',
  red: 'var(--chart-4)',
  purple: 'var(--chart-5)',
};
