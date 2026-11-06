import { createBrowserRouter } from 'react-router';
import { AuthGate, RootLanding, TenantScopeGate } from './layouts/session-gates';
import { WorkspaceLayout } from './layouts/workspace-layout';
import { developerAccessRoute, projectsRoute, workbenchRoute } from './navigation';
import { NotFoundPage, RouteErrorPage } from './pages/status-pages';
import { settingsNavigation } from '@/features/settings/settings-navigation';

export const router = createBrowserRouter([
  {
    path: '/register',
    lazy: async () => ({
      Component: (await import('@/features/auth/pages/register-page')).RegisterPage,
    }),
    errorElement: <RouteErrorPage />,
  },
  {
    path: '/invitations/accept',
    lazy: async () => ({
      Component: (await import('@/features/auth/pages/invitation-accept-page'))
        .InvitationAcceptPage,
    }),
    errorElement: <RouteErrorPage />,
  },
  {
    path: '/password-reset',
    lazy: async () => ({
      Component: (await import('@/features/account/password-reset-page')).PasswordResetPage,
    }),
    errorElement: <RouteErrorPage />,
  },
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
        path: '/platform',
        lazy: async () => ({
          Component: (await import('@/features/platform/platform-page')).PlatformPage,
        }),
      },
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
            path: '/organizations/:tenantId/projects/:projectId/attachments/:attachmentId',
            lazy: async () => ({
              Component: (await import('@/features/work-items/attachment-page')).AttachmentPage,
            }),
          },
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
              {
                path: '/organizations/:tenantId/my-time',
                lazy: async () => ({
                  Component: (await import('@/features/timesheets/my-time-page')).MyTimePage,
                }),
              },
              {
                path: developerAccessRoute.path,
                handle: developerAccessRoute,
                lazy: async () => ({
                  Component: (await import('@/features/developer-access/developer-access-page'))
                    .DeveloperAccessPage,
                }),
              },
              {
                path: '/organizations/:tenantId/notifications',
                lazy: async () => ({
                  Component: (await import('@/features/notifications/notification-list-page'))
                    .NotificationListPage,
                }),
              },
              {
                path: settingsNavigation[1].path,
                handle: settingsNavigation[1],
                lazy: async () => ({
                  Component: (await import('@/features/ai/ai-settings-page')).AiSettingsPage,
                }),
              },
              {
                path: '/organizations/:tenantId/search',
                lazy: async () => ({
                  Component: (await import('@/features/search/search-page')).SearchPage,
                }),
              },
              {
                path: settingsNavigation[0].path,
                handle: settingsNavigation[0],
                lazy: async () => ({
                  Component: (await import('@/features/settings/tenant-settings-page'))
                    .TenantSettingsPage,
                }),
              },
              {
                path: projectsRoute.path,
                handle: projectsRoute,
                lazy: async () => ({
                  Component: (await import('@/features/projects/project-list-page'))
                    .ProjectListPage,
                }),
              },
              {
                path: '/organizations/:tenantId/projects/:projectId',
                lazy: async () => ({
                  Component: (await import('@/features/projects/project-workspace-layout'))
                    .ProjectWorkspaceLayout,
                }),
                children: [
                  {
                    index: true,
                    lazy: async () => ({
                      Component: (await import('@/features/projects/project-overview-page'))
                        .ProjectOverviewPage,
                    }),
                  },
                  {
                    path: 'time',
                    lazy: async () => ({
                      Component: (await import('@/features/timesheets/project-time-page'))
                        .ProjectTimePage,
                    }),
                  },
                  {
                    path: 'reports',
                    lazy: async () => ({
                      Component: (await import('@/features/reports/weekly-report-list-page'))
                        .WeeklyReportListPage,
                    }),
                  },
                  {
                    path: 'reports/:reportId',
                    lazy: async () => ({
                      Component: (await import('@/features/reports/weekly-report-detail-page'))
                        .WeeklyReportDetailPage,
                    }),
                  },
                  {
                    path: 'settings',
                    lazy: async () => ({
                      Component: (await import('@/features/projects/project-settings-page'))
                        .ProjectSettingsPage,
                    }),
                  },
                  {
                    path: 'requirements',
                    lazy: async () => ({
                      Component: (await import('@/features/requirements/requirement-list-page'))
                        .RequirementListPage,
                    }),
                  },
                  {
                    path: 'requirements/:requirementId',
                    lazy: async () => ({
                      Component: (await import('@/features/requirements/requirement-detail-page'))
                        .RequirementDetailPage,
                    }),
                  },
                  {
                    path: 'requirements/:requirementId/breakdown',
                    lazy: async () => ({
                      Component: (await import('@/features/requirements/breakdown-page'))
                        .BreakdownPage,
                    }),
                  },
                  {
                    path: 'risks',
                    lazy: async () => ({
                      Component: (await import('@/features/risks/risk-list-page')).RiskListPage,
                    }),
                  },
                  {
                    path: 'test-cases',
                    lazy: async () => ({
                      Component: (await import('@/features/testing/test-cases-page')).TestCasesPage,
                    }),
                  },
                  {
                    path: 'defects',
                    lazy: async () => ({
                      Component: (await import('@/features/defects/defect-list-page'))
                        .DefectListPage,
                    }),
                  },
                  {
                    path: 'defects/:defectId',
                    lazy: async () => ({
                      Component: (await import('@/features/defects/defect-detail-page'))
                        .DefectDetailPage,
                    }),
                  },
                  {
                    path: 'iterations',
                    lazy: async () => ({
                      Component: (await import('@/features/iterations/iteration-list-page'))
                        .IterationListPage,
                    }),
                  },
                  {
                    path: 'iterations/:iterationId',
                    lazy: async () => ({
                      Component: (await import('@/features/iterations/iteration-detail-page'))
                        .IterationDetailPage,
                    }),
                  },
                  {
                    path: 'tasks',
                    lazy: async () => ({
                      Component: (await import('@/features/tasks/task-list-page')).TaskListPage,
                    }),
                  },
                  {
                    path: 'tasks/:taskId',
                    lazy: async () => ({
                      Component: (await import('@/features/tasks/task-detail-redirect'))
                        .TaskDetailRedirect,
                    }),
                  },
                ],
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
          path: '/design-preview/project-overview',
          lazy: async () => ({
            Component: (await import('../features/design-preview/pages/06-project-overview-v4'))
              .ProjectOverviewPreviewV4,
          }),
          errorElement: <RouteErrorPage />,
        },
        {
          path: '/design-preview/project-overview-v3',
          lazy: async () => ({
            Component: (await import('../features/design-preview/pages/06-project-overview-v3'))
              .ProjectOverviewPreviewV3,
          }),
          errorElement: <RouteErrorPage />,
        },
        {
          path: '/design-preview/project-overview-v2',
          lazy: async () => ({
            Component: (await import('../features/design-preview/pages/06-project-overview-v2'))
              .ProjectOverviewPreviewV2,
          }),
          errorElement: <RouteErrorPage />,
        },
        {
          path: '/design-preview/project-overview-v1',
          lazy: async () => ({
            Component: (await import('../features/design-preview/pages/06-project-overview-v1'))
              .ProjectOverviewPreview,
          }),
          errorElement: <RouteErrorPage />,
        },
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
