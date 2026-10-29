import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { applyBorderDepth, applyTheme, readBorderDepth, readTheme } from '@/lib/appearance';
import { AuthLifecycle } from './auth-lifecycle';

export function AppProviders({ children }: PropsWithChildren) {
  useEffect(() => {
    applyTheme(readTheme());
    applyBorderDepth(readBorderDepth());
  }, []);
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthLifecycle />
        {children}
      </TooltipProvider>
    </QueryClientProvider>
  );
}
