import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useSession } from '@/lib/auth/session';
import { paths } from '@/lib/paths';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { aiAvailabilityQuery, featureAvailability } from './availability';
import type { AiFeature } from './availability';

const explanations: Record<
  string,
  { text: string; tab?: 'overview' | 'providers' | 'features' | 'usage' }
> = {
  AI_DISABLED: { text: '组织尚未启用 AI，手工操作仍可继续。', tab: 'overview' },
  AI_FEATURE_DISABLED: { text: '组织已关闭这项 AI 能力。', tab: 'features' },
  AI_NOT_CONFIGURED: { text: '尚未配置 AI 提供商、模型或上下文限制。', tab: 'features' },
  AI_PROVIDER_DISABLED: { text: '当前 AI 提供商已停用。', tab: 'providers' },
  AI_CONFIGURATION_UNAVAILABLE: {
    text: '当前模型配置不可用，请检查提供商与模型。',
    tab: 'features',
  },
  AI_QUOTA_EXCEEDED: { text: '本月 AI 用量已达组织额度。', tab: 'usage' },
  AI_ENCRYPTION_UNAVAILABLE: { text: '部署的 AI 加密配置不可用，请联系部署负责人。' },
};
export function aiUnavailableMessage(reason: string | null): string {
  return explanations[reason ?? '']?.text ?? 'AI 暂不可用，请重新检查或联系组织管理员。';
}
export function aiFailureMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'AI 请求未完成，请检查网络并回查原请求。';
  const reasons: Partial<Record<number, string>> = {
    [serverErrorCodes.AI_DISABLED]: 'AI_DISABLED',
    [serverErrorCodes.AI_FEATURE_DISABLED]: 'AI_FEATURE_DISABLED',
    [serverErrorCodes.AI_NOT_CONFIGURED]: 'AI_NOT_CONFIGURED',
    [serverErrorCodes.AI_PROVIDER_DISABLED]: 'AI_PROVIDER_DISABLED',
    [serverErrorCodes.AI_CONFIGURATION_INVALID]: 'AI_CONFIGURATION_UNAVAILABLE',
    [serverErrorCodes.AI_ENCRYPTION_UNAVAILABLE]: 'AI_ENCRYPTION_UNAVAILABLE',
    [serverErrorCodes.AI_QUOTA_EXCEEDED]: 'AI_QUOTA_EXCEEDED',
  };
  const reason = typeof error.code === 'number' ? reasons[error.code] : undefined;
  return reason ? aiUnavailableMessage(reason) : error.message;
}
export function AiAvailabilityNotice({
  tenantId,
  feature,
}: {
  tenantId: string;
  feature: AiFeature;
}) {
  const query = useQuery(aiAvailabilityQuery(tenantId));
  const session = useSession();
  const role = session.tenants.find((tenant) => tenant.id === tenantId)?.role;
  const canManage = role === 'owner' || role === 'admin';
  const gate = featureAvailability(query.data, feature);
  if (gate.available && !query.isError) return null;
  const explanation = explanations[gate.reason ?? ''];
  return (
    <Alert>
      <AlertTitle>
        {query.isPending ? '正在检查 AI 能力' : query.isError ? 'AI 能力检查失败' : 'AI 当前不可用'}
      </AlertTitle>
      <AlertDescription>
        {!query.isPending && (
          <p>
            {query.isError
              ? '暂时无法确认 AI 是否可用，手工功能不受影响。'
              : aiUnavailableMessage(gate.reason)}
            {!query.isError && explanation?.tab && !canManage ? ' 请联系组织管理员处理。' : ''}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {!query.isPending && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              重新检查
            </Button>
          )}
          {!query.isPending && !query.isError && canManage && explanation?.tab && (
            <Button
              size="sm"
              variant="secondary"
              render={<Link to={`${paths.ai(tenantId)}?tab=${explanation.tab}`} />}
            >
              前往 AI {explanation.tab === 'usage' ? '用量' : '设置'}
            </Button>
          )}
        </div>
      </AlertDescription>
    </Alert>
  );
}
