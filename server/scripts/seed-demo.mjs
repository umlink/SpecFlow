import { pathToFileURL } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { hash, argon2id } from 'argon2';
import { z } from 'zod';
import { nextBusinessCode } from '../dist/modules/work-items/business-code.js';

export const DEMO_IDS = Object.freeze({
  owner: '01900000-0000-7000-8000-000000000001',
  tenant: '01900000-0000-7000-8000-000000000002',
  project: '01900000-0000-7000-8000-000000000003',
  tenantMember: '01900000-0000-7000-8000-000000000004',
  projectMember: '01900000-0000-7000-8000-000000000005',
  period: '01900000-0000-7000-8000-000000000006',
  requirement: '01900000-0000-7000-8000-000000000007',
  task: '01900000-0000-7000-8000-000000000008',
});
const inputSchema = z.object({
  ownerPassword: z.string().min(12).max(128),
  ownerEmail: z.email().default('demo-owner@example.test'),
});

/** Adds only reserved demo records; reruns never update passwords, roles or content. */
export async function seedDemo(db, raw) {
  const input = inputSchema.parse(raw);
  const email = input.ownerEmail.trim().toLowerCase();
  const passwordHash = await hash(input.ownerPassword, {
    type: argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
  return db.$transaction(
    async (tx) => {
      const account = await tx.users.findFirst({
        where: { OR: [{ id: DEMO_IDS.owner }, { email }, { username: 'aiflow-demo-owner' }] },
      });
      if (
        account &&
        (account.id !== DEMO_IDS.owner ||
          account.email !== email ||
          account.username !== 'aiflow-demo-owner')
      )
        throw new Error('DEMO_IDENTITY_CONFLICT');
      const tenant = await tx.tenants.findFirst({
        where: { OR: [{ id: DEMO_IDS.tenant }, { slug: 'aiflow-demo' }] },
      });
      if (
        tenant &&
        (tenant.id !== DEMO_IDS.tenant ||
          tenant.slug !== 'aiflow-demo' ||
          tenant.ownerUserId !== DEMO_IDS.owner)
      )
        throw new Error('DEMO_TENANT_CONFLICT');
      const project = await tx.projects.findFirst({
        where: { OR: [{ id: DEMO_IDS.project }, { tenantId: DEMO_IDS.tenant, key: 'DEMO' }] },
      });
      if (
        project &&
        (project.id !== DEMO_IDS.project ||
          project.tenantId !== DEMO_IDS.tenant ||
          project.key !== 'DEMO')
      )
        throw new Error('DEMO_PROJECT_CONFLICT');
      if (!account)
        await tx.users.create({
          data: {
            id: DEMO_IDS.owner,
            email,
            username: 'aiflow-demo-owner',
            passwordHash,
            displayName: '演示负责人',
          },
        });
      if (!tenant)
        await tx.tenants.create({
          data: {
            id: DEMO_IDS.tenant,
            slug: 'aiflow-demo',
            name: 'SpecFlow 独立演示组织',
            status: 'active',
            ownerUserId: DEMO_IDS.owner,
            activatedAt: new Date(),
          },
        });
      await tx.tenantSettings.createMany({
        skipDuplicates: true,
        data: { tenantId: DEMO_IDS.tenant, notificationDefaults: {} },
      });
      await tx.tenantMembers.createMany({
        skipDuplicates: true,
        data: {
          id: DEMO_IDS.tenantMember,
          tenantId: DEMO_IDS.tenant,
          userId: DEMO_IDS.owner,
          role: 'owner',
          status: 'active',
          joinedAt: new Date(),
        },
      });
      if (!project)
        await tx.projects.create({
          data: {
            id: DEMO_IDS.project,
            tenantId: DEMO_IDS.tenant,
            key: 'DEMO',
            name: '研发协作演示',
            leaderId: DEMO_IDS.owner,
            createdBy: DEMO_IDS.owner,
          },
        });
      await tx.projectMembers.createMany({
        skipDuplicates: true,
        data: {
          id: DEMO_IDS.projectMember,
          tenantId: DEMO_IDS.tenant,
          projectId: DEMO_IDS.project,
          userId: DEMO_IDS.owner,
          role: 'leader',
          status: 'active',
          joinedAt: new Date(),
        },
      });
      await tx.projectMemberPeriods.createMany({
        skipDuplicates: true,
        data: {
          id: DEMO_IDS.period,
          tenantId: DEMO_IDS.tenant,
          projectId: DEMO_IDS.project,
          userId: DEMO_IDS.owner,
          joinedAt: new Date(),
        },
      });
      if (!(await tx.requirements.findUnique({ where: { id: DEMO_IDS.requirement } })))
        await tx.requirements.create({
          data: {
            id: DEMO_IDS.requirement,
            code: await nextBusinessCode(tx, DEMO_IDS.tenant, DEMO_IDS.project, 'R'),
            tenantId: DEMO_IDS.tenant,
            projectId: DEMO_IDS.project,
            title: '体验需求、任务与工时协作',
            status: 'confirmed',
            priority: 'P2',
            assigneeId: DEMO_IDS.owner,
            createdBy: DEMO_IDS.owner,
          },
        });
      if (!(await tx.tasks.findUnique({ where: { id: DEMO_IDS.task } })))
        await tx.tasks.create({
          data: {
            id: DEMO_IDS.task,
            code: await nextBusinessCode(tx, DEMO_IDS.tenant, DEMO_IDS.project, 'T'),
            tenantId: DEMO_IDS.tenant,
            projectId: DEMO_IDS.project,
            requirementId: DEMO_IDS.requirement,
            title: '阅读演示需求并记录实际投入',
            status: 'todo',
            priority: 'P2',
            assigneeId: DEMO_IDS.owner,
            estimateHours: '2.00',
            createdBy: DEMO_IDS.owner,
          },
        });
      return {
        ok: true,
        tenantId: DEMO_IDS.tenant,
        projectId: DEMO_IDS.project,
        ownerCreated: !account,
      };
    },
    { maxWait: 5000, timeout: 10000 },
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = new PrismaClient();
  try {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL_REQUIRED');
    const result = await seedDemo(db, {
      ownerPassword: process.env.DEMO_OWNER_PASSWORD,
      ownerEmail: process.env.DEMO_OWNER_EMAIL,
    });
    console.log(JSON.stringify(result));
  } catch {
    console.error(JSON.stringify({ ok: false, code: 'DEMO_SEED_FAILED' }));
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
