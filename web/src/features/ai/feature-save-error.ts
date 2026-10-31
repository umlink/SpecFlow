import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';

const messages: Partial<Record<number, string>> = {
  [serverErrorCodes.MODEL_LIMIT_UNKNOWN]:
    '服务器尚未登记此模型的上下文与输出限制，请联系部署负责人配置后重试。',
  [serverErrorCodes.AI_CONFIGURATION_INVALID]: '服务器的 AI 配置无效，请联系部署负责人检查配置。',
  [serverErrorCodes.AI_ORIGIN_NOT_ALLOWED]:
    '此模型服务地址未获部署环境授权，请联系部署负责人确认。',
  [serverErrorCodes.MODEL_OUTPUT_BUDGET_EXCEEDED]:
    '最大输出 token 超过此模型的允许上限，请降低后重试。',
  [serverErrorCodes.AI_NOT_CONFIGURED]: '启用能力前，请绑定已启用的提供商并填写模型标识。',
  [serverErrorCodes.AI_ENCRYPTION_UNAVAILABLE]:
    '服务器的 AI 密钥加密配置不可用，请联系部署负责人检查。',
  [serverErrorCodes.VERSION_CONFLICT]: '配置已被他人更新，本次输入已保留；请核对最新配置后重试。',
  [serverErrorCodes.FORBIDDEN]: '当前没有组织 AI 设置的管理权限，请联系组织管理员确认。',
  [serverErrorCodes.UNKNOWN_TEMPLATE_VARIABLE]: '提示词包含未知变量，请按可用变量列表修改后保存。',
  [serverErrorCodes.INVALID_TEMPLATE]: '提示词格式不正确，请检查变量占位符和内容长度。',
  [serverErrorCodes.FIELD_VALIDATION]: '配置参数不合法，请检查模型、温度和输出上限后重试。',
};

export function featureSaveError(error: unknown): string {
  if (error instanceof ApiError && typeof error.code === 'number') {
    const message = messages[error.code];
    if (message) return message;
  }
  return '配置保存未完成，本次输入已保留；请检查网络与访问资格后重试。';
}
