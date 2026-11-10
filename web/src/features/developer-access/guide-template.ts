import { richDocumentSchema, type RichDocument } from '@/lib/rich-text';
export function guideContext(tenantId: string, token: string | null) {
  return {
    platformUrl: window.location.origin,
    mcpUrl: 'MCP 已禁用，请使用 SpecFlow REST',
    skillDownloadUrl: window.location.origin + '/skills/specflow/SKILL.md',
    skillScriptDownloadUrl: window.location.origin + '/skills/specflow/scripts/aiflow.mjs',
    tenantId,
    // Rendered in this browser for the owner only; the stored guide body never holds a token.
    token: token ?? 'afp_你的令牌',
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
