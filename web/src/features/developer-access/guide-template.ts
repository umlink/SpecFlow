export function guideContext(tenantId: string, token: string | null) {
  return {
    mcpUrl: window.location.origin + '/api/mcp',
    skillDownloadUrl: window.location.origin + '/skills/aiflow-development/SKILL.md',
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
