import { createHash } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const ids = {
  tenantId: '01900000-0000-7000-8000-000000000002',
  projectId: '01900000-0000-7000-8000-000000000003',
  requirementId: '01900000-0000-7000-8000-000000000007',
  ownerId: '01900000-0000-7000-8000-000000000001',
  basisId: '01900000-0000-7000-8000-000000000011',
  humanRunId: '01900000-0000-7000-8000-000000000021',
  aiRunId: '01900000-0000-7000-8000-000000000022',
  bulkHumanRunId: '01900000-0000-7000-8000-000000000023',
  bulkAiRunId: '01900000-0000-7000-8000-000000000024',
};
const CASE_COUNT = 200;
const caseIds = Array.from(
  { length: CASE_COUNT },
  (_, i) => `01900000-0000-7000-8000-${String(31 + i).padStart(12, '0')}`,
);
const itemId = (runIndex, caseIndex) =>
  `01900000-0000-7000-8000-${String(100 + runIndex * CASE_COUNT + caseIndex).padStart(12, '0')}`;
const clarificationId = '01900000-0000-7000-8000-000000000041';
const stableHash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const featuredNames = [
  '查看需求测试用例',
  '校验步骤预期',
  '人工通过回写',
  '人工失败回写',
  'AI通过回写',
  '历史结果过期提示',
  '不明确标注',
  '双通道结果并列',
];
const titleFor = (index) =>
  featuredNames[index] ?? `批量演示用例 ${String(index + 1).padStart(3, '0')}`;
const statusesFor = (index) => {
  if (index % 17 === 1) return 'failed';
  if (index % 19 === 2) return 'blocked';
  if (index % 23 === 3) return 'skipped';
  if (index % 29 === 4) return 'not_run';
  return 'passed';
};
const points = [
  ['P-001', 'acceptance', '成员可以查看当前需求的测试用例。'],
  ['P-002', 'acceptance', '测试用例必须包含可判定的步骤预期。'],
  ['P-003', 'scenario', '人工测试可以逐条记录通过、失败、阻塞或跳过。'],
  ['P-004', 'scenario', 'AI 测试结果与人工结果保持独立。'],
  ['P-005', 'constraint', '需求内容变化后，历史执行结果需要显示为过期。'],
  ['P-006', 'constraint', '不明确标注需要保留问题和人工处理理由。'],
].map(([pointId, kind, quote]) => ({ pointId, kind, source: 'requirement', quote }));
const steps = (index) => [
  {
    stepId: `demo-${index}-1`,
    action: '打开测试用例页面',
    expected: '页面显示当前需求及其测试用例列表。',
  },
  {
    stepId: `demo-${index}-2`,
    action: '执行用例中的验证动作',
    expected: '系统显示与当前依据一致的可判定结果。',
  },
];
const context = {
  environmentId: '开发环境',
  environmentVersion: 'seed-20261101',
  repoRef: 'krflow',
  commit: null,
  artifactHash: null,
  workspaceSummaryMd: null,
  notesMd: '开发演示数据',
};

