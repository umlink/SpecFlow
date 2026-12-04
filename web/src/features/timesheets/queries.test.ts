import { QueryClient } from '@tanstack/react-query';
import { expect, it } from 'vitest';
import { invalidateTime, timeScope } from './queries';
import type { TimeEntry } from './schemas';

const tenantId = 'tenant';
const projectId = 'project';
const entry: TimeEntry = {
  id: 'entry',
  projectId,
  taskId: null,
  user: { id: 'member', displayName: '成员' },
  workDate: '2026-12-04',
  hours: '2.00',
  note: null,
  version: 0,
};

it('invalidates only affected personal dates and keeps policies and other projects fresh', async () => {
  const client = new QueryClient();
  const keys = {
    day: [...timeScope(tenantId), 'day-entries', '2026-12-04'],
    otherDay: [...timeScope(tenantId), 'day-entries', '2026-12-03'],
    month: [
      ...timeScope(tenantId),
      'week-summary',
      { startDate: '2026-12-01', endDate: '2026-12-31' },
    ],
    policy: [...timeScope(tenantId), 'policy', projectId],
    project: [...timeScope(tenantId), projectId, 'entries', {}],
    otherProject: [...timeScope(tenantId), 'another-project', 'summary', {}],
  };
  for (const key of Object.values(keys)) client.setQueryData(key, {});
  await invalidateTime(client, tenantId, projectId, { entries: [entry], currentUserId: 'member' });
  expect(client.getQueryState(keys.day)?.isInvalidated).toBe(true);
  expect(client.getQueryState(keys.month)?.isInvalidated).toBe(true);
  expect(client.getQueryState(keys.project)?.isInvalidated).toBe(true);
  for (const key of [keys.otherDay, keys.policy, keys.otherProject])
    expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  client.clear();
});

it('does not refresh personal totals when an administrator changes another member entry', async () => {
  const client = new QueryClient();
  const key = [
    ...timeScope(tenantId),
    'week-summary',
    { startDate: '2026-12-01', endDate: '2026-12-31' },
  ];
  client.setQueryData(key, {});
  await invalidateTime(client, tenantId, projectId, { entries: [entry], currentUserId: 'admin' });
  expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  client.clear();
});

it('refreshes both old and new ranges after moving an entry across months', async () => {
  const client = new QueryClient();
  const keys = [
    [...timeScope(tenantId), 'week-summary', { startDate: '2026-12-01', endDate: '2026-12-31' }],
    [...timeScope(tenantId), 'week-summary', { startDate: '2027-01-01', endDate: '2027-01-31' }],
  ];
  for (const key of keys) client.setQueryData(key, {});
  await invalidateTime(client, tenantId, projectId, {
    entries: [entry, { ...entry, workDate: '2027-01-02' }],
    currentUserId: 'member',
  });
  for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  client.clear();
});
