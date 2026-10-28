import { createBrowserRouter } from 'react-router';
import { Link } from 'react-router';

function HomePage() {
  return (
    <main className="mx-auto flex min-h-svh max-w-4xl flex-col justify-center gap-4 px-8 py-16">
      <p className="text-sm font-medium tracking-widest text-muted-foreground">AIFlow</p>
      <h1 className="text-4xl font-semibold tracking-tight">让团队协作更有条理</h1>
      <p className="max-w-xl leading-7 text-muted-foreground">
        在这里，让想法、计划与行动连接起来。
      </p>
      {import.meta.env.DEV && (
        <Link className="text-sm underline underline-offset-4" to="/design-preview/workbench">
          查看关键页面设计预览
        </Link>
      )}
    </main>
  );
}

function NotFoundPage() {
  return (
    <main className="mx-auto flex min-h-svh max-w-4xl flex-col justify-center gap-4 px-8">
      <h1 className="text-3xl font-semibold">页面不存在</h1>
      <Link className="underline underline-offset-4" to="/">
        返回首页
      </Link>
    </main>
  );
}

function RouteErrorPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-4 px-8 py-16" role="alert">
      <h1 className="text-2xl font-semibold">页面暂时无法打开</h1>
      <a className="underline underline-offset-4" href="/">
        重新打开首页
      </a>
    </main>
  );
}

export const router = createBrowserRouter([
  { path: '/', element: <HomePage />, errorElement: <RouteErrorPage /> },
  ...(import.meta.env.DEV
    ? [
        {
          path: '/design-preview/:screen?',
          lazy: async () => {
            const { DesignPreview } = await import('../features/design-preview/preview-shell');
            return { Component: DesignPreview };
          },
          errorElement: <RouteErrorPage />,
        },
      ]
    : []),
  { path: '*', element: <NotFoundPage />, errorElement: <RouteErrorPage /> },
]);
