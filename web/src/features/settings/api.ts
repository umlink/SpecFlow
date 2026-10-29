import { apiClient, expectApi, readApi } from '@/lib/api/client';
import { settingsPatch, tenantSettingsSchema } from './schemas';
import type { TenantSettings, TenantSettingsForm } from './schemas';

const settingsPath = '/api/tenants/{tenantId}/settings' as const;
export function getTenantSettings(tenantId: string, signal: AbortSignal): Promise<TenantSettings> {
  return readApi(
    () => apiClient.GET(settingsPath, { params: { path: { tenantId } }, signal }),
    tenantSettingsSchema,
  );
}
export async function updateTenantSettings(
  tenantId: string,
  settings: TenantSettings,
  values: TenantSettingsForm,
): Promise<TenantSettings> {
  const result = await apiClient.PATCH(settingsPath, {
    params: { path: { tenantId } },
    body: settingsPatch(settings, values),
  });
  return expectApi(result, tenantSettingsSchema);
}
