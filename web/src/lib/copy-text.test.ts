import { afterEach, expect, it, vi } from 'vitest';
import { copyText } from './copy-text';

const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const execCommand = Object.getOwnPropertyDescriptor(document, 'execCommand');
afterEach(() => {
  if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
  else Reflect.deleteProperty(navigator, 'clipboard');
  if (execCommand) Object.defineProperty(document, 'execCommand', execCommand);
  else Reflect.deleteProperty(document, 'execCommand');
  document.body.replaceChildren();
});

it('copies on HTTP and restores focus without leaving the copied text in the DOM', async () => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
  const button = document.createElement('button');
  document.body.append(button);
  button.focus();
  const copy = vi.fn(() => {
    const field = document.activeElement;
    expect(field).toBeInstanceOf(HTMLTextAreaElement);
    if (field instanceof HTMLTextAreaElement) expect(field.value).toBe('复制内容');
    return true;
  });
  Object.defineProperty(document, 'execCommand', { configurable: true, value: copy });
  await copyText('复制内容');
  expect(copy).toHaveBeenCalledWith('copy');
  expect(document.activeElement).toBe(button);
  expect(document.querySelector('textarea')).toBeNull();
});

it('reports copy rejection and removes the temporary field', async () => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
  Object.defineProperty(document, 'execCommand', { configurable: true, value: () => false });
  await expect(copyText('复制内容')).rejects.toThrow('浏览器拒绝复制');
  expect(document.querySelector('textarea')).toBeNull();
});
