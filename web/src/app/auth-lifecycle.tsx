import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { bootstrapSession, subscribeSessionEvents } from '@/lib/auth/session';

export function AuthLifecycle() {
  const client = useQueryClient();
  useEffect(() => {
    const unsubscribe = subscribeSessionEvents((event) => {
      if (event.type === 'access-denied') {
        const queryKey = event.tenantId
          ? event.projectId
            ? ['tenant', event.tenantId, 'project', event.projectId]
            : ['tenant', event.tenantId]
          : ['tenant'];
        const queries = client.getQueryCache().findAll({ queryKey });
        void client.cancelQueries({ queryKey }, { silent: true, revert: false });
        for (const query of queries) {
          if (query.getObserversCount() === 0) {
            client.removeQueries({ queryKey: query.queryKey, exact: true });
          } else {
            // Keep active observers attached to an explicit error. Removing an
            // in-flight query here destroys its error transition and leaves a
            // loading screen; preserving data could reveal revoked content.
            query.setState({
              data: undefined,
              dataUpdatedAt: 0,
              error: event.error,
              status: 'error',
              fetchStatus: 'idle',
            });
          }
        }
      } else {
        client.clear();
      }
    });
    // StrictMode duplicate mounts share the same bootstrap promise in session.
    void bootstrapSession().catch(() => undefined);
    return unsubscribe;
  }, [client]);
  return null;
}
