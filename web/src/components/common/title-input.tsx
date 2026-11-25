import type { ComponentProps } from 'react';
import { cn } from 'cn';
import { Input } from '@/components/ui/input';

type TitleInputProps = Omit<ComponentProps<typeof Input>, 'className'> & {
  fullWidth?: boolean;
};

export function TitleInput({ fullWidth, ...props }: TitleInputProps) {
  return (
    <Input
      {...props}
      data-slot="title-input"
      className={cn(
        'h-8 max-w-full rounded-none border-0 border-b border-dashed border-transparent bg-transparent px-0 text-[18px] leading-8 font-semibold shadow-none focus:border-theme-emphasis md:text-[18px]',
        fullWidth ? 'w-full' : 'w-auto! min-w-[1ch] field-sizing-content',
      )}
    />
  );
}

type InlineTitleInputProps = Omit<TitleInputProps, 'onKeyDown'> & {
  onSave: () => void;
  onCancel: () => void;
};

export function InlineTitleInput({ onSave, onCancel, ...props }: InlineTitleInputProps) {
  return (
    <TitleInput
      {...props}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          onSave();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
    />
  );
}
