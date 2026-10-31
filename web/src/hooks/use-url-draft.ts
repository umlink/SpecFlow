import { useState } from 'react';

/** A URL change replaces the draft; typing alone does not update the URL. */
export function useUrlDraft(committed: string) {
  const [state, setState] = useState({ source: committed, value: committed });
  if (state.source !== committed) setState({ source: committed, value: committed });
  return [
    state.source === committed ? state.value : committed,
    (value: string) => setState({ source: committed, value }),
  ] as const;
}
