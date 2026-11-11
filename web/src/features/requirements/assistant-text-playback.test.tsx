import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAssistantTextPlayback, AssistantStreamingMarkdown } from './assistant-text-playback';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
describe('assistant reply playback', () => {
  it('does not replay already visible text when final validation trims leading whitespace', () => {
    vi.useFakeTimers();
    const playback = createAssistantTextPlayback();
    const unsubscribe = playback.subscribe(() => {});
    playback.update('\n逐字回答');
    vi.advanceTimersByTime(60);
    expect(playback.getSnapshot()).toBe('\n逐字');
    playback.update('逐字回答');
    expect(playback.getSnapshot()).toBe('逐字');
    vi.advanceTimersByTime(20);
    expect(playback.getSnapshot()).toBe('逐字回');
    unsubscribe();
  });
  it('keeps a partially revealed reply when its preview is replaced by the saved message', () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const playback = createAssistantTextPlayback();
    const { rerender, unmount } = render(
      <AssistantStreamingMarkdown key="preview" playback={playback} source="预览字符继续显示" />,
    );
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(screen.getByText('预览字')).toBeVisible();
    rerender(
      <AssistantStreamingMarkdown
        key="saved"
        playback={playback}
        source="预览字符继续显示，这是最终内容。"
      />,
    );
    expect(screen.getByText('预览字')).toBeVisible();
    expect(screen.queryByText('预览字符继续显示，这是最终内容。')).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText('预览字符继续显示，这是最终内容。')).toBeVisible();
    unmount();
    // TipTap defers destruction by 1ms for StrictMode remounts; playback ticks are 20ms.
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(vi.getTimerCount()).toBe(0);
  });
  it('reveals a burst gradually, accepts appended chunks and keeps pace through final handoff', () => {
    vi.useFakeTimers();
    const buffer = createAssistantTextPlayback();
    const unsubscribe = buffer.subscribe(() => {});
    buffer.update('需求流程逐字显示');
    expect(buffer.getSnapshot()).toBe('');
    vi.advanceTimersByTime(60);
    expect(buffer.getSnapshot()).toBe('需求流');
    buffer.update('需求流程逐字显示，并继续补充。');
    vi.advanceTimersByTime(20);
    expect(buffer.getSnapshot()).toBe('需求流程');
    // Final message reuses this buffer, rather than replacing it with the whole reply.
    unsubscribe();
    const subscribeAgain = buffer.subscribe(() => {});
    expect(buffer.getSnapshot()).toBe('需求流程');
    vi.advanceTimersByTime(1000);
    expect(buffer.getSnapshot()).toBe('需求流程逐字显示，并继续补充。');
    subscribeAgain();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('keeps emoji graphemes intact and clears scheduled text on retry or cancellation', () => {
    vi.useFakeTimers();
    const buffer = createAssistantTextPlayback();
    const unsubscribe = buffer.subscribe(() => {});
    buffer.update('👨‍👩‍👧‍👦👍🏽完成');
    vi.advanceTimersByTime(20);
    expect(buffer.getSnapshot()).toBe('👨‍👩‍👧‍👦');
    buffer.reset();
    vi.advanceTimersByTime(1000);
    expect(buffer.getSnapshot()).toBe('');
    buffer.update('新的回答');
    vi.advanceTimersByTime(20);
    expect(buffer.getSnapshot()).toBe('新');
    unsubscribe();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('keeps explicit paced text delivery with reduced motion and releases subscriptions on unmount', () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const playback = createAssistantTextPlayback();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const { unmount, rerender } = render(
      <AssistantStreamingMarkdown playback={playback} source="完整回答" />,
    );
    act(() => {
      vi.advanceTimersByTime(20);
    });
    expect(screen.getByText('完')).toBeVisible();
    act(() => playback.reset());
    rerender(<AssistantStreamingMarkdown playback={playback} source="新的回答" />);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText('新的回答')).toBeVisible();
    unmount();
    // TipTap defers destruction by 1ms for StrictMode remounts; playback ticks are 20ms.
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(vi.getTimerCount()).toBe(0);
  });
});
