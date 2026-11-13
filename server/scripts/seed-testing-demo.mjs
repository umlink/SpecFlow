import { PrismaClient } from '@prisma/client';
import { pathToFileURL } from 'node:url';
const ids = {
  tenantId: '01900000-0000-7000-8000-000000000002',
  projectId: '01900000-0000-7000-8000-000000000003',
  requirementId: '01900000-0000-7000-8000-000000000007',
  ownerId: '01900000-0000-7000-8000-000000000001',
};
export async function seedTestingDemo(db) {
  if (
    process.env.NODE_ENV !== 'development' ||
    new URL(process.env.DATABASE_URL ?? '').pathname !== '/krflow-dev'
  )
    throw new Error('DEVELOPMENT_ONLY');
  const requirement = await db.requirements.findFirst({
    where: { id: ids.requirementId, tenantId: ids.tenantId, projectId: ids.projectId },
    select: { id: true, currentTestBasisId: true },
  });
  if (!requirement) throw new Error('Seed the demo project and requirement first.');
  await db.$transaction(
    async (tx) => {
      const moduleId = '01900000-0000-7000-8000-000000000300';
      await tx.requirementBusinessModules.upsert({
        where: { id: moduleId },
        create: {
          id: moduleId,
          tenantId: ids.tenantId,
          projectId: ids.projectId,
          requirementId: ids.requirementId,
          name: '演示业务模块',
        },
        update: {},
      });
      for (let index = 1; index <= 200; index++) {
        const id = `01900000-0000-7000-8000-${String(30 + index).padStart(12, '0')}`;
        const body = {
          title: `演示测试用例 ${index}`,
          priority: 'P2',
          method: index % 2 ? 'manual' : 'browser',
          executionStatus: index % 7 === 0 ? 'failed' : index % 3 === 0 ? 'passed' : 'pending',
          assigneeId: ids.ownerId,
          businessModuleId: moduleId,
          preconditionMd: '已登录演示项目。',
          stepsJson: [
            {
              stepId: `demo-${index}-1`,
              action: '打开目标页面',
              expected: '页面显示当前需求及其业务内容。',
            },
          ],
          sourceRefsJson: [],
          reviewedBasisId: requirement.currentTestBasisId,
          state: 'active',
          updatedBy: ids.ownerId,
        };
        await tx.testCases.upsert({
          where: { id },
          create: {
            ...body,
            id,
            tenantId: ids.tenantId,
            projectId: ids.projectId,
            requirementId: ids.requirementId,
            code: `DEMO-C-${index}`,
            createdBy: ids.ownerId,
          },
          update: body,
        });
      }
      await tx.businessCodeCounters.upsert({
        where: {
          tenantId_projectId_kind: { tenantId: ids.tenantId, projectId: ids.projectId, kind: 'C' },
        },
        create: { tenantId: ids.tenantId, projectId: ids.projectId, kind: 'C', lastValue: 200 },
        update: { lastValue: 200 },
      });
    },
    { timeout: 30000 },
  );
  return { cases: 200 };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = new PrismaClient();
  try {
    console.log(JSON.stringify(await seedTestingDemo(db)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'SEED_FAILED');
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
