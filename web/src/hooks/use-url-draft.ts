import { useRef, useState } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

/** A URL change replaces the draft; typing alone does not update the URL. */
export function useUrlDraft(committed: string) {
  const [state, setState] = useState({ source: committed, value: committed });
  if (state.source !== committed) setState({ source: committed, value: committed });
  return [
    state.source === committed ? state.value : committed,
    (value: string) => setState({ source: committed, value }),
  ] as const;
}

/** Track the explicit read independently of background loads and the draft. */
export function useQuerySubmit() {
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);

  function submit(read: (client: QueryClient) => Promise<unknown>, apply?: () => void) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);

    // Start the read under the destination key before navigation so its observer joins it.
    const request = read(client);
    apply?.();
    void request
      .catch(() => {
        // Query state drives the existing page error feedback.
      })
      .finally(() => {
        inFlight.current = false;
        setPending(false);
      });
  }

  return { pending, submit };
}
