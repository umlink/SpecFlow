import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { specflowSetupMarkdown, isLegacyMcpGuide } from './specflow-setup';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { MarkdownPreview } from '@/components/business/markdown-preview';
import { tenantGuidesQuery, tenantGuideQuery } from './guides-api';
import { guideContext, renderGuideTemplate, renderGuideDocument } from './guide-template';

function ClientGuides({ tenantId, token }: { tenantId: string; token: string | null }) {
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState('');
  const list = useQuery(tenantGuidesQuery(tenantId, page));
  const items = list.data?.items ?? [];
  const id = items.some((item) => item.id === selected) ? selected : (items[0]?.id ?? '');
  const detail = useQuery(tenantGuideQuery(tenantId, id));
  if (list.isPending) return <p role="status">正在加载接入教程…</p>;
  if (list.isError)
    return (
      <div role="alert">
        接入教程列表加载失败。
        <Button variant="secondary" onClick={() => void list.refetch()}>
          重试
        </Button>
      </div>
    );
  if (!items.length)
    return (
      <p className="text-sm text-muted-foreground">暂无已启用的接入教程，请联系平台管理员维护。</p>
    );
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor="developer-guide-client" className="text-sm font-medium">
            编码助手客户端
          </label>
          <select
            id="developer-guide-client"
            className="h-9 max-w-full rounded-lg border bg-background px-3 text-sm"
            value={id}
            onChange={(event) => setSelected(event.target.value)}
          >
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>
            上一页教程
          </Button>
          <Button
            variant="secondary"
            disabled={(page + 1) * 20 >= list.data.total}
            onClick={() => setPage(page + 1)}
          >
            下一页教程
          </Button>
        </div>
      </div>
      {detail.isPending ? (
        <p role="status">正在加载教程正文…</p>
      ) : detail.isError ? (
        <div role="alert">
          教程可能已停用或当前不可访问，请刷新列表。
          <Button
            variant="secondary"
            onClick={() => {
              void list.refetch();
              void detail.refetch();
            }}
          >
            重新加载教程
          </Button>
        </div>
      ) : (
        <article className="min-w-0" aria-label={detail.data.name + '接入教程'}>
          <p className="mb-4 text-xs text-muted-foreground">
            更新于 {new Date(detail.data.updatedAt).toLocaleString()}
          </p>
          {isLegacyMcpGuide(detail.data.markdown + JSON.stringify(detail.data.documents ?? {})) ? (
            <Alert>
              <AlertTitle>此旧 MCP 教程已停用</AlertTitle>
              <AlertDescription>
                请使用上方的 SpecFlow 安装与登录说明。平台管理员可更新该客户端教程。
              </AlertDescription>
            </Alert>
          ) : (
            <MarkdownPreview
              document={renderGuideDocument(
                detail.data.documents?.markdown,
                guideContext(tenantId, token),
              )}
              source={renderGuideTemplate(detail.data.markdown, guideContext(tenantId, token))}
            />
          )}
        </article>
      )}
    </div>
  );
}

export function DeveloperClientSetup({
  tenantId,
  token,
}: {
  tenantId: string;
  token: string | null;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <MarkdownPreview source={specflowSetupMarkdown(guideContext(tenantId, null))} />
      <ClientGuides tenantId={tenantId} token={token} />
    </div>
  );
}
