export const paths = {
  home: '/',
  login: '/login',
  organizations: '/organizations',
  workbench: (tenantId: string) => '/organizations/' + encodeURIComponent(tenantId) + '/workbench',
};
