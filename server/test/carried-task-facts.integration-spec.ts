import { errorCodeNumbers } from '../src/common/errors/error-code-numbers.js';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { FakeStorage } from './support/fake-storage.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { newId } from '../src/common/utils/id.js';
import { todayIn } from '../src/common/utils/calendar.js';
import { taskResponse } from '../src/modules/tasks/dto/tasks.dto.js';
import { requirementResponse } from '../src/modules/requirements/dto/requirements.dto.js';
import { iterationResponseSchema } from '../src/modules/iterations/dto/iterations.dto.js';
import {
  closePreview,
  closeResponse,
} from '../src/modules/iterations/dto/iteration-execution.dto.js';
import { attachmentSchema } from '../src/modules/attachments/dto/attachments.dto.js';

let f: ScopedFixture;
beforeEach(async () => {
  f = await scopedFixture(new FakeStorage());
});
afterEach(async () => {
  await f?.cleanup();
});
const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDN8AAAAASUVORK5CYII=',
  'base64',
);
async function upload() {
  const boundary = 'carried-' + newId();
  const access = await f.app.get(AuthService).issueAccess(f.member, f.tenantId);
  return f.app.inject({
    method: 'POST',
    url: `/api/tenants/${f.tenantId}/projects/${f.projectId}/attachments`,
    headers: {
      authorization: 'Bearer ' + access.accessToken,
      'content-type': 'multipart/form-data; boundary=' + boundary,
    },
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="pixel.png"\r\nContent-Type: image/png\r\n\r\n`,
      ),
      pixel,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
}

it.each(['done', 'cancelled'] as const)(
  'ST54 keeps one carried task facts maintainable and execution blocked when its %s requirement stays in the reopened old iteration',
  async (parentStatus) => {
    const settings = await f.db.tenantSettings.findUniqueOrThrow({
      where: { tenantId: f.tenantId },
    });
    const workDate = todayIn(settings.timezone);
    const createdIteration = await f.request(f.leader, 'POST', '/iterations', {
      name: 'ST54 old iteration',
      plannedStartDate: workDate,
      plannedEndDate: workDate,
    });
    expect(createdIteration.statusCode, createdIteration.body).toBe(201);
    const iteration = iterationResponseSchema.parse(createdIteration.json<unknown>());
    const started = await f.request(f.leader, 'POST', `/iterations/${iteration.id}/start`, {
      version: 0,
    });
    expect(started.statusCode, started.body).toBe(200);
    const createdRequirement = await f.request(f.member, 'POST', '/requirements', {
      title: 'Terminal requirement',
      iterationId: iteration.id,
    });
    expect(createdRequirement.statusCode, createdRequirement.body).toBe(201);
    const requirement = requirementResponse.parse(createdRequirement.json<unknown>());
    const createdTask = await f.request(f.member, 'POST', '/tasks', {
      title: 'Same carried task',
      requirementId: requirement.id,
      assigneeId: f.member.userId,
      estimateHours: '4.00',
    });
    expect(createdTask.statusCode, createdTask.body).toBe(201);
    const task = taskResponse.parse(createdTask.json<unknown>());
    expect(
      (
        await f.request(f.member, 'POST', `/tasks/${task.id}/transition`, {
          version: 0,
          to: 'in_progress',
        })
      ).statusCode,
    ).toBe(200);
    const terminal =
      parentStatus === 'done'
        ? await f.request(f.member, 'POST', `/requirements/${requirement.id}/transition`, {
            version: 0,
            to: 'done',
            confirmCompletion: true,
          })
        : await f.request(f.member, 'POST', `/requirements/${requirement.id}/cancel`, {
            version: 0,
            confirm: true,
          });
    expect(terminal.statusCode, terminal.body).toBe(200);
    const previewResult = await f.request(
      f.leader,
      'GET',
      `/iterations/${iteration.id}/close-preview`,
    );
    expect(previewResult.statusCode, previewResult.body).toBe(200);
    const preview = closePreview.parse(previewResult.json<unknown>());
    const closedResult = await f.request(f.leader, 'POST', `/iterations/${iteration.id}/close`, {
      version: preview.version,
      summaryHash: preview.summaryHash,
      confirmCarryOver: true,
    });
    expect(closedResult.statusCode, closedResult.body).toBe(200);
    const closed = closeResponse.parse(closedResult.json<unknown>());
    const snapshot = await f.db.iterationCloseSnapshots.findUniqueOrThrow({
      where: { id: closed.closeSnapshotId },
    });
    const frozen = JSON.stringify(snapshot.snapshotJson);
    const state = () =>
      f.db.tasks.findUniqueOrThrow({
        where: { id: task.id },
        select: {
          id: true,
          status: true,
          version: true,
          iterationId: true,
          requirementId: true,
          hasCloseSnapshot: true,
        },
      });
    expect(await state()).toMatchObject({
      status: 'in_progress',
      iterationId: null,
      requirementId: requirement.id,
      hasCloseSnapshot: true,
    });
    expect(
      await f.db.requirements.findUniqueOrThrow({ where: { id: requirement.id } }),
    ).toMatchObject({ status: parentStatus, iterationId: iteration.id });
    const refuseExecution = async () => {
      const before = await state();
      for (const to of ['todo', 'blocked', 'done'] as const) {
        const result = await f.request(f.member, 'POST', `/tasks/${task.id}/transition`, {
          version: before.version,
          to,
          ...(to === 'blocked' ? { blockedReason: 'Cannot resume carried task' } : {}),
        });
        expect(result.statusCode, result.body).toBe(409);
        expect(result.json<{ code: number }>().code).toBe(errorCodeNumbers.STATE_CONFLICT);
        expect(await state()).toEqual(before);
      }
    };
    await refuseExecution();

    // Every positive operation below targets exactly the same carried task.
    const uploaded = await upload();
    expect(uploaded.statusCode, uploaded.body).toBe(201);
    const file = attachmentSchema.parse(uploaded.json<unknown>());
    const beforeEdit = await state();
    const edited = await f.request(f.member, 'PATCH', `/tasks/${task.id}`, {
      version: beforeEdit.version,
      title: 'Maintained carried task',
      descriptionMd: 'Content maintenance remains allowed',
      attachments: { mountIds: [file.id] },
    });
    expect(edited.statusCode, edited.body).toBe(200);
    expect((await f.request(f.member, 'GET', `/attachments/${file.id}/content`)).statusCode).toBe(
      200,
    );
    expect(
      await f.db.attachmentReferences.count({
        where: {
          tenantId: f.tenantId,
          attachmentId: file.id,
          documentType: 'task',
          documentId: task.id,
        },
      }),
    ).toBe(1);
    const comment = {
      documentType: 'task',
      documentId: task.id,
      bodyMd: 'Comment on the same carried task',
    };
    expect((await f.request(f.member, 'POST', '/comments', comment)).statusCode).toBe(201);
    const time = { taskId: task.id, workDate, hours: '0.50' };
    const logged = await f.request(f.member, 'POST', '/time-entries', time);
    expect(logged.statusCode, logged.body).toBe(201);
    expect(await f.db.timeEntries.count({ where: { tenantId: f.tenantId, taskId: task.id } })).toBe(
      1,
    );
    await refuseExecution();

    const reopened = await f.request(f.leader, 'POST', `/iterations/${iteration.id}/reopen`, {
      version: closed.version,
    });
    expect(reopened.statusCode, reopened.body).toBe(200);
    expect((await state()).iterationId).toBeNull();
    expect(
      (await f.db.requirements.findUniqueOrThrow({ where: { id: requirement.id } })).iterationId,
    ).toBe(iteration.id);
    await refuseExecution();

    const project = await f.db.projects.findUniqueOrThrow({ where: { id: f.projectId } });
    const archived = await f.request(f.leader, 'POST', '/archive', { version: project.version });
    expect(archived.statusCode, archived.body).toBe(200);
    const assertWritesDenied = async (code: number) => {
      const current = await state();
      expect(
        (
          await f.request(f.member, 'PATCH', `/tasks/${task.id}`, {
            version: current.version,
            title: 'Must refuse',
          })
        ).statusCode,
      ).toBe(code);
      expect((await f.request(f.member, 'POST', '/comments', comment)).statusCode).toBe(code);
      expect((await f.request(f.member, 'POST', '/time-entries', time)).statusCode).toBe(code);
      expect((await upload()).statusCode).toBe(code);
      expect(await state()).toEqual(current);
      expect(
        await f.db.timeEntries.count({ where: { tenantId: f.tenantId, taskId: task.id } }),
      ).toBe(1);
      expect(
        await f.db.comments.count({
          where: { tenantId: f.tenantId, documentType: 'task', documentId: task.id },
        }),
      ).toBe(1);
    };
    await assertWritesDenied(409);
    expect(
      (await f.request(f.leader, 'POST', '/restore', { version: project.version + 1 })).statusCode,
    ).toBe(200);
    const removed = await f.request(
      f.leader,
      'DELETE',
      `/members/${f.member.userId}?confirmUnassign=true`,
    );
    expect(removed.statusCode, removed.body).toBe(204);
    await assertWritesDenied(404);
    expect((await f.request(f.member, 'GET', `/attachments/${file.id}/content`)).statusCode).toBe(
      404,
    );
    expect(
      (await f.request(f.leader, 'POST', '/members', { userId: f.member.userId })).statusCode,
    ).toBe(201);
    const current = await state();
    const cancelled = await f.request(f.member, 'POST', `/tasks/${task.id}/cancel`, {
      version: current.version,
      confirm: true,
    });
    expect(cancelled.statusCode, cancelled.body).toBe(200);
    expect((await state()).status).toBe('cancelled');
    expect(
      JSON.stringify(
        (
          await f.db.iterationCloseSnapshots.findUniqueOrThrow({
            where: { id: closed.closeSnapshotId },
          })
        ).snapshotJson,
      ),
    ).toBe(frozen);
  },
  60000,
);
