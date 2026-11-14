import {
  Children,
  createContext,
  isValidElement,
  useContext,
  type ComponentProps,
  type ReactNode,
} from 'react';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { FilterTrigger } from './filter-trigger';
import { cn } from '@/lib/utils';

type ChoiceContext = { value: string | null; disabled: boolean; display: ReactNode };
const Choice = createContext<ChoiceContext>({ value: null, disabled: false, display: null });
function selectedText(children: ReactNode, value: string | null): ReactNode {
  for (const child of Children.toArray(children)) {
    if (!isValidElement<{ value?: string; children?: ReactNode }>(child)) continue;
    if (child.type === SelectItem && child.props.value === value) return child.props.children;
    const nested = selectedText(child.props.children, value);
    if (nested !== null) return nested;
  }
  return null;
}
/** Fixed choices use the shared menu/field geometry. Existing forms retain their controlled value contract. */
export function Select<Value extends string>({
  value,
  onValueChange,
  disabled = false,
  children,
  items,
  open,
  onOpenChange,
}: {
  value?: Value | null;
  onValueChange?: (value: Value | null) => void;
  disabled?: boolean;
  children: ReactNode;
  items?: readonly { value: Value; label: ReactNode }[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <Choice.Provider
      value={{
        value: value ?? null,
        disabled,
        display:
          selectedText(children, value ?? null) ??
          items?.find((item) => item.value === value)?.label,
      }}
    >
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <DropdownMenuRadioGroup
          value={value ?? ''}
          onValueChange={(next: unknown) => {
            if (!disabled && typeof next === 'string' && selectedText(children, next) !== null) {
              // The rendered radio items validate the value at this generic JSX boundary.
              onValueChange?.(next as Value);
            }
          }}
        >
          {children}
        </DropdownMenuRadioGroup>
      </DropdownMenu>
    </Choice.Provider>
  );
}
export function SelectTrigger({
  className,
  children,
  disabled,
  ...props
}: ComponentProps<typeof FilterTrigger>) {
  const choice = useContext(Choice);
  return (
    <DropdownMenuTrigger
      disabled={disabled || choice.disabled}
      render={<FilterTrigger className={cn('w-fit', className)} {...props} />}
    >
      {children}
    </DropdownMenuTrigger>
  );
}
export function SelectValue({
  children,
  placeholder,
  className,
}: {
  children?: ReactNode;
  placeholder?: ReactNode;
  className?: string;
}) {
  const choice = useContext(Choice);
  return (
    <span className={cn('block min-w-0 flex-1 truncate', className)}>
      {children ?? choice.display ?? placeholder ?? '请选择'}
    </span>
  );
}
/**
 * 弹层宽度默认跟随触发器（`--anchor-width`），触发器偏窄时长选项会折行。
 * 这里按最长选项伸展，并以触发器宽度为下限，避免固定枚举在筛选区换行。
 */
export function SelectContent({ className, ...props }: ComponentProps<typeof DropdownMenuContent>) {
  return (
    <DropdownMenuContent
      className={cn('w-max min-w-(--anchor-width) max-w-[min(24rem,calc(100vw-2rem))]', className)}
      {...props}
    />
  );
}
export const SelectItem = DropdownMenuRadioItem;
export const SelectGroup = DropdownMenuGroup;
export const SelectLabel = DropdownMenuLabel;
export const SelectSeparator = DropdownMenuSeparator;
