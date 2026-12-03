import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { Pencil } from 'lucide-react';
import { ConflictReview } from '@/components/business/conflict-review';
import { MarkdownEditor } from '@/components/business/markdown-editor';
import { MarkdownPreview } from '@/components/business/markdown-render';
import { FeedbackDialog } from '@/components/common/error-dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { UnsavedNavigation } from '@/hooks/use-unsaved-navigation';
import { ApiError, isReadAccessFailure, isWriteOutcomeUnknown } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import {
  maxCodingRulesLength,
  projectCodingRulesQuery,
  saveProjectCodingRules,
  type CodingRulesDraft,
  type ProjectCodingRules,
} from './project-coding-rules-api';
import { ProjectError } from './project-feedback';

export function ProjectCodingRulesPage() {
  const { tenantId = '', projectId = '' } = useParams();
  return (
    <ProjectCodingRulesContent
      key={projectId + ':' + tenantId}
      tenantId={tenantId}
      projectId={projectId}
    />
  );
}

function ProjectCodingRulesContent({
  tenantId,
  projectId,
}: {
  tenantId: string;
  projectId: string;
}) {
  const options = projectCodingRulesQuery(tenantId, projectId);
  const query = useQuery(options);
  const client = useQueryClient();

  useEffect(() => {
    if (!isReadAccessFailure(query.error)) return;
    const cached = client.getQueryCache().find({ queryKey: options.queryKey, exact: true });
    if (cached?.state.error === query.error && cached?.state.data !== undefined) {
      cached.setState({ data: undefined, dataUpdatedAt: 0 });
    }
  }, [client, options.queryKey, query.error]);

  return (
    <section aria-label="AI 编程规则" className="flex min-w-0 flex-1 flex-col gap-3">
      {query.isPending && (
        <div role="status" aria-label="正在加载 AI 编程规则" className="space-y-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-32 w-full" />
        </div>
      )}
      {query.isError && (
        <ProjectError
          error={query.error}
          title="无法读取 AI 编程规则"
          pending={query.isFetching}
          onRetry={() => void query.refetch()}
        />
      )}
      {query.data && !isReadAccessFailure(query.error) && (
        <CodingRulesDocument
          rules={query.data}
          loadLatest={async () => {
            const latest = await query.refetch();
            return latest.isSuccess ? latest.data : null;
          }}
          save={async (draft) => {
            await client.cancelQueries({ queryKey: options.queryKey, exact: true });
            const saved = await saveProjectCodingRules(tenantId, projectId, draft);
            client.setQueryData(options.queryKey, saved);
          }}
        />
      )}
    </section>
  );
}

function CodingRulesDocument({
  rules,
  loadLatest,
  save,
}: {
  rules: ProjectCodingRules;
  loadLatest: () => Promise<ProjectCodingRules | null>;
  save: (draft: CodingRulesDraft) => Promise<void>;
}) {
  const [draft, setDraft] = useState<CodingRulesDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [needsReview, setNeedsReview] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'warning'; message: string } | null>(
    null,
  );
  const locked = useRef(false);
  const requiresReview = needsReview || (draft !== null && draft.version !== rules.version);
  const dirty = draft !== null && draft.contentMd !== rules.contentMd;
  const overLimit = draft !== null && draft.contentMd.length > maxCodingRulesLength;

  if (!rules.canEdit && draft) {
    setDraft(null);
    setNeedsReview(false);
  }

  async function submit() {
    if (!rules.canEdit || !draft || !dirty || overLimit || requiresReview || locked.current) return;
    locked.current = true;
    setSaving(true);
    setFeedback(null);
    try {
      await save(draft);
      setDraft(null);
    } catch (cause) {
      const unknown = isWriteOutcomeUnknown(cause);
      const conflict =
        cause instanceof ApiError && cause.code === serverErrorCodes.VERSION_CONFLICT;
      setNeedsReview(unknown || conflict);
      let message = cause instanceof ApiError ? cause.message : '保存未完成。';
      if (unknown) message = '保存结果待确认，请先核对最新规则。';
      if (conflict) message = '规则已更新。请核对最新版本，当前输入已保留。';
      setFeedback({ type: unknown || conflict ? 'warning' : 'error', message });
    } finally {
      locked.current = false;
      setSaving(false);
    }
  }

  return (
    <>
      <UnsavedNavigation
        dirty={dirty || saving}
        saving={saving}
        description="离开将丢失未保存的规则。"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          V{rules.version} · 最近修改人：{rules.updatedBy?.displayName ?? '—'}
          {rules.updatedAt && (
            <>
              {' '}
              ·{' '}
              <time dateTime={rules.updatedAt}>
                {new Date(rules.updatedAt).toLocaleString('zh-CN')}
              </time>
            </>
          )}
        </p>
        {rules.canEdit && !draft && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setDraft({ contentMd: rules.contentMd, version: rules.version })}
          >
            <Pencil data-icon="inline-start" />
            编辑规则
          </Button>
        )}
      </div>
      {rules.canEdit && draft ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <MarkdownEditor
            ariaLabel="Markdown 规则正文"
            placeholder="输入项目的 AI 编程规则"
            height={320}
            value={draft.contentMd}
            disabled={saving}
            onChange={(contentMd) => setDraft((previous) => previous && { ...previous, contentMd })}
          />
          {overLimit && (
            <p className="text-sm text-destructive" role="status">
              规则正文最多 {maxCodingRulesLength} 字符。
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {requiresReview && (
              <ConflictReview
                draft={draft.contentMd}
                load={async () => {
                  const latest = await loadLatest();
                  return latest ? { content: latest.contentMd, version: latest.version } : null;
                }}
                onReviewed={(version) => {
                  setDraft({ ...draft, version });
                  setNeedsReview(false);
                }}
              />
            )}
            <Button
              type="button"
              variant="secondary"
              disabled={saving}
              onClick={() => {
                setDraft(null);
                setNeedsReview(false);
              }}
            >
              取消
            </Button>
            <Button
              type="submit"
              disabled={!dirty || overLimit || requiresReview}
              busy={saving}
              busyLabel="保存中…"
            >
              保存
            </Button>
          </div>
        </form>
      ) : (
        <div className="min-w-0 flex-1 rounded-lg bg-muted/40 p-4 md:p-5">
          {rules.contentMd ? (
            <MarkdownPreview source={rules.contentMd} />
          ) : (
            <p className="text-sm text-muted-foreground">尚未配置 AI 编程规则。</p>
          )}
        </div>
      )}
      <FeedbackDialog
        type={feedback?.type}
        message={feedback?.message}
        onClose={() => setFeedback(null)}
      />
    </>
  );
}
