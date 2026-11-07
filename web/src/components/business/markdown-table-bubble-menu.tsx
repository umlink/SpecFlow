import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { PluginKey } from '@tiptap/pm/state';
import { BubbleMenu, type BubbleMenuProps } from '@tiptap/react/menus';
import { MarkdownTableMenu } from './markdown-table-menu';

/** The menu is UI only; table commands still act on the editor's cell selection. */
export function MarkdownTableBubbleMenu({
  editor,
  scrollContainer,
}: {
  editor: Editor;
  scrollContainer: HTMLElement;
}) {
  const [open, setOpen] = useState(false);
  const menuOpen = useRef(false);
  const changeOpen = useCallback((next: boolean) => {
    menuOpen.current = next;
    setOpen(next);
  }, []);
  const [pluginKey] = useState(() => new PluginKey('markdownTableMenu'));
  const menu = useRef<HTMLDivElement>(null);
  const hideOutside = useCallback(() => {
    if (
      !editor.isDestroyed &&
      !menuOpen.current &&
      editor.isActive('table') &&
      !editor.isFocused &&
      !menu.current?.contains(document.activeElement)
    )
      editor.commands.setMeta(pluginKey, 'hide');
  }, [editor, pluginKey]);
  useEffect(() => {
    if (open) return;
    // Wait for the dropdown to restore focus before deciding whether to hide.
    const frame = requestAnimationFrame(hideOutside);
    return () => cancelAnimationFrame(frame);
  }, [open, hideOutside]);
  useEffect(() => {
    document.addEventListener('focusin', hideOutside);
    return () => document.removeEventListener('focusin', hideOutside);
  }, [hideOutside]);
  useEffect(() => {
    const close = () => changeOpen(false);
    scrollContainer.addEventListener('scroll', close);
    return () => scrollContainer.removeEventListener('scroll', close);
  }, [scrollContainer, changeOpen]);
  const options = useMemo<BubbleMenuProps['options']>(
    () => ({
      strategy: 'fixed',
      placement: 'top-start',
      offset: 6,
      flip: { padding: 8 },
      shift: { padding: 8 },
      hide: true,
      scrollTarget: scrollContainer,
      onHide: () => changeOpen(false),
    }),
    [scrollContainer, changeOpen],
  );
  const shouldShow = useCallback<NonNullable<BubbleMenuProps['shouldShow']>>(
    ({ element }) =>
      editor.isEditable &&
      editor.isActive('table') &&
      (editor.isFocused || element.contains(document.activeElement) || open),
    [editor, open],
  );
  const appendTo = useCallback(
    () => editor.view.dom.closest<HTMLElement>('[role="dialog"]') ?? document.body,
    [editor],
  );
  const reference = useCallback(() => {
    const node = editor.view.domAtPos(editor.state.selection.from).node;
    const element = node instanceof HTMLElement ? node : node.parentElement;
    const cell = element?.closest('td, th');
    return cell
      ? { contextElement: cell, getBoundingClientRect: () => cell.getBoundingClientRect() }
      : null;
  }, [editor]);

  return (
    <BubbleMenu
      ref={menu}
      pluginKey={pluginKey}
      editor={editor}
      updateDelay={0}
      resizeDelay={0}
      options={options}
      shouldShow={shouldShow}
      appendTo={appendTo}
      getReferencedVirtualElement={reference}
      className="z-50"
      aria-label="表格快捷操作"
    >
      <MarkdownTableMenu editor={editor} contextual open={open} onOpenChange={changeOpen} />
    </BubbleMenu>
  );
}
