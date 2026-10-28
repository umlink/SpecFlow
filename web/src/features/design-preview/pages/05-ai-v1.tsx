import { useEffect, useState } from 'react';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { useBlocker } from 'react-router';
import {
  ArrowUpRight,
  Bot,
  Check,
  Eye,
  FileText,
  GitBranch,
  LockKeyhole,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal, PageHeading } from '../preview-components';
import { abilities } from '../ai-defaults';
import type { Ability, AbilityConfig, AbilityId } from '../ai-defaults';

const sampleVariables: Record<string, string> = {
  requirement: '【虚拟需求】团队成员希望用周视图查看个人工时，支持逐条补记。',
  project: '【虚拟项目】演示研发平台，4名项目成员。',
  linked_tasks: '暂无关联任务。',
  period: '2026-10-26 至 2026-11-01',
  progress_summary: '【虚拟进展】完成3项任务，2项进行中。',
  risk_summary: '【虚拟风险】1项任务等待测试环境。',
  time_summary: '工时聚合未授权，不提供工时数据。',
  risk: '【虚拟风险】附件接入任务因缺少测试配置而阻塞。',
  task_summary: '【虚拟任务】接入私有附件，负责人已确认，剩余工作待核对。',
  thresholds: '逾期或明确阻塞触发规则。',
  project_deadline: '【虚拟计划】2026-11-06。',
};

function AbilityEditor({
  ability,
  config,
  onSave,
  onDirtyChange,
}: {
  ability: Ability;
  config: AbilityConfig;
  onSave: (config: AbilityConfig) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [preview, setPreview] = useState(false);
  const schema = z.object({
    enabled: z.boolean(),
    model: z.string().min(1),
    prompt: z
      .string()
      .trim()
      .min(20, '提示词至少需要 20 个字')
      .max(12000, '提示词不能超过 12000 字')
      .superRefine((value, context) => {
        const allowed: readonly string[] = ability.variables;
        for (const match of value.matchAll(/\{\{([^{}]*)\}\}/g)) {
          const variable = match[1]?.trim() ?? '';
          if (!allowed.includes(variable))
            context.addIssue({ code: 'custom', message: '未知变量：' + variable });
        }
        const rest = value.replace(/\{\{[^{}]*\}\}/g, '');
        if (rest.includes('{{') || rest.includes('}}'))
          context.addIssue({ code: 'custom', message: '变量占位符不完整，请使用 {{变量名}}' });
      }),
  });
  const {
    register,
    handleSubmit,
    setValue,
    control,
    reset,
    formState: { errors, isDirty },
  } = useForm<AbilityConfig>({ resolver: zodResolver(schema), defaultValues: config });
  const prompt = useWatch({ control, name: 'prompt' });
  const enabled = useWatch({ control, name: 'enabled' });
  useEffect(() => onDirtyChange(isDirty), [isDirty, onDirtyChange]);
  const expanded = prompt.replace(
    /\{\{([^{}]*)\}\}/g,
    (_match: string, name: string) => sampleVariables[name.trim()] ?? '【未知变量】',
  );
  return (
    <form
      className="pv-ability-editor"
      onSubmit={(event) => {
        void handleSubmit((values) => {
          onSave(values);
          reset(values);
          onDirtyChange(false);
        })(event);
      }}
      noValidate
    >
      <div className="pv-editor-heading">
        <div className="pv-inline">
          <span className="pv-ai-icon">
            <Sparkles size={21} />
          </span>
          <div>
            <h2>{ability.name}</h2>
            <p>{ability.description}</p>
          </div>
        </div>
        <label className="pv-toggle-label">
          <input type="checkbox" className="pv-switch" {...register('enabled')} />
          <span>{enabled ? '已启用' : '已停用'}</span>
        </label>
      </div>
      <div className="pv-settings-section">
        <label htmlFor="ability-model">能力使用的模型</label>
        <div className="pv-model-row">
          <select id="ability-model" {...register('model')}>
            <option>团队通用模型</option>
            <option>轻量文本模型</option>
          </select>
          <span className="pv-soft-label">示例绑定</span>
        </div>
        <p className="pv-help">每项能力独立选择模型，服务地址与密钥由组织提供商配置管理。</p>
      </div>
      <div className="pv-settings-section">
        <div className="pv-prompt-label">
          <label htmlFor="ability-prompt">
            业务决策提示词{' '}
            <span className="pv-soft-label">
              {config.prompt === ability.template ? '内置默认' : '自定义'}
            </span>
            {isDirty && <span className="pv-dirty-label">待保存</span>}
          </label>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setValue('prompt', ability.template, { shouldDirty: true, shouldValidate: true });
            }}
          >
            <RotateCcw />
            恢复默认
          </Button>
        </div>
        <textarea
          id="ability-prompt"
          className="pv-prompt-textarea"
          spellCheck={false}
          {...register('prompt')}
          aria-invalid={Boolean(errors.prompt)}
          aria-describedby={errors.prompt ? 'ability-prompt-error' : 'ability-prompt-help'}
        />
        {errors.prompt && (
          <p id="ability-prompt-error" className="pv-field-error">
            {errors.prompt.message}
          </p>
        )}
        <p id="ability-prompt-help" className="pv-help">
          恢复默认只改变当前编辑内容，保存后才在本预览中生效。
        </p>
        <div className="pv-variables">
          <span>可用变量</span>
          {ability.variables.map((variable) => (
            <code key={variable}>{'{{' + variable + '}}'}</code>
          ))}
        </div>
      </div>
      <div className="pv-system-boundary">
        <ShieldCheck size={17} />
        <div>
          <strong>
            系统固定边界 <LockKeyhole size={12} />
          </strong>
          <p>
            只使用当前授权的数据；AI 不执行外部工具。统计事实由系统提供，任务须经人工确认后创建。
          </p>
        </div>
      </div>
      <footer className="pv-editor-footer">
        <Button
          variant="outline"
          type="button"
          onClick={() => {
            void handleSubmit(() => setPreview(true))();
          }}
        >
          <Eye />
          虚拟数据预览
        </Button>
        <Button type="submit" disabled={!isDirty}>
          <Save />
          保存演示配置
        </Button>
      </footer>
      {preview && (
        <Modal
          title="提示词虚拟预览"
          subtitle="只展开虚拟数据，不调用模型，不消耗额度"
          onClose={() => setPreview(false)}
          wide
        >
          <pre className="pv-template-preview">{expanded}</pre>
          <footer className="pv-dialog-footer">
            <span>此内容是输入模板，不是模型生成结果。</span>
            <Button type="button" variant="outline" onClick={() => setPreview(false)}>
              关闭预览
            </Button>
          </footer>
        </Modal>
      )}
    </form>
  );
}

