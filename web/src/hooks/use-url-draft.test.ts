import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useUrlDraft } from './use-url-draft';

it('preserves unsent typing until URL navigation and resets even when returning to the original URL', () => {
  const { result, rerender } = renderHook(({ committed }) => useUrlDraft(committed), {
    initialProps: { committed: 'FLOW-T-1' },
  });
  act(() => result.current[1]('unsent'));
  expect(result.current[0]).toBe('unsent');
  rerender({ committed: 'FLOW-T-2' });
  expect(result.current[0]).toBe('FLOW-T-2');
  rerender({ committed: 'FLOW-T-1' });
  expect(result.current[0]).toBe('FLOW-T-1');
});
