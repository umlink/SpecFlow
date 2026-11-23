import { describe, it, expect } from 'vitest';
import { detailReturnPath, withDetailReturn } from './detail-navigation';
import { paths } from './paths';
const tenant = '00000000-0000-4000-8000-000000000001';
const project = '00000000-0000-4000-8000-000000000002';
describe('scoped detail return paths', () => {
  it('preserves a workbench selection and a requirement region, removing recursive return destinations', () => {
    const source = `${paths.workbench(tenant)}?wbGroup=overdue&returnTo=https://example.com`;
    expect(detailReturnPath(source, tenant, project)).toBe(
      `${paths.workbench(tenant)}?wbGroup=overdue`,
    );
    const requirement = `${paths.requirement(tenant, project, tenant)}?tab=overview#related-tasks`;
    expect(detailReturnPath(requirement, tenant, project)).toBe(requirement);
    const url = new URL(
      withDetailReturn(paths.task(tenant, project, tenant), requirement),
      'https://internal.invalid',
    );
    expect(url.pathname + '?tab=overview#related-tasks').toBe(requirement);
    expect(url.searchParams.get('taskId')).toBe(tenant);
    expect(url.searchParams.get('taskProjectId')).toBe(project);
  });
  it.each([
    'https://example.com',
    '//example.com',
    '/\\example.com',
    '/organizations/other/workbench',
    '/organizations/other/projects/x/tasks',
    '/%2fexample.com',
    '/organizations/x/../y/workbench',
    '/' + 'a'.repeat(2048),
  ])('rejects external, ambiguous or out-of-scope destinations: %s', (value) => {
    expect(detailReturnPath(value, tenant, project)).toBeNull();
  });
});

it('keeps requirement filters on task list return paths', () => {
  for (const suffix of [
    '/tasks?requirement=unlinked&status=todo',
    `/tasks?requirementId=${tenant}`,
  ]) {
    const value = paths.project(tenant, project) + suffix;
    expect(detailReturnPath(value, tenant, project)).toBe(value);
  }
});

it('accepts only a same-project iteration detail as a return destination', () => {
  const iteration = paths.iteration(tenant, project, tenant);
  expect(detailReturnPath(iteration, tenant, project)).toBe(iteration);
  expect(detailReturnPath(`${iteration}?returnTo=/anything#other`, tenant, project)).toBe(
    iteration,
  );
  expect(detailReturnPath(paths.iteration(tenant, 'other', tenant), tenant, project)).toBeNull();
  expect(detailReturnPath(paths.iteration('other', project, tenant), tenant, project)).toBeNull();
  expect(detailReturnPath(paths.iteration(tenant, project, 'invalid'), tenant, project)).toBeNull();
});

it('retains same-scope list and search filters without accepting arbitrary return parameters', () => {
  for (const suffix of [
    '/requirements?status=confirmed&labelId=tag',
    '/iterations?status=active&code=FLOW-I-1',
  ]) {
    const value = paths.project(tenant, project) + suffix;
    expect(detailReturnPath(value, tenant, project)).toBe(value);
  }
  const search = paths.search(tenant) + '?q=看板&type=task';
  expect(detailReturnPath(search + '&untrusted=1', tenant, project)).toBe(
    paths.search(tenant) + '?q=' + encodeURIComponent('看板') + '&type=task',
  );
});
