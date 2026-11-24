import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { TruncatedText } from './truncated-text';

const title = '测试一条会被列宽截断的任务名称';

it('reads the clipped text node, shows the full title and keeps the original button action', async () => {
  const user = userEvent.setup();
  const open = vi.fn();
  render(
    <TruncatedText text={title} render={<button type="button" onClick={open} />}>
      <span data-overflow-text>{title}</span>
      <span>标签</span>
    </TruncatedText>,
  );
  const text = screen.getByText(title);
  Object.defineProperties(text, {
    clientWidth: { value: 120 },
    scrollWidth: { value: 240 },
  });

  const trigger = screen.getByRole('button');
  await user.tab();
  expect(trigger).toHaveFocus();
  expect(await screen.findByRole('tooltip')).toHaveTextContent(title);
  await user.click(trigger);
  expect(open).toHaveBeenCalledOnce();
});

it('does not show redundant full-text hints when the text fits', async () => {
  const user = userEvent.setup();
  render(<TruncatedText text="短名称" />);
  const text = screen.getByText('短名称');
  Object.defineProperties(text, {
    clientWidth: { value: 120 },
    scrollWidth: { value: 120 },
  });

  await user.tab();
  expect(text).toHaveFocus();
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});
