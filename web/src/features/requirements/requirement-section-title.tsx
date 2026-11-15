import type { ReactNode } from 'react';
import { CardTitle } from '@/components/ui/card';

/** 概览内容分节标题：4px 主题色竖线，与文字保留 12px 间距；评论等互动区不使用。 */
export function RequirementSectionTitle({ children }: { children: ReactNode }) {
  return <CardTitle className="border-l-4 border-primary pl-3">{children}</CardTitle>;
}
