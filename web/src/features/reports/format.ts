import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { dateLabel } from '@/features/projects/format';

/** The server answers AI failures with a generic message; translate the codes the page can hit. */
const aiMessages: Record<number, string> = {
  [serverErrorCodes.AI_CONFIGURATION_INVALID]: '组织 AI 配置无效，请联系管理员检查提供商设置。',
  [serverErrorCodes.AI_DISABLED]: '组织尚未启用 AI，周报生成不可用；请联系管理员在设置中开启。',
  [serverErrorCodes.AI_ENCRYPTION_UNAVAILABLE]: '服务端缺少 AI 密钥加密配置，暂时无法调用模型。',
  [serverErrorCodes.AI_FEATURE_DISABLED]: '组织已关闭「项目周报」能力，请联系管理员开启。',
  [serverErrorCodes.AI_INPUT_NOT_ALLOWED]: '所选区间包含不允许外发的内容，请调整后重试。',
  [serverErrorCodes.AI_INPUT_TOO_LARGE]: '输入超出模型预算，请缩短区间后重试。',
  [serverErrorCodes.AI_NOT_CONFIGURED]: '尚未配置 AI 提供商或模型，请联系管理员完成配置。',
  [serverErrorCodes.AI_QUOTA_EXCEEDED]: '本月 AI 用量已达上限，请联系管理员调整配额。',
  [serverErrorCodes.AI_REQUEST_INVALIDATED]: '该生成请求已失效，请重新发起。',
  [serverErrorCodes.AI_TIMEOUT]: '模型响应超时，请稍后重试。',
  [serverErrorCodes.AI_PROVIDER_AUTH_FAILED]: '模型服务认证失败，请联系管理员检查 API Key。',
  [serverErrorCodes.AI_OUTPUT_INVALID]: '模型输出不符合要求，请重试或联系管理员检查提示词。',
  [serverErrorCodes.AI_RESPONSE_TOO_LARGE]: '模型输出超出限制，请缩短区间或调整最大输出 token。',
};
export function generationErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return '生成未完成，请稍后重试。';
  const mapped = typeof error.code === 'number' ? aiMessages[error.code] : undefined;
  if (mapped) return mapped;
  if (error.status === 403 || error.status === 404) return '当前项目或内容已不可用，无法生成周报。';
  if (error.status === 409) return '生成请求与已有记录冲突，请刷新后重新发起。';
  return error.message;
}
export function rangeLabel(start: string, end: string): string {
  return `${dateLabel(start)} – ${dateLabel(end)}`;
}
export function providerLabel(provider: string | null, model: string | null): string {
  if (!provider && !model) return '未记录模型';
  if (!model) return provider ?? '未记录模型';
  if (!provider) return model;
  return `${provider} · ${model}`;
}
export function generatedAtLabel(value: string, timezone: string): string {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timezone,
  }).format(new Date(value));
}
