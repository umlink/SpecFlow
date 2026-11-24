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

/** Only an explicit form submission marks its own control busy. */
export function useQuerySubmit(committed: string, draft: string, isFetching: boolean) {
  const [submission, setSubmission] = useState<{ from: string; to: string } | null>(null);
  const next = draft.trim();
  const pending = submission?.to === committed && isFetching;
  if (submission && committed !== submission.from && !pending) setSubmission(null);

  function submit(apply: () => void) {
    if (next === committed || submission?.to === next) return;
    setSubmission({ from: committed, to: next });
    apply();
  }

  return { pending: pending && next === committed, submit };
}
