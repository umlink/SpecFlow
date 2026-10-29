import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty';

export function NotFoundPage() {
  return (
    <main className="mx-auto flex min-h-svh max-w-lg items-center px-6">
      <Empty>
        <EmptyHeader>
          <EmptyTitle>
            <h1>页面不存在</h1>
          </EmptyTitle>
          <EmptyDescription>这个地址可能已变更，返回工作台继续。</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button render={<Link to="/" />} nativeButton={false}>
            返回首页
          </Button>
        </EmptyContent>
      </Empty>
    </main>
  );
}
export function RouteErrorPage() {
  return (
    <main className="mx-auto flex min-h-svh max-w-lg items-center px-6" role="alert">
      <Empty>
        <EmptyHeader>
          <EmptyTitle>
            <h1>页面暂时无法打开</h1>
          </EmptyTitle>
          <EmptyDescription>请重新打开页面。如果问题持续，请联系管理员。</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button render={<a href="/" aria-label="重新打开首页" />} nativeButton={false}>
            重新打开首页
          </Button>
        </EmptyContent>
      </Empty>
    </main>
  );
}
