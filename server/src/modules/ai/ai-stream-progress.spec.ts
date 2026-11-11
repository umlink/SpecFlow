import { afterEach, describe, expect, it, vi } from 'vitest';
import { streamProgress } from './ai-stream-progress.js';

afterEach(() => vi.restoreAllMocks());
describe('validated model progress publication', () => {
  it('does not block provider reads and flushes the latest snapshot inside the throttle window', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1000);
    let release: (() => void) | undefined;
    const validate = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const content = vi.fn(() => Promise.resolve());
    const progress = streamProgress(
      {
        signal: new AbortController().signal,
        started: async () => {},
        reset: async () => {},
        content,
        hasPreview: (text) => text.length > 1,
      },
      validate,
    );
    await progress.content('{');
    expect(validate).not.toHaveBeenCalled();
    await progress.content('first');
    await progress.content('first second');
    expect(validate).toHaveBeenCalledTimes(1);
    expect(content).not.toHaveBeenCalled();
    release?.();
    await progress.flush();
    expect(content).toHaveBeenLastCalledWith('first second');
    await progress.content('complete');
    expect(content).toHaveBeenCalledTimes(1);
    const final = progress.flush();
    await vi.waitFor(() => expect(validate).toHaveBeenCalledTimes(2));
    release?.();
    await final;
    expect(content.mock.calls).toEqual([['first second'], ['complete']]);
  });
  it('propagates a failed source/access check without leaking a preview', async () => {
    const failure = new Error('source changed');
    const content = vi.fn();
    const progress = streamProgress(
      {
        signal: new AbortController().signal,
        started: async () => {},
        reset: async () => {},
        content,
      },
      () => Promise.reject(failure),
    );
    await progress.content('unvalidated');
    await expect(progress.flush()).rejects.toBe(failure);
    expect(content).not.toHaveBeenCalled();
  });
  it('does not publish after cancellation while validation is pending', async () => {
    const abort = new AbortController();
    let release: (() => void) | undefined;
    const content = vi.fn();
    const progress = streamProgress(
      {
        signal: abort.signal,
        started: async () => {},
        reset: async () => {},
        content,
      },
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    await progress.content('partial');
    abort.abort();
    release?.();
    await expect(progress.flush()).rejects.toMatchObject({ name: 'AbortError' });
    expect(content).not.toHaveBeenCalled();
  });
});
