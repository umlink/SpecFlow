import { richDocumentSchema, type RichDocument } from '@/lib/rich-text';
export function guideContext(tenantId: string) {
  return {
    platformUrl: window.location.origin,
    mcpUrl: 'MCP 已禁用，请使用 SpecFlow REST',
    skillDownloadUrl: window.location.origin + '/skills/specflow/SKILL.md',
    // Historical server templates still accept this variable; never emit a deleted script URL.
    skillScriptDownloadUrl: '旧脚本接入已停用，请使用完整 Skill 文档包',
    tenantId,
    // Tutorials never materialize credentials; only the explicit token list offers copying.
    token:
      '运行 $specflow 登录 通过安全输入提供网页接入配置 JSON，保存到项目 .specflow/config.json',
  };
}
/** Deliberately one-pass and allowlisted; shell ${VARS} and Markdown remain plain text. */
export function renderGuideTemplate(
  source: string,
  context: ReturnType<typeof guideContext>,
): string {
  return source.replace(/\{\{([^{}]*)\}\}/g, (original: string, key: string) => {
    switch (key.trim()) {
      case 'platformUrl':
        return context.platformUrl;
      case 'skillScriptDownloadUrl':
        return context.skillScriptDownloadUrl;
      case 'mcpUrl':
        return context.mcpUrl;
      case 'skillDownloadUrl':
        return context.skillDownloadUrl;
      case 'tenantId':
        return context.tenantId;
      case 'token':
        return context.token;
      default:
        return original;
    }
  });
}

export function renderGuideDocument(
  document: RichDocument | undefined,
  context: ReturnType<typeof guideContext>,
): RichDocument | undefined {
  if (!document) return undefined;
  const visit = (value: unknown): unknown => {
    if (typeof value === 'string') return renderGuideTemplate(value, context);
    if (Array.isArray(value)) return value.map(visit);
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, visit(child)]));
    return value;
  };
  return richDocumentSchema.parse(visit(document));
}
