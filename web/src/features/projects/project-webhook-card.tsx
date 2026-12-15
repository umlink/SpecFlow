import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { detailSectionHeadingClassName } from '@/components/common/section-heading';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ApiError,
  isAbortError,
  isReadAccessFailure,
  isWriteOutcomeUnknown,
} from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { ProjectError } from './project-feedback';
import {
  projectWebhookQuery,
  saveWebhook,
  testWebhook,
  type WebhookConfig,
} from './project-webhook-api';

type Props = { tenantId: string; projectId: string; archived: boolean };
type Notice = { type: 'error' | 'success' | 'warning'; title: string; message: string };
const providers = { wecom: '企业微信', feishu: '飞书' };
const outcomes = {
  accepted: '机器人已接收',
  rejected: '机器人拒绝了消息，请检查地址和机器人安全设置。',
  unknown: '投递结果未知，请先查看群消息。',
  unavailable: '无法使用已保存的地址，请检查服务端密钥或重新填写地址。',
};
const masked = {
  wecom: 'https://qyapi.weixin.qq.com/••••••',
  feishu: 'https://open.feishu.cn/••••••',
};

function configurationLabel(config: WebhookConfig) {
  if (!config.provider) return '未配置';
  const state = config.enabled ? '已启用' : '已关闭';
  return providers[config.provider] + ' · ' + state;
}

export function ProjectWebhookCard(props: Props) {
  const query = useQuery(projectWebhookQuery(props.tenantId, props.projectId));
  if (query.isPending) return <Skeleton className="h-24 w-full" aria-label="正在加载机器人设置" />;
  if (!query.data || isReadAccessFailure(query.error))
    return (
      <ProjectError
        title="无法读取机器人设置"
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    );
  return (
    <>
      {query.isError && (
        <ProjectError
          title="刷新机器人设置失败"
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      )}
      <WebhookForm {...props} current={query.data} />
    </>
  );
}

