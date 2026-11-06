import { useState } from 'react';
import { useEditorState, type Editor } from '@tiptap/react';
import { Table2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

export function MarkdownTableMenu({ editor, disabled }: { editor: Editor; disabled?: boolean }) {
  const [size, setSize] = useState({ rows: 3, cols: 3 });
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      inTable: current.isActive('table'),
      addRow: current.can().addRowAfter(),
      addColumn: current.can().addColumnAfter(),
      deleteRow: current.can().deleteRow(),
      deleteColumn: current.can().deleteColumn(),
    }),
  });
  const chain = () => editor.chain().focus();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant={state.inTable ? 'secondary' : 'ghost'}
            size="icon-sm"
            aria-label="插入表格"
            title="表格"
            disabled={disabled}
          />
        }
      >
        <Table2 />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        {state.inTable ? (
          <>
            <DropdownMenuItem disabled={!state.addRow} onClick={() => chain().addRowBefore().run()}>
              在上方插入行
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!state.addRow} onClick={() => chain().addRowAfter().run()}>
              在下方插入行
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!state.addColumn}
              onClick={() => chain().addColumnBefore().run()}
            >
              在左侧插入列
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!state.addColumn}
              onClick={() => chain().addColumnAfter().run()}
            >
              在右侧插入列
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              disabled={!state.deleteRow}
              onClick={() => chain().deleteRow().run()}
            >
              删除当前行
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              disabled={!state.deleteColumn}
              onClick={() => chain().deleteColumn().run()}
            >
              删除当前列
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onClick={() => chain().deleteTable().run()}>
              删除表格
            </DropdownMenuItem>
          </>
        ) : (
          <>
            <div className="px-1.5 py-1 text-xs text-muted-foreground" aria-live="polite">
              {size.cols} 列 × {size.rows} 行
            </div>
            <div className="grid grid-cols-8 gap-1 p-1.5">
              {Array.from({ length: 64 }, (_, index) => {
                const rows = Math.floor(index / 8) + 1;
                const cols = (index % 8) + 1;
                return (
                  <DropdownMenuItem
                    key={index}
                    aria-label={`插入 ${rows} 行 ${cols} 列表格`}
                    className={cn(
                      'size-5 rounded-sm border border-border p-0',
                      rows <= size.rows && cols <= size.cols && 'border-primary bg-primary/15',
                    )}
                    onMouseEnter={() => setSize({ rows, cols })}
                    onFocus={() => setSize({ rows, cols })}
                    onClick={() => chain().insertTable({ rows, cols, withHeaderRow: true }).run()}
                  />
                );
              })}
            </div>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
