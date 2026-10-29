import { createBrowserRouter } from 'react-router';
import { AuthGate, RootLanding, TenantScopeGate } from './layouts/session-gates';
import { WorkspaceLayout } from './layouts/workspace-layout';
import { workbenchRoute } from './navigation';
import { NotFoundPage, RouteErrorPage } from './pages/status-pages';

export const router = createBrowserRouter([
  {
    path: '/login',
    lazy: async () => ({ Component: (await import('@/features/auth/pages/login-page')).LoginPage }),
    errorElement: <RouteErrorPage />,
  },
  {
    element: <AuthGate />,
    errorElement: <RouteErrorPage />,
    children: [
      { path: '/', element: <RootLanding /> },
      {
        path: '/organizations',
        lazy: async () => ({
          Component: (await import('@/features/auth/pages/organizations-page')).OrganizationsPage,
        }),
      },
      {
        element: <TenantScopeGate />,
        children: [
          {
            element: <WorkspaceLayout />,
            children: [
              {
                path: workbenchRoute.path,
                handle: workbenchRoute,
                lazy: async () => ({
                  Component: (await import('./pages/workbench-route-page')).WorkbenchRoutePage,
                }),
              },
            ],
          },
        ],
      },
    ],
  },
  ...(import.meta.env.DEV
    ? [
        {
          path: '/design-preview/:screen?',
          lazy: async () => ({
            Component: (await import('../features/design-preview/preview-shell')).DesignPreview,
          }),
          errorElement: <RouteErrorPage />,
        },
      ]
    : []),
  { path: '*', element: <NotFoundPage />, errorElement: <RouteErrorPage /> },
]);
