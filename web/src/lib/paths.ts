const organization = (tenantId: string) => '/organizations/' + encodeURIComponent(tenantId);

export const paths = {
  home: '/',
  login: '/login',
  organizations: '/organizations',
  workbench: (tenantId: string) => organization(tenantId) + '/workbench',
  myTime: (tenantId: string) => organization(tenantId) + '/my-time',
  projects: (tenantId: string) => organization(tenantId) + '/projects',
  project: (tenantId: string, projectId: string) =>
    organization(tenantId) + '/projects/' + encodeURIComponent(projectId),
  iteration: (tenantId: string, projectId: string, iterationId: string) =>
    organization(tenantId) +
    '/projects/' +
    encodeURIComponent(projectId) +
    '/iterations/' +
    encodeURIComponent(iterationId),
};
