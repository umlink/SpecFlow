import { apiClient, apiError, expectApi } from '@/lib/api/client';
import { authResponseSchema } from '@/lib/auth/schemas';
import type { ChangePasswordInput, ResetCompleteInput } from './schemas';

/**
 * Both calls happen before a usable session exists (or discard it afterwards),
 * so the CSRF token and Origin are supplied explicitly.
 */
export async function changePassword(input: ChangePasswordInput, csrfToken: string): Promise<void> {
  const result = await apiClient.POST('/api/auth/change-password', {
    body: { currentPassword: input.currentPassword, newPassword: input.newPassword },
    params: { header: { Origin: window.location.origin, 'X-CSRF-Token': csrfToken } },
  });
  expectApi(result, authResponseSchema);
}

export async function completePasswordReset(
  input: ResetCompleteInput,
  csrfToken: string,
): Promise<void> {
  const result = await apiClient.POST('/api/auth/password-resets/complete', {
    body: { token: input.token, newPassword: input.newPassword },
    params: { header: { Origin: window.location.origin, 'X-CSRF-Token': csrfToken } },
  });
  if (!result.response.ok) throw apiError(result.response.status, result.error);
}
