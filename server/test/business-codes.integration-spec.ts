import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { newId } from '../src/common/utils/id.js';
import { taskResponse } from '../src/modules/tasks/dto/tasks.dto.js';
import { requirementResponse } from '../src/modules/requirements/dto/requirements.dto.js';
import { iterationResponseSchema } from '../src/modules/iterations/dto/iterations.dto.js';
import { searchResponseSchema } from '../src/modules/insights/dto/workbench-search.dto.js';
import { AuthService } from '../src/modules/identity/auth.service.js';

describe('business codes', () => {
  let fixture: ScopedFixture;
  beforeAll(async () => {
    fixture = await scopedFixture();
  });
  afterAll(async () => {
    if (fixture) await fixture.cleanup();
  });

  it('allocates unique codes, preserves legacy replays and finds codes within access scope', async () => {
    const requirement = await fixture.request(fixture.leader, 'POST', '/requirements', {
      title: 'Requirement',
    });
    expect(requirement.statusCode, requirement.body).toBe(200);
    expect(requirementResponse.parse(requirement.json<unknown>()).code).toBe('SCOPED-R-1');
    const iteration = await fixture.request(fixture.leader, 'POST', '/iterations', {
      name: 'Iteration',
      plannedStartDate: '2026-10-01',
      plannedEndDate: '2026-10-31',
    });
    expect(iteration.statusCode, iteration.body).toBe(200);
    expect(iterationResponseSchema.parse(iteration.json<unknown>()).code).toBe('SCOPED-I-1');
    const key = newId();
    const body = { title: 'Task', assigneeId: fixture.leader.userId };
    const firstResponse = await fixture.request(fixture.leader, 'POST', '/tasks', body, key);
    expect(firstResponse.statusCode, firstResponse.body).toBe(200);
    const first = taskResponse.parse(firstResponse.json<unknown>());
    expect(first.code).toBe('SCOPED-T-1');
    const concurrent = await Promise.all(
      [1, 2].map((number) =>
        fixture.request(fixture.leader, 'POST', '/tasks', { title: `Concurrent ${number}` }),
      ),
    );
    for (const response of concurrent) expect(response.statusCode, response.body).toBe(200);
    expect(
      concurrent.map((response) => taskResponse.parse(response.json<unknown>()).code).sort(),
    ).toEqual(['SCOPED-T-2', 'SCOPED-T-3']);
    await fixture.db.idempotencyKeys.updateMany({
      where: { tenantId: fixture.tenantId, scope: 'task.create', key },
      data: { responseJson: taskResponse.omit({ code: true }).strip().parse(first) },
    });
    const replay = await fixture.request(fixture.leader, 'POST', '/tasks', body, key);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(taskResponse.parse(replay.json<unknown>())).toEqual(first);
    const access = await fixture.app.get(AuthService).issueAccess(fixture.leader, fixture.tenantId);
    const search = await fixture.app.inject({
      method: 'GET',
      url: `/api/tenants/${fixture.tenantId}/search?q=${first.code}`,
      headers: { authorization: `Bearer ${access.accessToken}` },
    });
    expect(search.statusCode, search.body).toBe(200);
    const result = searchResponseSchema.parse(search.json<unknown>());
    expect(result.mode).toBe('code');
    expect(result.items.map((item) => item.id)).toEqual([first.id]);
    expect(
      (await fixture.request(fixture.outsider, 'GET', `/tasks?code=${first.code}`)).statusCode,
    ).toBe(404);
    const invalid = await fixture.request(fixture.leader, 'POST', '/tasks', {
      ...body,
      code: 'SCOPED-T-1',
    });
    expect(invalid.statusCode).toBe(400);
    const deleted = await fixture.request(fixture.leader, 'DELETE', `/tasks/${first.id}?version=0`);
    expect(deleted.statusCode, deleted.body).toBe(204);
    const next = await fixture.request(fixture.leader, 'POST', '/tasks', body);
    expect(taskResponse.parse(next.json<unknown>()).code).toBe('SCOPED-T-4');
  });
});
