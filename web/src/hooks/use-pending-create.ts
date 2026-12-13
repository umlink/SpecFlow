import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { ApiError, isWriteOutcomeUnknown } from '@/lib/api/client';
import { createPendingWrite, isPendingWriteExpired, usePendingWrite } from './use-pending-write';

export function usePendingCreate<T, R>(
  scope: string,
  schema: z.ZodType<T>,
  create: (values: T, key: string) => Promise<R>,
) {
  const [pending, save] = usePendingWrite(scope, z.object({ key: z.uuid(), values: schema }));
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const mutation = useMutation({
    mutationFn: ({ values, key }: { values: T; key: string }) => create(values, key),
    retry: false,
  });

  async function submit(values: T) {
    if (lock.current) return;
    if (pending && isPendingWriteExpired(pending)) {
      setError('原提交已超过可重试期限，请先核对提交结果。');
      return;
    }
    lock.current = true;
    setError(null);
    const record = pending ?? createPendingWrite({ values, key: crypto.randomUUID() });
    if (!pending) save(record);
    try {
      const result = await mutation.mutateAsync(record.request);
      save(null);
      return result;
    } catch (cause) {
      // A failed replay cannot prove that the original request was rejected.
      if (!pending && !isWriteOutcomeUnknown(cause)) {
        save(null);
        setError(cause instanceof ApiError ? cause.message : '提交未完成，请检查输入。');
      } else {
        setError('提交结果待确认。请重试原提交，收起后仍可继续核对。');
      }
    } finally {
      lock.current = false;
    }
  }
  return {
    submit,
    pending: pending?.request.values,
    saving: mutation.isPending,
    expired: Boolean(pending && isPendingWriteExpired(pending)),
    clearExpired: () => {
      if (pending && isPendingWriteExpired(pending)) save(null);
    },
    error,
    dismiss: () => setError(null),
  };
}