export function AiPage({
  configs,
  onSave,
}: {
  configs: Record<AbilityId, AbilityConfig>;
  onSave: (id: AbilityId, config: AbilityConfig) => void;
}) {
  const [active, setActive] = useState<AbilityId>('breakdown');
  const [dirty, setDirty] = useState(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && currentLocation.pathname !== nextLocation.pathname,
  );
  const [requested, setRequested] = useState<AbilityId | null>(null);
  const [info, setInfo] = useState<'provider' | 'usage' | null>(null);
  const ability = abilities.find((item) => item.id === active) ?? abilities[0];
  const switchAbility = (id: AbilityId) => {
    if (id === active) return;
    if (dirty) setRequested(id);
    else setActive(id);
  };
  return (
    <>
      <PageHeading title="AI 设置" description="为组织配置合适的模型，让 AI 按团队的方式协作。">
        <span className="pv-admin-label">
          <ShieldCheck size={14} />
          组织管理员视角
        </span>
      </PageHeading>
      <div className="pv-settings-breadcrumb">
        组织设置 <span>/</span> AI <span>/</span> <strong>能力与提示词</strong>
      </div>
      <div className="pv-ai-layout">
        <aside className="pv-ai-sidebar">
          <div className="pv-ai-sidebar-label">能力配置</div>
          {abilities.map((item, index) => {
            const Icon = [GitBranch, FileText, TriangleAlert][index] ?? Sparkles;
            return (
              <button
                type="button"
                key={item.id}
                className={active === item.id ? 'active' : ''}
                onClick={() => switchAbility(item.id)}
              >
                <Icon size={18} />
                <span>
                  <strong>{item.name}</strong>
                  <small>{configs[item.id].enabled ? '已启用' : '已停用'}</small>
                </span>
                <span className={'pv-ability-dot ' + (configs[item.id].enabled ? 'enabled' : '')} />
              </button>
            );
          })}
          <div className="pv-ai-service">
            <Bot size={22} />
            <strong>团队模型服务</strong>
            <p>三项能力按各自配置运行，模型密钥仅保留在服务端。</p>
            <button type="button" className="pv-text-link" onClick={() => setInfo('provider')}>
              查看提供商配置 <ArrowUpRight size={14} />
            </button>
          </div>
          <button type="button" className="pv-usage-link" onClick={() => setInfo('usage')}>
            查看用量与配额 <ArrowUpRight size={14} />
          </button>
        </aside>
        <div className="pv-panel pv-ai-main">
          <AbilityEditor
            key={active}
            ability={ability}
            config={configs[active]}
            onDirtyChange={setDirty}
            onSave={(config) => onSave(active, config)}
          />
        </div>
      </div>
      <div className="pv-ai-bottom-note">
        <Check size={15} />
        <span>提示词配置仅影响后续调用，历史报告与已创建任务保持不变。</span>
      </div>
      {blocker.state === 'blocked' && (
        <Modal
          title="离开前要放弃修改吗？"
          subtitle="当前能力配置尚未保存，离开后未保存内容将丢失。"
          onClose={() => blocker.reset()}
        >
          <footer className="pv-form-footer">
            <Button type="button" variant="outline" onClick={() => blocker.reset()}>
              继续编辑
            </Button>
            <Button type="button" onClick={() => blocker.proceed()}>
              放弃并离开
            </Button>
          </footer>
        </Modal>
      )}
      {requested && (
        <Modal
          title="放弃未保存的修改？"
          subtitle="切换能力后，当前未保存内容会丢失。"
          onClose={() => setRequested(null)}
        >
          <footer className="pv-form-footer">
            <Button type="button" variant="outline" onClick={() => setRequested(null)}>
              继续编辑
            </Button>
            <Button
              type="button"
              onClick={() => {
                setActive(requested);
                setRequested(null);
                setDirty(false);
              }}
            >
              放弃并切换
            </Button>
          </footer>
        </Modal>
      )}
      {info && (
        <Modal
          title={info === 'provider' ? '提供商配置概览' : '用量与配额'}
          subtitle="设计演示，不读取真实服务配置"
          onClose={() => setInfo(null)}
        >
          {info === 'provider' ? (
            <div className="pv-prose">
              <h3>团队模型服务</h3>
              <p>协议：兼容 OpenAI 的模型服务</p>
              <p>模型：团队通用模型、轻量文本模型</p>
              <div className="pv-callout">尚未执行真实连接测试；本预览不提供密钥输入或保存。</div>
            </div>
          ) : (
            <div className="pv-prose">
              <h3>等待真实用量接入</h3>
              <p>后续按组织展示模型请求数、Token 用量与软配额。</p>
              <div className="pv-callout">本预览没有调用模型，不展示虚构的消费账单。</div>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
