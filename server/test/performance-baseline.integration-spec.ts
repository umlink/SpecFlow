import { fixtureCode } from './support/business-code.js';
import { it, expect } from 'vitest';
import { Prisma } from '@prisma/client';
import { cpus, totalmem, freemem, platform, arch } from 'node:os';
import { mkdir, writeFile, statfs } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { newId } from '../src/common/utils/id.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { scopedFixture } from './support/scoped-fixture.js';
import { testDatabase } from './support/database.js';

// Opt in explicitly. The normal integration suite must not silently reseed a million rows.
it.skipIf(process.env.KRFLOW_PERF !== '1')(
  'records the isolated 200k-task/1m-entry baseline and cleans only its own tenant',
  async () => {
    const output = new URL(
      '../../docs/temp/performance/performance-baseline.json',
      import.meta.url,
    );
    await mkdir(new URL('.', output), { recursive: true });
    const f = await scopedFixture(),
      extraUsers: string[] = [];
    const retain = process.env.KRFLOW_PERF_RETAIN === '1';
    await f.db.tenants.update({
      where: { id: f.tenantId },
      data: { name: 'PERFORMANCE ' + f.tenantId },
    });
    const result: Record<string, unknown> = {
      scope: 'Single isolated tenant only; not 50 tenants, Docker replicas or true cold cache.',
      startedAt: new Date().toISOString(),
      node: process.version,
      host: {
        platform: platform(),
        arch: arch(),
        cpus: cpus().length,
        cpu: cpus()[0]?.model,
        totalMemory: totalmem(),
        freeMemory: freemem(),
      },
      tenantId: f.tenantId,
      concurrentLoad:
        'Root integration suite may be running against the same shared test DB; latency is observational, not a clean-room SLA.',
    };
    const measurements: {
      name: string;
      samplesMs: number[];
      statuses: number[];
      responseBytes: number[];
      p95Ms: number;
      targetMs: number | null;
    }[] = [];
    const plans: Record<string, unknown> = {};
    const started = performance.now();
    try {
      const disk = await statfs(process.cwd());
      result.localDisk = {
        blockSize: disk.bsize,
        blocks: disk.blocks,
        availableBlocks: disk.bavail,
      };
      result.database = await f.db
        .$queryRaw`SELECT VERSION() AS version,@@innodb_buffer_pool_size AS bufferPoolBytes,@@max_allowed_packet AS maxPacketBytes,@@max_connections AS maxConnections`;
      const users = [f.leader.userId, f.member.userId, f.outsider.userId];
      for (let i = 3; i < 300; i++) {
        const id = newId();
        users.push(id);
        extraUsers.push(id);
      }
      await f.db.users.createMany({
        data: extraUsers.map((id) => ({
          id,
          email: id + '@performance.test',
          username: id,
          displayName: 'Synthetic performance member',
          passwordHash: 'fixture-no-login',
        })),
      });
      await f.db.tenantMembers.createMany({
        data: extraUsers.map((userId) => ({
          id: newId(),
          tenantId: f.tenantId,
          userId,
          role: 'member',
          joinedAt: new Date('2025-01-01'),
        })),
      });
      const projects = [f.projectId];
      for (let i = 1; i < 150; i++) projects.push(newId());
      await f.db.projects.createMany({
        data: projects.slice(1).map((id, index) => ({
          id,
          tenantId: f.tenantId,
          key: 'PERF' + index,
          name: 'Synthetic project ' + index,
          leaderId: f.leader.userId,
          createdBy: f.leader.userId,
        })),
      });
      for (let p = 0; p < projects.length; p++) {
        const projectId = projects[p];
        if (!projectId) throw new Error('Missing project');
        await f.db.projectMembers.createMany({
          skipDuplicates: true,
          data: users.map((userId) => ({
            id: newId(),
            tenantId: f.tenantId,
            projectId,
            userId,
            role: userId === f.leader.userId ? 'leader' : 'member',
            joinedAt: new Date('2025-01-01'),
          })),
        });
        await f.db.projectMemberPeriods.createMany({
          data: users.map((userId) => ({
            id: newId(),
            tenantId: f.tenantId,
            projectId,
            userId,
            joinedAt: new Date('2025-01-01'),
          })),
        });
      }
      const iterationId = newId();
      await f.db.iterations.create({
        data: {
          code: fixtureCode('I'),
          id: iterationId,
          tenantId: f.tenantId,
          projectId: f.projectId,
          name: 'Dense baseline iteration',
          status: 'pending_release',
          plannedStartDate: new Date('2025-10-01'),
          plannedEndDate: new Date('2026-10-28'),
          actualStartedAt: new Date('2025-10-01'),
          createdBy: f.leader.userId,
        },
      });
      const tasks: { id: string; projectId: string; assigneeId: string; status: string }[] = [];
      const states = ['todo', 'in_progress', 'blocked', 'done', 'cancelled'];
      const now = Date.now();
      for (let start = 0; start < 200000; start += 1000) {
        const rows: Prisma.TasksCreateManyInput[] = [];
        for (let i = start; i < start + 1000; i++) {
          const projectId = projects[i < 40000 ? 0 : 1 + ((i - 40000) % 149)],
            assigneeId = users[i % users.length],
            status = states[i % states.length];
          if (!projectId || !assigneeId || !status) throw new Error('Missing synthetic row');
          const id = newId();
          tasks.push({ id, projectId, assigneeId, status });
          const due = new Date(now + ((i % 61) - 30) * 86400000);
          due.setUTCHours(0, 0, 0, 0);
          rows.push({
            id,
            code: fixtureCode('T'),
            tenantId: f.tenantId,
            projectId,
            iterationId: projectId === f.projectId ? iterationId : null,
            title: i % 97 === 0 ? '性能检索 needle ' + i : '合成任务 ' + i,
            descriptionMd: 'Synthetic non-sensitive performance text',
            priority: 'P2',
            status,
            assigneeId,
            estimateHours: '2.00',
            dueDate: due,
            createdBy: f.leader.userId,
            createdAt: new Date('2025-10-01'),
            updatedAt: new Date(now - (i % 30) * 60000),
          });
        }
        await f.db.tasks.createMany({ data: rows });
        if (start % 50000 === 0) process.stdout.write('Seeded tasks ' + (start + 1000) + '\n');
      }
      for (let start = 0; start < 1000000; start += 2000) {
        const rows: Prisma.TimeEntriesCreateManyInput[] = [];
        for (let i = start; i < start + 2000; i++) {
          const task = tasks[i % tasks.length];
          if (!task) throw new Error('Missing task');
          const workDate = new Date(Date.UTC(2025, 9, 1) + (Math.floor(i / 300) % 300) * 86400000);
          rows.push({
            id: newId(),
            tenantId: f.tenantId,
            projectId: task.projectId,
            taskId: task.id,
            userId: task.assigneeId,
            workDate,
            hours: '0.50',
            note: null,
            createdBy: f.leader.userId,
            updatedBy: f.leader.userId,
            createdAt: workDate,
          });
        }
        await f.db.timeEntries.createMany({ data: rows });
        if (start % 200000 === 0) process.stdout.write('Seeded entries ' + (start + 2000) + '\n');
      }
      for (let start = 0; start < 40000; start += 1000) {
        const dense = tasks.slice(start, start + 1000);
        const history: Prisma.TaskStatusHistoryCreateManyInput[] = [],
          scope: Prisma.IterationScopeEventsCreateManyInput[] = [];
        for (const row of dense) {
          history.push({
            id: newId(),
            tenantId: f.tenantId,
            projectId: f.projectId,
            taskId: row.id,
            taskVersion: 0,
            fromStatus: null,
            toStatus: row.status,
            actorId: f.leader.userId,
            metadata: { effectiveDate: '2025-10-01' },
            createdAt: new Date('2025-10-01T00:00:01Z'),
          });
          scope.push({
            id: newId(),
            tenantId: f.tenantId,
            iterationId,
            objectType: 'task',
            taskId: row.id,
            eventType: 'added',
            effectiveDate: new Date('2025-10-01'),
            actorId: f.leader.userId,
            metadata: {},
            createdAt: new Date('2025-10-01T00:00:01Z'),
          });
        }
        await f.db.taskStatusHistory.createMany({ data: history });
        await f.db.iterationScopeEvents.createMany({ data: scope });
      }
      result.seed = {
        tenants: 1,
        users: 300,
        projects: 150,
        projectMembers: 45000,
        tasks: await f.db.tasks.count({ where: { tenantId: f.tenantId } }),
        timeEntries: await f.db.timeEntries.count({ where: { tenantId: f.tenantId } }),
        denseProjectTasks: 40000,
        denseIterationEvents: 40000,
        denseTaskHistory: 40000,
        elapsedMs: performance.now() - started,
      };
      expect(await f.db.tasks.count({ where: { tenantId: f.tenantId } })).toBe(200000);
      expect(await f.db.timeEntries.count({ where: { tenantId: f.tenantId } })).toBe(1000000);
      const explain = async (name: string, query: Prisma.Sql) => {
        try {
          plans[name] = await f.db.$queryRaw(Prisma.sql`EXPLAIN FORMAT=JSON ${query}`);
        } catch (error) {
          plans[name] = { error: error instanceof Error ? error.name : 'Unknown' };
        }
      };
      await explain(
        'task-list',
        Prisma.sql`SELECT id,title,status,updated_at FROM tasks WHERE tenant_id=${f.tenantId} AND project_id=${f.projectId} ORDER BY updated_at DESC,id DESC LIMIT 21`,
      );
      await explain(
        'task-count',
        Prisma.sql`SELECT COUNT(*) FROM tasks WHERE tenant_id=${f.tenantId} AND project_id=${f.projectId}`,
      );
      await explain(
        'task-status-list',
        Prisma.sql`SELECT id,title,status,updated_at FROM tasks WHERE tenant_id=${f.tenantId} AND project_id=${f.projectId} AND status='todo' ORDER BY updated_at DESC,id DESC LIMIT 21`,
      );
      await explain(
        'task-status-count',
        Prisma.sql`SELECT COUNT(*) FROM tasks WHERE tenant_id=${f.tenantId} AND project_id=${f.projectId} AND status='todo'`,
      );
      await explain(
        'search-fulltext',
        Prisma.sql`SELECT t.id FROM tasks t WHERE t.tenant_id=${f.tenantId} AND MATCH(t.title,t.description_md) AGAINST('+性能*' IN BOOLEAN MODE) AND EXISTS(SELECT 1 FROM project_members pm WHERE pm.tenant_id=t.tenant_id AND pm.project_id=t.project_id AND pm.user_id=${f.leader.userId} AND pm.status='active') ORDER BY t.updated_at DESC,t.id DESC LIMIT 21`,
      );
      await explain(
        'search-one-character',
        Prisma.sql`SELECT t.id FROM tasks t WHERE t.tenant_id=${f.tenantId} AND (t.title LIKE '%检%' OR t.description_md LIKE '%检%') AND EXISTS(SELECT 1 FROM project_members pm WHERE pm.tenant_id=t.tenant_id AND pm.project_id=t.project_id AND pm.user_id=${f.leader.userId} AND pm.status='active') ORDER BY t.updated_at DESC,t.id DESC LIMIT 21`,
      );
      await explain(
        'time-aggregate',
        Prisma.sql`SELECT task_id,SUM(hours) FROM time_entries WHERE tenant_id=${f.tenantId} AND project_id=${f.projectId} AND work_date BETWEEN '2025-10-01' AND '2026-10-28' GROUP BY task_id`,
      );
      await explain(
        'ai-recovery',
        Prisma.sql`SELECT id FROM ai_requests WHERE status='processing' AND deadline_at<=UTC_TIMESTAMP(3) ORDER BY deadline_at,id LIMIT 100`,
      );
      await explain(
        'reminder-index',
        Prisma.sql`SELECT id FROM tasks FORCE INDEX(idx_tasks_project_due) WHERE tenant_id=${f.tenantId} AND project_id=${f.projectId} AND due_date BETWEEN '2026-10-26' AND '2026-10-30' AND status IN ('todo','in_progress','blocked') AND assignee_id IS NOT NULL ORDER BY id LIMIT 200`,
      );
      const access = await f.app.get(AuthService).issueAccess(f.leader, f.tenantId),
        base = `/api/tenants/${f.tenantId}/projects/${f.projectId}`;
      const measure = async (name: string, path: string, targetMs: number | null, samples = 10) => {
        const durations: number[] = [],
          statuses: number[] = [],
          bytes: number[] = [];
        for (let i = 0; i < samples; i++) {
          const begin = performance.now();
          const response = await f.app.inject({
            method: 'GET',
            url: path,
            headers: { authorization: 'Bearer ' + access.accessToken },
          });
          durations.push(performance.now() - begin);
          statuses.push(response.statusCode);
          bytes.push(response.rawPayload.length);
        }
        const sorted = [...durations].sort((a, b) => a - b);
        measurements.push({
          name,
          samplesMs: durations,
          statuses,
          responseBytes: bytes,
          p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0,
          targetMs,
        });
        process.stdout.write(
          'Measured ' +
            name +
            ' ' +
            JSON.stringify({ statuses, p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1] }) +
            '\n',
        );
      };
      await measure('task-list-and-exact-count', base + '/tasks?limit=20', 800);
      await measure('task-status-list-and-exact-count', base + '/tasks?status=todo&limit=20', 800);
      await measure(
        'search-fulltext-and-count',
        `/api/tenants/${f.tenantId}/search?q=${encodeURIComponent('性能')}&limit=20`,
        1000,
      );
      await measure(
        'search-one-char-and-count',
        `/api/tenants/${f.tenantId}/search?q=${encodeURIComponent('检')}&limit=20`,
        1000,
      );
      await measure('dashboard', base + '/dashboard', 1500);
      await measure(
        'time-summary',
        base + '/time-summary?startDate=2025-10-01&endDate=2026-10-28',
        1500,
      );
      await measure('iteration-detail', base + '/iterations/' + iterationId, null, 3);
      await measure(
        'iteration-release-preview',
        base + '/iterations/' + iterationId + '/release-preview',
        null,
        3,
      );
      await measure(
        'iteration-burndown',
        base + '/iterations/' + iterationId + '/burndown',
        null,
        3,
      );
      result.hasHttpFailures = measurements.some((row) =>
        row.statuses.some((status) => status !== 200),
      );
      result.observedTargets = measurements
        .filter((row) => row.targetMs !== null)
        .map((row) => ({
          name: row.name,
          observedP95: row.p95Ms,
          target: row.targetMs,
          metInThisRun:
            row.p95Ms < Number(row.targetMs) && row.statuses.every((status) => status === 200),
        }));
    } finally {
      result.measurements = measurements;
      result.explain = plans;
      result.finishedMeasurementAt = new Date().toISOString();
      result.memory = process.memoryUsage();
      result.resourceUsage = process.resourceUsage();
      const serialize = (value: unknown) =>
        JSON.stringify(
          value,
          (_key: string, item: unknown) => (typeof item === 'bigint' ? item.toString() : item),
          2,
        ) + '\n';
      await writeFile(output, serialize(result));
      if (retain && result.seed) {
        result.cleanup = {
          completed: false,
          reason: 'Explicit KRFLOW_PERF_RETAIN=1; fixture retained for optimization.',
          command: 'node --env-file=.env.test scripts/performance-fixture.mjs cleanup',
        };
        await f.app.close();
        await f.db.$disconnect();
        await writeFile(output, serialize(result));
      } else {
        const cleanupStarted = performance.now();
        // Fixture teardown may use bounded commits; business source mutations may not.
        let deleted: number;
        do {
          deleted = await f.db
            .$executeRaw`DELETE FROM time_entries WHERE tenant_id=${f.tenantId} LIMIT 10000`;
        } while (deleted);
        do {
          deleted = await f.db
            .$executeRaw`DELETE FROM task_status_history WHERE tenant_id=${f.tenantId} LIMIT 10000`;
        } while (deleted);
        do {
          deleted = await f.db
            .$executeRaw`DELETE FROM iteration_scope_events WHERE tenant_id=${f.tenantId} LIMIT 10000`;
        } while (deleted);
        do {
          deleted = await f.db
            .$executeRaw`DELETE FROM tasks WHERE tenant_id=${f.tenantId} LIMIT 10000`;
        } while (deleted);
        await f.cleanup();
        const cleanupDb = testDatabase();
        try {
          await cleanupDb.users.deleteMany({ where: { id: { in: extraUsers } } });
          expect(await cleanupDb.tenants.count({ where: { id: f.tenantId } })).toBe(0);
        } finally {
          await cleanupDb.$disconnect();
        }
        result.cleanup = { completed: true, elapsedMs: performance.now() - cleanupStarted };
        await writeFile(output, serialize(result));
      }
    }
  },
  1_800_000,
);
