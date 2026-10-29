const organization = (tenantId: string) => '/organizations/' + encodeURIComponent(tenantId);

export const paths = {
  home: '/',
  login: '/login',
  organizations: '/organizations',
  workbench: (tenantId: string) => organization(tenantId) + '/workbench',
  myTime: (tenantId: string) => organization(tenantId) + '/my-time',
  notifications: (tenantId: string) => organization(tenantId) + '/notifications',
  settings: (tenantId: string) => organization(tenantId) + '/settings',
  projects: (tenantId: string) => organization(tenantId) + '/projects',
  project: (tenantId: string, projectId: string) =>
    organization(tenantId) + '/projects/' + encodeURIComponent(projectId),
  requirement: (tenantId: string, projectId: string, requirementId: string) =>
    organization(tenantId) +
    '/projects/' +
    encodeURIComponent(projectId) +
    '/requirements/' +
    encodeURIComponent(requirementId),
  task: (tenantId: string, projectId: string, taskId: string) =>
    organization(tenantId) +
    '/projects/' +
    encodeURIComponent(projectId) +
    '/tasks/' +
    encodeURIComponent(taskId),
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
};