function WebhookForm({
  tenantId,
  projectId,
  archived,
  current,
}: Props & { current: WebhookConfig }) {
  const client = useQueryClient();
  const options = projectWebhookQuery(tenantId, projectId);
  const [draft, setDraft] = useState<{ version: number; enabled: boolean; address: string } | null>(
    null,
  );
  const [busy, setBusy] = useState<'save' | 'test' | 'refresh' | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [review, setReview] = useState(false);
  const [denied, setDenied] = useState(false);
  const form = draft ?? { version: current.version, enabled: current.enabled, address: '' };
  const webhookUrl = form.address.trim() || undefined;
  const stale = review || form.version !== current.version;
  const locked = archived || !!busy || stale;
  const canSend = !locked && current.available && !!(webhookUrl || current.provider);
  const dirty = !!webhookUrl || form.enabled !== current.enabled;
  const canSave =
    dirty && !locked && (canSend || (!form.enabled && !webhookUrl && current.enabled));

  async function submit(action: 'test' | 'save') {
    if (action === 'save' ? !canSave : !canSend) return;
    setBusy(action);
    setNotice(null);
    const input = { version: form.version, ...(webhookUrl ? { webhookUrl } : {}) };
    try {
      if (action === 'test') {
        const { result } = await testWebhook(tenantId, projectId, input);
        if (result === 'accepted')
          setNotice({
            type: 'success',
            title: '测试消息已发送',
            message: '机器人已接收测试消息，请在群内查看。测试不会保存设置。',
          });
        else
          setNotice({
            type: result === 'unknown' ? 'warning' : 'error',
            title: '测试通知未确认',
            message: outcomes[result],
          });
        return;
      }
      const saved = await saveWebhook(tenantId, projectId, { ...input, enabled: form.enabled });
      await client.cancelQueries({ queryKey: options.queryKey, exact: true });
      client.setQueryData<WebhookConfig>(options.queryKey, (previous) =>
        previous && previous.version > saved.version ? previous : saved,
      );
      setDraft(null);
    } catch (error) {
      if (isAbortError(error)) return;
      if (error instanceof ApiError && error.status === 401) {
        setNotice({
          type: 'warning',
          title: '登录凭据已过期',
          message: '已保留当前输入，请确认登录状态后手动重试。',
        });
        return;
      }
      if (isReadAccessFailure(error)) {
        setDenied(true);
        setDraft(null);
        client.removeQueries({ queryKey: options.queryKey, exact: true });
        setNotice({ type: 'error', title: '无法操作机器人', message: '请重新确认项目访问权限。' });
        return;
      }
      if (error instanceof ApiError && error.code === serverErrorCodes.STATE_CONFLICT) {
        setNotice({ type: 'error', title: '无法启用机器人', message: outcomes.unavailable });
        return;
      }
      const conflict = error instanceof ApiError && error.status === 409;
      const unknown = isWriteOutcomeUnknown(error);
      if (conflict || (unknown && action === 'save')) setReview(true);
      if (conflict)
        setNotice({
          type: 'warning',
          title: '请核对最新设置',
          message: '项目状态或机器人配置已变化。请刷新核对，当前输入已保留。',
        });
      else if (unknown)
        setNotice({
          type: 'warning',
          title: '操作结果待确认',
          message: action === 'save' ? '请刷新核对当前设置，确认后再操作。' : outcomes.unknown,
        });
      else
        setNotice({
          type: 'error',
          title: '机器人操作失败',
          message:
            error instanceof ApiError && error.status === 400
              ? '请输入有效的企业微信或飞书群机器人 Webhook 地址。'
              : '请检查服务配置并稍后重试。',
        });
    } finally {
      setBusy(null);
    }
  }

  async function refresh() {
    setBusy('refresh');
    try {
      const latest = await client.fetchQuery({ ...options, staleTime: 0 });
      setDraft(draft ? { ...draft, version: latest.version } : null);
      setReview(false);
      setNotice({
        type: 'warning',
        title: '请复核机器人设置',
        message: `当前配置为「${configurationLabel(latest)}」。已保留你的输入，请核对后再保存。`,
      });
    } catch {
      // The query owns load failures and its read-only retry action.
    } finally {
      setBusy(null);
    }
  }
  if (denied) return notice ? <FeedbackDialog {...notice} onClose={() => setNotice(null)} /> : null;
  return (
    <Card variant="section" role="region" aria-labelledby="webhook-heading">
      <CardHeader>
        <h2 id="webhook-heading" className={detailSectionHeadingClassName}>
          消息通知
        </h2>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor="project-webhook-enabled"
            className="flex items-center gap-2 text-sm font-medium"
          >
            <Checkbox
              id="project-webhook-enabled"
              checked={form.enabled}
              disabled={locked || (!current.available && !current.enabled)}
              onCheckedChange={(enabled) => setDraft({ ...form, enabled })}
            />
            需求变更时通知项目群
          </label>
          <span className="text-xs text-muted-foreground">{configurationLabel(current)}</span>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          通知已确认需求的描述、验收标准、规则、PRD、交互稿变更及取消、重开。连续修改合并发送，停止编辑
          5 分钟后推送，最长等待 15 分钟。
        </p>
        {!current.available && (
          <p className="text-sm text-muted-foreground">
            启用前请由部署管理员配置服务端 PROJECT_WEBHOOK_KEY。
          </p>
        )}
        {current.available && (
          <>
            <label className="text-sm font-medium" htmlFor="project-webhook">
              机器人 Webhook 地址
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="project-webhook"
                type="password"
                autoComplete="new-password"
                className="h-8 min-w-[min(100%,16rem)] flex-1 sm:max-w-lg"
                maxLength={512}
                placeholder={
                  current.provider ? masked[current.provider] : '粘贴企业微信或飞书群机器人地址'
                }
                disabled={locked}
                value={form.address}
                onChange={(e) => setDraft({ ...form, address: e.target.value })}
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={!canSend}
                onClick={() => void submit('test')}
              >
                <Send data-icon="inline-start" />
                {busy === 'test' ? '发送中…' : '测试通知'}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              支持企业微信和飞书群机器人。地址加密保存，留空沿用已保存地址。测试会向当前地址发送一条消息。
            </p>
          </>
        )}
        {current.lastDelivery && current.lastDeliveryAt && (
          <p className="text-xs text-muted-foreground">
            最近推送 · {new Date(current.lastDeliveryAt).toLocaleString('zh-CN')} ·{' '}
            {outcomes[current.lastDelivery]}
          </p>
        )}
        {!archived && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!canSave} onClick={() => void submit('save')}>
              {busy === 'save' ? '保存中…' : '保存通知设置'}
            </Button>
            {stale && (
              <Button
                size="sm"
                variant="secondary"
                disabled={!!busy}
                onClick={() => void refresh()}
              >
                刷新核对
              </Button>
            )}
            {draft && (
              <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => setDraft(null)}>
                放弃修改
              </Button>
            )}
          </div>
        )}
      </CardContent>
      {notice && <FeedbackDialog {...notice} eventKey={notice} onClose={() => setNotice(null)} />}
    </Card>
  );
}