export async function seedTestingDemo(db) {
  if (process.env.NODE_ENV !== 'development') throw new Error('DEVELOPMENT_ONLY');
  if (new URL(process.env.DATABASE_URL ?? '').pathname !== '/krflow-dev')
    throw new Error('EXPECTED_KRFLOW_DEV');
  const ready = await Promise.all([
    db.tenants.findUnique({ where: { id: ids.tenantId }, select: { id: true } }),
    db.projects.findUnique({ where: { id: ids.projectId }, select: { id: true, tenantId: true } }),
    db.requirements.findUnique({
      where: { id: ids.requirementId },
      select: { id: true, tenantId: true, projectId: true },
    }),
    db.users.findUnique({ where: { id: ids.ownerId }, select: { id: true } }),
  ]);
  if (
    !ready[0] ||
    !ready[1] ||
    !ready[2] ||
    !ready[3] ||
    ready[1].tenantId !== ids.tenantId ||
    ready[2].tenantId !== ids.tenantId ||
    ready[2].projectId !== ids.projectId
  )
    throw new Error('DEMO_PROJECT_NOT_READY');
  const now = new Date();
  const startedAt = new Date(now.getTime() - 45 * 60 * 1000);
  const finishedAt = new Date(now.getTime() - 15 * 60 * 1000);
  const snapshot = {
    testingRevision: 1,
    testingSourceRevision: 0,
    sources: [{ kind: 'requirement' }],
    points,
    documentSnapshots: [],
  };
  return db.$transaction(
    async (tx) => {
      if (
        !(await tx.testBasisSnapshots.findUnique({
          where: { id: ids.basisId },
          select: { id: true },
        }))
      ) {
        await tx.testBasisSnapshots.create({
          data: {
            id: ids.basisId,
            tenantId: ids.tenantId,
            projectId: ids.projectId,
            requirementId: ids.requirementId,
            seq: 1,
            parentBasisId: null,
            basisHash: stableHash(snapshot),
            snapshotJson: snapshot,
            coverageIssuesJson: [],
            origin: 'human',
            actorId: ids.ownerId,
            requestId: null,
          },
        });
      }
      for (let i = 0; i < caseIds.length; i += 1) {
        const code = `DEMO-C-${i + 1}`;
        const existing = await tx.testCases.findUnique({
          where: { id: caseIds[i] },
          select: { id: true, code: true },
        });
        if (existing && existing.code !== code)
          throw new Error(`TEST_CASE_ID_CONFLICT:${caseIds[i]}`);
        if (!existing)
          await tx.testCases.create({
            data: {
              id: caseIds[i],
              tenantId: ids.tenantId,
              projectId: ids.projectId,
              requirementId: ids.requirementId,
              code,
              title: titleFor(i),
              objectiveMd: '验证测试用例闭环的一个可观察行为。',
              priority: i < 2 ? 'P1' : 'P2',
              method: i % 3 === 0 ? 'manual' : i % 3 === 1 ? 'browser' : 'api',
              preconditionMd: '已登录演示组织并进入 DEMO 项目。',
              testDataMd: '使用开发环境演示数据，不包含真实凭据。',
              stepsJson: steps(i + 1),
              sourceRefsJson: [{ kind: 'basis_point', id: points[i % points.length].pointId }],
              applicabilityMd: '开发环境演示用例。',
              state: 'active',
              originBasisId: ids.basisId,
              reviewedBasisId: ids.basisId,
              version: 0,
              clarityRevision: i === 6 ? 1 : 0,
              createdBy: ids.ownerId,
              updatedBy: ids.ownerId,
            },
          });
      }
      await tx.businessCodeCounters.upsert({
        where: {
          tenantId_projectId_kind: { tenantId: ids.tenantId, projectId: ids.projectId, kind: 'C' },
        },
        create: {
          tenantId: ids.tenantId,
          projectId: ids.projectId,
          kind: 'C',
          lastValue: caseIds.length,
        },
        update: { lastValue: { set: caseIds.length } },
      });
      await tx.requirements.update({
        where: { id: ids.requirementId },
        data: {
          currentTestBasisId: ids.basisId,
          testingRevision: caseIds.length,
          testingSourceRevision: 0,
        },
      });
      const runs = [
        {
          id: ids.humanRunId,
          channel: 'human',
          origin: 'web',
          env: '开发环境',
          statuses: [
            'passed',
            'failed',
            'passed',
            'blocked',
            'skipped',
            'not_run',
            'passed',
            'passed',
          ],
          caseStart: 0,
        },
        {
          id: ids.aiRunId,
          channel: 'ai',
          origin: 'mcp',
          env: '开发环境 AI 执行',
          statuses: [
            'passed',
            'passed',
            'failed',
            'blocked',
            'skipped',
            'not_run',
            'passed',
            'passed',
          ],
          caseStart: 0,
        },
        {
          id: ids.bulkHumanRunId,
          channel: 'human',
          origin: 'web',
          env: '开发环境批量人工执行',
          statuses: Array.from({ length: 100 }, (_, i) => statusesFor(i)),
          caseStart: 0,
        },
        {
          id: ids.bulkAiRunId,
          channel: 'ai',
          origin: 'mcp',
          env: '开发环境批量 AI 执行',
          statuses: Array.from({ length: 100 }, (_, i) => statusesFor(i + 5)),
          caseStart: 100,
        },
      ];
      for (let r = 0; r < runs.length; r += 1) {
        const run = runs[r];
        if (await tx.testRuns.findUnique({ where: { id: run.id }, select: { id: true } })) continue;
        const runContext = { ...context, environmentId: run.env };
        await tx.testRuns.create({
          data: {
            id: run.id,
            tenantId: ids.tenantId,
            projectId: ids.projectId,
            requirementId: ids.requirementId,
            basisId: ids.basisId,
            channel: run.channel,
            origin: run.origin,
            ownerId: ids.ownerId,
            tokenId: null,
            iterationId: null,
            iterationName: null,
            contextJson: runContext,
            contextHash: stableHash(runContext),
            status: 'finished',
            version: 2,
            claimId: null,
            leaseExpiresAt: null,
            startedAt,
            finishedAt,
            createdBy: ids.ownerId,
          },
        });
        await tx.testRunItems.createMany({
          data: run.statuses.map((status, i) => {
            const caseIndex = (run.caseStart ?? 0) + i;
            const terminal = ['passed', 'failed', 'blocked', 'skipped'].includes(status);
            return {
              id: itemId(r, i),
              tenantId: ids.tenantId,
              projectId: ids.projectId,
              runId: run.id,
              caseId: caseIds[caseIndex],
              caseVersion: 0,
              clarityRevision: caseIndex === 6 ? 1 : 0,
              caseSnapshotJson: {
                title: titleFor(caseIndex),
                code: `DEMO-C-${caseIndex + 1}`,
                steps: steps(caseIndex + 1),
              },
              status,
              version: terminal ? 1 : 0,
              observedMd: terminal
                ? status === 'failed'
                  ? '演示数据：第 2 步预期不满足。'
                  : status === 'blocked'
                    ? '演示数据：环境条件不足。'
                    : status === 'skipped'
                      ? '演示数据：本轮跳过。'
                      : '演示数据：验证通过。'
                : null,
              failedStepId: status === 'failed' ? `demo-${caseIndex + 1}-2` : null,
              evidenceJson: terminal
                ? { refs: ['logs/demo-testing'], notesMd: '演示执行记录。' }
                : null,
              startedAt: terminal ? startedAt : null,
              finishedAt: terminal ? finishedAt : null,
            };
          }),
        });
      }
      if (
        !(await tx.testCaseClarifications.findUnique({
          where: { id: clarificationId },
          select: { id: true },
        }))
      )
        await tx.testCaseClarifications.create({
          data: {
            id: clarificationId,
            tenantId: ids.tenantId,
            projectId: ids.projectId,
            requirementId: ids.requirementId,
            caseId: caseIds[6],
            caseVersion: 0,
            stepId: 'demo-7-2',
            issueType: 'unclear_expectation',
            questionMd: '演示问题：异常情况下的预期是否需要补充具体错误提示？',
            observationMd: '当前用例只描述了流程结果。',
            expectedMd: '请补充可判定的错误提示或状态。',
            sourceChannel: 'human',
            actorId: ids.ownerId,
            tokenId: null,
            runId: null,
            runItemId: null,
            state: 'open',
            version: 0,
          },
        });
      return {
        ok: true,
        tenantId: ids.tenantId,
        projectId: ids.projectId,
        requirementId: ids.requirementId,
        testCases: caseIds.length,
        runs: runs.length,
        openClarifications: 1,
      };
    },
    { maxWait: 5000, timeout: 20000 },
  );
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const db = new PrismaClient();
  try {
    console.log(JSON.stringify(await seedTestingDemo(db)));
  } catch (error) {
    console.error(
      JSON.stringify({
        ok: false,
        code: error instanceof Error ? error.message : 'TESTING_DEMO_SEED_FAILED',
      }),
    );
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
