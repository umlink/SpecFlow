import type { ComponentProps } from 'react';
import { Input } from '@/components/ui/input';

type TitleInputProps = Omit<ComponentProps<typeof Input>, 'className'>;

export function TitleInput(props: TitleInputProps) {
  return (
    <Input
      {...props}
      className="h-8 w-auto! min-w-[1ch] max-w-full field-sizing-content rounded-none border-b border-dashed border-transparent bg-transparent px-0 text-[18px] leading-8 font-semibold shadow-none focus:border-theme-emphasis focus-visible:border-theme-emphasis focus-visible:ring-0 aria-invalid:ring-0 md:text-[18px] dark:bg-transparent"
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
