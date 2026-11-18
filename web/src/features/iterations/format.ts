import type { IterationStatus } from './schemas';

export const iterationStatusLabels: Record<IterationStatus, string> = {
  not_started: '待开始',
  in_development: '开发中',
  in_testing: '测试中',
  pending_release: '待发布',
  published: '已发布',
};
