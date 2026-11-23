import type { ComponentProps } from 'react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { usePageScrollPosition } from '@/hooks/use-page-scroll-position';

type ScrollAreaProps = ComponentProps<typeof ScrollArea>;
type PageScrollAreaProps = Omit<ScrollAreaProps, 'viewportProps'> & {
  viewportProps?: Omit<NonNullable<ScrollAreaProps['viewportProps']>, 'ref'>;
};

export function PageScrollArea({ viewportProps, ...props }: PageScrollAreaProps) {
  const ref = usePageScrollPosition();
  return <ScrollArea {...props} viewportProps={{ ...viewportProps, ref }} />;
}
