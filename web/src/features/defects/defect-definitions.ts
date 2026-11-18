import type { DefectStatus, DefectSeverity, DefectResolution } from './schemas';

export const statusLabels: Record<DefectStatus, string> = {
  reported: '待处理',
  in_progress: '处理中',
  waiting_design: '待需求设计',
  ready_for_retest: '待复测',
  closed: '已关闭',
  reopened: '已重开',
};
export const severityLabels: Record<DefectSeverity, string> = {
  critical: '致命',
  high: '高',
  medium: '中',
  low: '低',
};
export const resolutionLabels: Record<DefectResolution, string> = {
  fixed: '已修复',
  not_a_bug: '不是问题',
  duplicate: '重复缺陷',
  cannot_reproduce: '无法复现',
  wont_fix: '拒绝修复',
  design_change_required: '需求/设计调整',
};
export const transitions: Record<DefectStatus, DefectStatus[]> = {
  reported: ['in_progress', 'closed'],
  in_progress: ['waiting_design', 'ready_for_retest', 'closed'],
  waiting_design: ['in_progress', 'closed'],
  ready_for_retest: ['closed', 'reopened'],
  closed: ['reopened'],
  reopened: ['in_progress', 'waiting_design', 'ready_for_retest', 'closed'],
};
export const transitionNeedsResolution = (to: DefectStatus) =>
  to === 'closed' || to === 'waiting_design' || to === 'ready_for_retest';
export const transitionNeedsReason = (to: DefectStatus) => to === 'reopened';
export function resolutionOptionsFor(to: DefectStatus, from: DefectStatus): DefectResolution[] {
  if (to === 'ready_for_retest') return ['fixed'];
  if (to === 'waiting_design') return ['design_change_required'];
  if (to === 'closed')
    return from === 'ready_for_retest'
      ? ['fixed']
      : ['not_a_bug', 'duplicate', 'cannot_reproduce', 'wont_fix'];
  return [];
}
