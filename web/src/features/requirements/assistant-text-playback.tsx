import { memo, useEffect, useSyncExternalStore } from 'react';
import { MarkdownPreview } from '@/components/business/markdown-preview';

const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });

/** One reply owns this buffer across its provisional/final message handoff. */
export function createAssistantTextPlayback() {
  let target = '';
  let characters: string[] = [];
  let cursor = 0;
  let visible = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const publish = () => {
    const next = characters.slice(0, cursor).join('');
    if (next === visible) return;
    visible = next;
    listeners.forEach((listener) => listener());
  };
  const schedule = () => {
    if (timer || !listeners.size || cursor >= characters.length) return;
    timer = setTimeout(() => {
      timer = undefined;
      // Small, regular steps; large backlogs catch up without a whole-paragraph jump.
      cursor = Math.min(
        characters.length,
        cursor + Math.max(1, Math.ceil((characters.length - cursor) / 100)),
      );
      publish();
      schedule();
    }, 20);
  };
  return {
    getSnapshot: () => visible,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      schedule();
      return () => {
        listeners.delete(listener);
        if (!listeners.size) stop();
      };
    },
    update: (text: string) => {
      if (text === target) return;
      if (!text.startsWith(target)) {
        // Final schema normalization may trim a leading newline from the preview.
        const retained = visible.trimStart();
        cursor = text.startsWith(retained) ? Array.from(segmenter.segment(retained)).length : 0;
      }
      target = text;
      characters = Array.from(segmenter.segment(text), (part) => part.segment);
      cursor = Math.min(cursor, characters.length);
      publish();
      schedule();
    },
    finish: () => {
      stop();
      cursor = characters.length;
      publish();
    },
    reset: () => {
      stop();
      target = '';
      characters = [];
      cursor = 0;
      publish();
    },
  };
}
export type AssistantTextPlayback = ReturnType<typeof createAssistantTextPlayback>;

/** Only the active reply rerenders per character; history and the composer stay still. */
export const AssistantStreamingMarkdown = memo(function AssistantStreamingMarkdown({
  playback,
  source,
}: {
  playback: AssistantTextPlayback;
  source: string;
}) {
  const visible = useSyncExternalStore(playback.subscribe, playback.getSnapshot);
  useEffect(() => {
    playback.update(source);
    if (document.visibilityState === 'hidden') playback.finish();
  }, [playback, source]);
  useEffect(() => {
    const finish = () => {
      if (document.visibilityState === 'hidden') playback.finish();
    };
    document.addEventListener('visibilitychange', finish);
    return () => {
      document.removeEventListener('visibilitychange', finish);
    };
  }, [playback]);
  return (
    <div data-slot="assistant-streaming-markdown">
      <MarkdownPreview source={visible} />
    </div>
  );
});
