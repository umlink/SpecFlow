export function guideContext(tenantId: string) {
  return {
    mcpUrl: window.location.origin + '/api/mcp',
    skillDownloadUrl: window.location.origin + '/skills/aiflow-development/SKILL.md',
    tenantId,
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
      default:
        return original;
    }
  });
}
