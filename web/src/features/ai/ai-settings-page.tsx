import { useQuery } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router';
import { AlertCircle, ShieldAlert } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ApiError } from '@/lib/api/client';
import { useSession } from '@/lib/auth/session';
import { aiAvailabilityQuery } from './availability';
import { AiFeaturesPanel } from './ai-features-panel';
import { AiOverviewPanel } from './ai-overview-panel';
import { AiProvidersPanel } from './ai-providers-panel';
import { AiUsagePanel } from './ai-usage-panel';
import { aiProvidersQuery } from './queries';

const tabIds = ['overview', 'providers', 'features', 'usage'] as const;
type AiTab = (typeof tabIds)[number];
export function AiSettingsPage() {
  const { tenantId = '' } = useParams();
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab') ?? 'overview';
  const tab: AiTab = (tabIds as readonly string[]).includes(raw) ? (raw as AiTab) : 'overview';
  const role = session.tenants.find((tenant) => tenant.id === tenantId)?.role;
  const canManage = role === 'owner' || role === 'admin';
  const availability = useQuery(aiAvailabilityQuery(tenantId));
  const providers = useQuery(aiProvidersQuery(tenantId));
  if (!canManage)
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-[18px] leading-8 font-semibold tracking-tight">AI 设置</h1>
        <Alert>
          <ShieldAlert />
          <AlertTitle>仅组织管理员可配置</AlertTitle>
          <AlertDescription>
            普通成员可在需求、周报与风险页看到能力是否可用；具体提供商、模型与提示词由组织 Owner 或
            Admin 维护。
          </AlertDescription>
        </Alert>
      </div>
    );
  return (
    <div className="flex min-w-0 w-full max-w-4xl flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-[18px] leading-8 font-semibold tracking-tight">AI 设置</h1>
        <p className="text-sm text-muted-foreground">
          总开关与配额决定能力是否可用；提供商保存密钥，能力页签决定每项能力使用哪个模型与提示词。所有变更写审计。
        </p>
      </header>
      <Tabs
        value={tab}
        onValueChange={(value) =>
          setParams((previous) => {
            const next = new URLSearchParams(previous);
            if (String(value) === 'overview') next.delete('tab');
            else next.set('tab', String(value));
            return next;
          })
        }
      >
        <TabsList variant="line" className="h-auto">
          <TabsTrigger value="overview">总览</TabsTrigger>
          <TabsTrigger value="providers">提供商</TabsTrigger>
          <TabsTrigger value="features">能力</TabsTrigger>
          <TabsTrigger value="usage">用量与配额</TabsTrigger>
        </TabsList>
      </Tabs>
      {availability.isPending || providers.isPending ? (
        <div role="status" aria-label="正在加载 AI 配置" className="flex flex-col gap-3">
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
      ) : availability.isError || providers.isError ? (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>AI 配置加载失败</AlertTitle>
          <AlertDescription>
            {(availability.error ?? providers.error) instanceof ApiError
              ? ((availability.error ?? providers.error) as ApiError).message
              : '请稍后重试。'}
          </AlertDescription>
        </Alert>
      ) : tab === 'overview' ? (
        <AiOverviewPanel tenantId={tenantId} availability={availability.data.features} />
      ) : tab === 'providers' ? (
        <AiProvidersPanel tenantId={tenantId} />
      ) : tab === 'features' ? (
        <AiFeaturesPanel tenantId={tenantId} providers={providers.data.items} />
      ) : (
        <AiUsagePanel tenantId={tenantId} />
      )}
    </div>
  );
}
