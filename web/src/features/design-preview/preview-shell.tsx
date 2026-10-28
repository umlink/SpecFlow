import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import {
  Bell,
  ChevronDown,
  ChevronsUpDown,
  Command,
  HelpCircle,
  Layers3,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { initialEntries, previewPages, previewPath, tasks as initialTasks } from './preview-data';
import type { PreviewTask, TimeEntry } from './preview-data';
import { Avatar, Modal, PageState } from './preview-components';
import type { PreviewState } from './preview-components';
import { initialAbilityConfigs } from './ai-defaults';
import type { AbilityConfig, AbilityId } from './ai-defaults';
import { WorkbenchPage } from './pages/05-workbench-v1';
import { TasksPage } from './pages/05-tasks-v1';
import { TimePage } from './pages/05-time-v1';
import { AiPage } from './pages/05-ai-v1';
import { TaskDetail } from './task-detail';
import './preview.css';

export function DesignPreview() {
  const { screen = 'workbench' } = useParams();
  const current = previewPages.find((page) => page.id === screen) ?? previewPages[0];
  const [params, setParams] = useSearchParams();
  const [tasks, setTasks] = useState(initialTasks);
  const [entries, setEntries] = useState(initialEntries);
  const [configs, setConfigs] = useState(initialAbilityConfigs);
  const [pageState, setPageState] = useState<PreviewState>('default');
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState('');
  const [utility, setUtility] = useState<'notifications' | 'help' | null>(null);
  const [message, setMessage] = useState('');
  const selectedTask =
    pageState === 'default' ? tasks.find((task) => task.id === params.get('taskId')) : undefined;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearching(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => setMessage(''), 4500);
    return () => window.clearTimeout(timeout);
  }, [message]);
  const openTask = (id: string) =>
    setParams(() => {
      const next = new URLSearchParams(window.location.search);
      next.set('taskId', id);
      return next;
    });
  const closeTask = () =>
    setParams(() => {
      const next = new URLSearchParams(window.location.search);
      next.delete('taskId');
      return next;
    });
  const createTask = (task: Omit<PreviewTask, 'id'>) => {
    setTasks((previous) => [
      ...previous,
      { ...task, id: 'AF-' + (136 + previous.length - initialTasks.length) },
    ]);
    setMessage('任务已加入演示看板，刷新后还原。');
  };
  const addTime = (entry: Omit<TimeEntry, 'id'>) => {
    setEntries((previous) => [...previous, { ...entry, id: 'preview-' + crypto.randomUUID() }]);
    setMessage('工时已加入本次预览，刷新后还原。');
  };
  const saveConfig = (id: AbilityId, config: AbilityConfig) => {
    setConfigs((previous) => ({ ...previous, [id]: config }));
    setMessage('配置已在当前预览中保存，未提交服务端。');
  };
  return (
    <div className="pv-app">
      <header className="pv-topbar">
        <Link to={previewPath('workbench')} className="pv-brand" aria-label="AIFlow 工作台">
          <span className="pv-logo">
            <Layers3 size={20} strokeWidth={2.2} />
          </span>
          <strong>
            AIFlow<span>协作平台</span>
          </strong>
        </Link>
        <div className="pv-topbar-context">
          <span className="pv-org-symbol">观</span>
          <span>观澜科技</span>
          <ChevronsUpDown size={13} />
          <span className="pv-context-divider" />
          <span className="pv-subtle">研发协作空间</span>
        </div>
        <div className="pv-topbar-actions">
          <button type="button" className="pv-global-search" onClick={() => setSearching(true)}>
            <Search size={15} />
            <span>搜索项目、任务…</span>
            <kbd>
              <Command size={11} /> K
            </kbd>
          </button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="查看示例通知"
            onClick={() => setUtility('notifications')}
            className="pv-notification-button"
          >
            <Bell />
            <i />
          </Button>
          <span className="pv-topbar-separator" />
          <Avatar name="林沐" />
          <span className="pv-topbar-name">林沐</span>
        </div>
      </header>
      <aside className="pv-sidebar">
        <div className="pv-workspace-label">
          工作空间 <span>个人与团队</span>
        </div>
        <nav aria-label="主要导航">
          {previewPages.map((page) => (
            <Link
              key={page.id}
              to={previewPath(page.id)}
              className={'pv-nav-item ' + (page.id === current.id ? 'active' : '')}
              aria-current={page.id === current.id ? 'page' : undefined}
              title={page.title}
            >
              <page.icon size={18} />
              <span>{page.title}</span>
              {page.id === 'workbench' && (
                <small>
                  {tasks.filter((task) => task.owner === '林沐' && task.status !== 'done').length}
                </small>
              )}
            </Link>
          ))}
        </nav>
        <div className="pv-sidebar-projects">
          <div className="pv-workspace-label">当前项目</div>
          <Link to={previewPath('tasks')} className="pv-project-nav" title="AIFlow 研发平台">
            <span className="pv-project-mini">A</span>
            <span>AIFlow 研发平台</span>
            <ChevronDown size={12} />
          </Link>
          <div className="pv-project-iteration">
            <span />
            迭代 04 · 核心协作
          </div>
        </div>
        <div className="pv-sidebar-bottom">
          <div className="pv-preview-card">
            <Sparkles size={19} />
            <strong>让协作有迹可循</strong>
            <p>
              从一个清晰的计划开始，
              <br />
              让团队专注于交付。
            </p>
          </div>
          <button
            type="button"
            className="pv-help-link"
            title="帮助与预览说明"
            onClick={() => setUtility('help')}
          >
            <HelpCircle size={17} />
            <span>帮助与预览说明</span>
          </button>
          <div className="pv-sidebar-user">
            <Avatar name="林沐" />
            <div>
              <strong>林沐</strong>
              <span>产品研发团队</span>
            </div>
            <span className="pv-soft-label">成员</span>
          </div>
        </div>
      </aside>
      <div className="pv-main-wrap">
        <div className="pv-location">
          <span>{current.section}</span>
          <span>/</span>
          <strong>{current.title}</strong>
          <span className="pv-design-version">关键页面设计 · 首版</span>
        </div>
        <main className="pv-main" id="preview-main">
          <div className="pv-mobile-note">建议使用 1024px 以上桌面浏览器查看完整界面。</div>
          {pageState !== 'default' && (
            <PageState state={pageState} onReset={() => setPageState('default')} />
          )}
          {pageState !== 'forbidden' && (
            <div hidden={pageState !== 'default'}>
              {current.id === 'workbench' && (
                <WorkbenchPage tasks={tasks} entries={entries} onOpenTask={openTask} />
              )}
              {current.id === 'tasks' && (
                <TasksPage tasks={tasks} onOpenTask={openTask} onCreate={createTask} />
              )}
              {current.id === 'time' && (
                <TimePage tasks={tasks} entries={entries} onAdd={addTime} />
              )}
              {current.id === 'ai' && <AiPage configs={configs} onSave={saveConfig} />}
            </div>
          )}
        </main>
        <footer className="pv-preview-bar">
          <span>
            <span className="pv-preview-dot" />纯 UI 预览 · 演示数据 · 刷新后还原
          </span>
          <label>
            界面状态
            <select
              value={pageState}
              aria-label="预览界面状态"
              onChange={(event) => {
                const value = event.target.value;
                if (
                  value === 'default' ||
                  value === 'loading' ||
                  value === 'empty' ||
                  value === 'error' ||
                  value === 'forbidden'
                )
                  setPageState(value);
              }}
            >
              <option value="default">正常内容</option>
              <option value="loading">加载中</option>
              <option value="empty">空状态</option>
              <option value="error">加载失败</option>
              <option value="forbidden">无访问权限</option>
            </select>
          </label>
        </footer>
      </div>
      {selectedTask && (
        <TaskDetail
          key={selectedTask.id}
          task={selectedTask}
          entries={entries}
          onClose={closeTask}
        />
      )}
      {searching && (
        <Modal
          title="搜索当前项目"
          subtitle="搜索范围仅为本地演示任务"
          onClose={() => setSearching(false)}
        >
          <label className="pv-search-input pv-command-input">
            <Search size={18} />
            <input
              aria-label="全局任务搜索"
              placeholder="输入任务名称或编号"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <div className="pv-search-results">
            {tasks
              .filter((task) => (task.title + task.id).toLowerCase().includes(search.toLowerCase()))
              .map((task) => (
                <button
                  type="button"
                  key={task.id}
                  onClick={() => {
                    setSearching(false);
                    openTask(task.id);
                  }}
                >
                  <span>{task.id}</span>
                  <strong>{task.title}</strong>
                </button>
              ))}
          </div>
          {!tasks.some((task) =>
            (task.title + task.id).toLowerCase().includes(search.toLowerCase()),
          ) && <p className="pv-help">没有匹配的任务，请尝试其他关键词。</p>}
        </Modal>
      )}
      {utility && (
        <Modal
          title={utility === 'notifications' ? '示例通知' : '预览说明'}
          subtitle="设计与交互演示"
          onClose={() => setUtility(null)}
        >
          {utility === 'notifications' ? (
            <div className="pv-prose">
              <h3>陈晨在任务中提到了你</h3>
              <p>“请重点核对保存失败后的草稿保留交互。”</p>
              <Button
                variant="outline"
                onClick={() => {
                  setUtility(null);
                  openTask('AF-128');
                }}
              >
                查看关联任务
              </Button>
            </div>
          ) : (
            <div className="pv-prose">
              <h3>四个关键页面</h3>
              <p>
                使用侧栏切换工作台、项目任务、我的工时与 AI
                设置。底部可切换加载、空、错误与无权状态。
              </p>
              <p>所有记录和配置仅存在于当前预览内存中，刷新还原。未调用模型、七牛或业务接口。</p>
              <p>任务详情支持全屏与 Esc；Ctrl/Cmd + K 可打开任务搜索。</p>
            </div>
          )}
        </Modal>
      )}
      {message && (
        <div className="pv-toast" role="status">
          <span>{message}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="关闭操作提示"
            onClick={() => setMessage('')}
          >
            <X size={14} />
          </Button>
        </div>
      )}
    </div>
  );
}
