const organization = (tenantId: string) => '/organizations/' + encodeURIComponent(tenantId);

export const paths = {
  home: '/',
  login: '/login',
  register: '/register',
  invitationAccept: '/invitations/accept',
  passwordReset: '/password-reset',
  platform: '/platform',
  organizations: '/organizations',
  workbench: (tenantId: string) => organization(tenantId) + '/workbench',
  myTime: (tenantId: string) => organization(tenantId) + '/my-time',
  notifications: (tenantId: string) => organization(tenantId) + '/notifications',
  settings: (tenantId: string) => organization(tenantId) + '/settings',
  developerAccess: (tenantId: string) => organization(tenantId) + '/developer-access',
  search: (tenantId: string) => organization(tenantId) + '/search',
  ai: (tenantId: string) => organization(tenantId) + '/ai',
  projects: (tenantId: string) => organization(tenantId) + '/projects',
  attachment: (tenantId: string, projectId: string, attachmentId: string, name: string) =>
    organization(tenantId) +
    '/projects/' +
    encodeURIComponent(projectId) +
    '/attachments/' +
    encodeURIComponent(attachmentId) +
    '?name=' +
    encodeURIComponent(name),
  project: (tenantId: string, projectId: string) =>
    organization(tenantId) + '/projects/' + encodeURIComponent(projectId),
  tasks: (tenantId: string, projectId: string) =>
    organization(tenantId) + '/projects/' + encodeURIComponent(projectId) + '/tasks',
  requirements: (tenantId: string, projectId: string) =>
    organization(tenantId) + '/projects/' + encodeURIComponent(projectId) + '/requirements',
  risks: (tenantId: string, projectId: string) =>
    organization(tenantId) + '/projects/' + encodeURIComponent(projectId) + '/risks',
  projectTime: (tenantId: string, projectId: string) =>
    organization(tenantId) + '/projects/' + encodeURIComponent(projectId) + '/time',
  requirement: (tenantId: string, projectId: string, requirementId: string) =>
    organization(tenantId) +
    '/projects/' +
    encodeURIComponent(projectId) +
    '/requirements/' +
    encodeURIComponent(requirementId),
  requirementBreakdown: (tenantId: string, projectId: string, requirementId: string) =>
    organization(tenantId) +
    '/projects/' +
    encodeURIComponent(projectId) +
    '/requirements/' +
    encodeURIComponent(requirementId) +
    '/breakdown',
  task: (tenantId: string, projectId: string, taskId: string) =>
    organization(tenantId) +
    '/projects/' +
    encodeURIComponent(projectId) +
    '/tasks/' +
    encodeURIComponent(taskId),
  defects: (tenantId: string, projectId: string) =>
    organization(tenantId) + '/projects/' + encodeURIComponent(projectId) + '/defects',
  defect: (tenantId: string, projectId: string, defectId: string) =>
    organization(tenantId) +
    '/projects/' +
    encodeURIComponent(projectId) +
    '/defects/' +
    encodeURIComponent(defectId),
  report: (tenantId: string, projectId: string, reportId: string) =>
    organization(tenantId) +
    '/projects/' +
    encodeURIComponent(projectId) +
    '/reports/' +
    encodeURIComponent(reportId),
  iteration: (tenantId: string, projectId: string, iterationId: string) =>
    organization(tenantId) +
    '/projects/' +
    encodeURIComponent(projectId) +
    '/iterations/' +
    encodeURIComponent(iterationId),
  testCases: (tenantId: string, projectId: string) =>
    organization(tenantId) + '/projects/' + encodeURIComponent(projectId) + '/test-cases',
};

/** Only same-origin absolute paths are honoured so redirect parameters cannot escape. */
export function safeInternalPath(value: string | null | undefined): string | null {
  if (
    !value ||
    value.length > 8192 ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\') ||
    Array.from(value).some((character) => character.charCodeAt(0) <= 32)
  )
    return null;
  try {
    const url = new URL(value, 'https://internal.invalid');
    if (
      url.origin !== 'https://internal.invalid' ||
      url.pathname.startsWith('//') ||
      /%2f|%5c/i.test(url.pathname)
    )
      return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}
