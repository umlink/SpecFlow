import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CopyCodeButton } from './copy-code-button';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function clipboard(writeText = vi.fn().mockResolvedValue(undefined)) {
  const { userAgent, platform } = window.navigator;
  vi.stubGlobal('navigator', { userAgent, platform, clipboard: { writeText } });
  return writeText;
}

it('copies the code alone and flips to a check, then restores', async () => {
  vi.useFakeTimers();
  const write = clipboard();
  render(<CopyCodeButton code="R-0001" />);
  const button = screen.getByRole('button', { name: '复制编码 R-0001' });
  fireEvent.click(button);
  await vi.waitFor(() => expect(write).toHaveBeenCalledWith('R-0001'));
  await vi.waitFor(() =>
    expect(screen.getByRole('button', { name: '已复制编码 R-0001' })).toBeInTheDocument(),
  );
  await act(async () => vi.advanceTimersByTimeAsync(2000));
  expect(screen.getByRole('button', { name: '复制编码 R-0001' })).toBeInTheDocument();
});

it('reports clipboard rejection and restores after the delay', async () => {
  vi.useFakeTimers();
  clipboard(vi.fn().mockRejectedValue(new Error('denied')));
  render(<CopyCodeButton code="R-0002" />);
  fireEvent.click(screen.getByRole('button', { name: '复制编码 R-0002' }));
  await vi.waitFor(() =>
    expect(screen.getByRole('button', { name: '复制失败，请手动复制' })).toBeInTheDocument(),
  );
  await act(async () => vi.advanceTimersByTimeAsync(2000));
  expect(screen.getByRole('button', { name: '复制编码 R-0002' })).toBeInTheDocument();
});
