import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { nextBusinessCode } from '../dist/modules/work-items/business-code.js';

const TENANT_ID = '01900000-0000-7000-8000-000000000002';
const OWNER_ID = '01900000-0000-7000-8000-000000000001';
const PROJECT_KEYS = ['DEMO', 'WKTLINE'];

const dateOnly = (value) => new Date(`${value}T00:00:00.000Z`);
const moment = (date, hour = 2) => new Date(`${date}T${String(hour).padStart(2, '0')}:00:00.000Z`);

/** Deterministic UUIDv7 so reruns reuse the same records. */
function seededId(key) {
  const digest = createHash('sha256').update(`aiflow-project-work:${key}`).digest();
  const bytes = Buffer.alloc(16);
  const timestamp = BigInt(Date.UTC(2026, 9, 29));
  bytes.writeUIntBE(Number(timestamp >> 16n), 0, 4);
  bytes.writeUIntBE(Number(timestamp & 0xffffn), 4, 2);
  digest.copy(bytes, 6, 0, 10);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const task = (
  title,
  status,
  priority,
  estimate,
  due,
  created,
  transitions = [],
  blockedReason = null,
) => ({
  title,
  status,
  priority,
  estimate,
  due,
  created,
  transitions,
  blockedReason,
});

const ACTIVE = {
  slug: 'active',
  name: '第 1 迭代 · 核心能力建设',
  status: 'active',
  start: '2026-10-19',
  end: '2026-10-30',
  actualStartedAt: '2026-10-19T01:00:00.000Z',
  created: '2026-10-18',
};

const PLANNED = {
  slug: 'planned',
  name: '第 2 迭代 · 体验优化',
  status: 'planned',
  start: '2026-11-02',
  end: '2026-11-13',
  actualStartedAt: null,
  created: '2026-10-26',
};

const PROJECT_DATA = {
  DEMO: {
    iterations: [
      { ...ACTIVE, goalMd: '打通需求、任务与看板的主链路，验证状态流转、迭代归属与阻塞原因规则。' },
      { ...PLANNED, goalMd: '补齐燃尽统计、范围变化展示与任务筛选体验。' },
    ],
    requirements: [
      {
        slug: 'board',
        title: '需求与任务看板联动',
        status: 'in_progress',
        priority: 'P0',
        iteration: 'active',
        created: '2026-10-20',
        history: [
          ['2026-10-20', 'draft', 'confirmed'],
          ['2026-10-21', 'confirmed', 'in_progress'],
        ],
        descriptionMd:
          '## 背景\n\n需求与任务需要在同一项目视图内联动，成员可以快速了解需求进度与任务分布。\n\n## 范围\n\n- 任务看板四列展示\n- 状态切换与乐观锁校验\n- 阻塞原因必填与历史保留\n- 逾期与负责人筛选',
        tasks: [
          task('设计需求与任务状态流转规则', 'done', 'P1', 6, '2026-10-22', '2026-10-20', [
            ['2026-10-21', 'todo', 'in_progress'],
            ['2026-10-22', 'in_progress', 'done'],
          ]),
          task('实现任务看板四列视图', 'in_progress', 'P0', 8, '2026-10-28', '2026-10-20', [
            ['2026-10-21', 'todo', 'in_progress'],
          ]),
          task('实现任务状态切换与乐观锁校验', 'done', 'P0', 8, '2026-10-24', '2026-10-20', [
            ['2026-10-21', 'todo', 'in_progress'],
            ['2026-10-24', 'in_progress', 'done'],
          ]),
          task('补齐任务筛选与逾期标识', 'todo', 'P1', 5, '2026-10-30', '2026-10-22'),
          task(
            '接入阻塞原因必填校验',
            'blocked',
            'P1',
            3,
            '2026-10-27',
            '2026-10-22',
            [['2026-10-25', 'todo', 'blocked']],
            '等待产品确认阻塞原因的最大长度与看板展示位置',
          ),
          task('编写看板交互回归用例', 'todo', 'P2', 4, '2026-10-30', '2026-10-23'),
          task('看板空状态与加载骨架', 'done', 'P2', 3, '2026-10-25', '2026-10-21', [
            ['2026-10-23', 'todo', 'in_progress'],
            ['2026-10-25', 'in_progress', 'done'],
          ]),
          task('任务详情侧栏支持快速改派', 'in_progress', 'P2', 4, '2026-10-29', '2026-10-24', [
            ['2026-10-26', 'todo', 'in_progress'],
          ]),
        ],
      },
      {
        slug: 'burndown',
        title: '迭代燃尽与范围变化统计',
        status: 'confirmed',
        priority: 'P1',
        iteration: 'planned',
        created: '2026-10-23',
        history: [['2026-10-24', 'draft', 'confirmed']],
        descriptionMd:
          '## 目标\n\n按实际开始日期展示迭代燃尽，明确区分任务范围增减与实际起止时间。\n\n## 口径\n\n- 燃尽只统计执行态任务数\n- 范围事件驱动曲线变化\n- 关闭快照不被后续编辑回写',
        tasks: [
          task('定义燃尽统计口径与范围事件字段', 'todo', 'P1', 5, '2026-11-05', '2026-10-27'),
          task('实现按日剩余任务数聚合', 'todo', 'P0', 8, '2026-11-06', '2026-10-27'),
          task('绘制理想线与实际线', 'todo', 'P1', 6, '2026-11-09', '2026-10-27'),
          task('标注范围增减与实际起止日期', 'todo', 'P2', 4, '2026-11-10', '2026-10-28'),
          task('展示迭代关闭快照与历史区段', 'todo', 'P1', 5, '2026-11-12', '2026-10-28'),
          task('补充统计口径单元测试', 'todo', 'P2', 4, '2026-11-13', '2026-10-28'),
        ],
      },
      {
        slug: 'handover',
        title: '项目成员与负责人交接',
        status: 'done',
        priority: 'P2',
        iteration: 'active',
        created: '2026-10-19',
        history: [
          ['2026-10-20', 'draft', 'confirmed'],
          ['2026-10-21', 'confirmed', 'in_progress'],
          ['2026-10-28', 'in_progress', 'done'],
        ],
        descriptionMd:
          '## 目标\n\n成员移除前完成未完成事项检查与负责人交接，保留历史作者、工时与审计记录。',
        tasks: [
          task('梳理成员移除前的未完成事项检查', 'done', 'P1', 4, '2026-10-21', '2026-10-19', [
            ['2026-10-20', 'todo', 'in_progress'],
            ['2026-10-21', 'in_progress', 'done'],
          ]),
          task('实现负责人交接接口', 'done', 'P1', 6, '2026-10-23', '2026-10-19', [
            ['2026-10-20', 'todo', 'in_progress'],
            ['2026-10-23', 'in_progress', 'done'],
          ]),
          task('交接时保留历史作者与工时', 'done', 'P2', 4, '2026-10-24', '2026-10-19', [
            ['2026-10-22', 'todo', 'in_progress'],
            ['2026-10-24', 'in_progress', 'done'],
          ]),
          task('成员变更写入审计日志', 'done', 'P2', 3, '2026-10-25', '2026-10-19', [
            ['2026-10-25', 'todo', 'done'],
          ]),
          task('交接后项目权限即时生效', 'done', 'P0', 5, '2026-10-27', '2026-10-19', [
            ['2026-10-22', 'todo', 'in_progress'],
            ['2026-10-27', 'in_progress', 'done'],
          ]),
          task('补充负责人交接验收测试', 'done', 'P1', 4, '2026-10-28', '2026-10-19', [
            ['2026-10-26', 'todo', 'in_progress'],
            ['2026-10-28', 'in_progress', 'done'],
          ]),
        ],
      },
    ],
  },
  WKTLINE: {
    iterations: [
      { ...ACTIVE, goalMd: '完成工单导入去重与权限边界的主流程，沉淀可复用的客户支持能力。' },
      { ...PLANNED, goalMd: '交付周报自动汇总与导出，降低团队重复整理成本。' },
    ],
    requirements: [
      {
        slug: 'intake',
        title: '客户工单批量导入与去重',
        status: 'in_progress',
        priority: 'P1',
        iteration: 'active',
        created: '2026-10-20',
        history: [
          ['2026-10-20', 'draft', 'confirmed'],
          ['2026-10-22', 'confirmed', 'in_progress'],
        ],
        descriptionMd:
          '## 背景\n\n运营团队需要把多渠道收集的客户工单批量导入系统，并避免重复建单。\n\n## 范围\n\n- CSV 模板与字段校验\n- 去重规则与冲突报告\n- 失败行重试与审计\n- 大批量导入的分批处理',
        tasks: [
          task('定义工单导入模板与字段校验', 'done', 'P1', 5, '2026-10-24', '2026-10-20', [
            ['2026-10-22', 'todo', 'in_progress'],
            ['2026-10-24', 'in_progress', 'done'],
          ]),
          task('实现 CSV 解析与编码识别', 'done', 'P1', 6, '2026-10-23', '2026-10-20', [
            ['2026-10-21', 'todo', 'in_progress'],
            ['2026-10-23', 'in_progress', 'done'],
          ]),
          task('工单去重规则与冲突报告', 'in_progress', 'P0', 8, '2026-10-29', '2026-10-21', [
            ['2026-10-24', 'todo', 'in_progress'],
          ]),
          task('导入失败行下载与重试', 'todo', 'P2', 4, '2026-10-30', '2026-10-23'),
          task('大批量导入的分批处理', 'in_progress', 'P1', 8, '2026-10-30', '2026-10-22', [
            ['2026-10-25', 'todo', 'in_progress'],
          ]),
          task('导入结果通知与审计', 'todo', 'P2', 3, '2026-10-30', '2026-10-24'),
          task(
            '工单来源渠道映射',
            'blocked',
            'P2',
            5,
            '2026-10-28',
            '2026-10-22',
            [['2026-10-26', 'todo', 'blocked']],
            '等待运营提供最终渠道字典与历史别名对照',
          ),
          task('导入性能基准测试', 'done', 'P1', 4, '2026-10-27', '2026-10-20', [
            ['2026-10-23', 'todo', 'in_progress'],
            ['2026-10-27', 'in_progress', 'done'],
          ]),
        ],
      },
      {
        slug: 'weekly',
        title: '周报自动汇总与 Markdown 导出',
        status: 'confirmed',
        priority: 'P2',
        iteration: 'planned',
        created: '2026-10-26',
        history: [['2026-10-27', 'draft', 'confirmed']],
        descriptionMd:
          '## 目标\n\n按项目与日期区间生成共享周报，包含完成、进行中、阻塞、风险与工时汇总，并支持 Markdown 复制。',
        tasks: [
          task('定义周报统计区间与指标口径', 'todo', 'P1', 5, '2026-11-05', '2026-10-27'),
          task('汇总任务完成与阻塞情况', 'todo', 'P0', 6, '2026-11-06', '2026-10-27'),
          task('生成 Markdown 模板与复制功能', 'todo', 'P1', 4, '2026-11-09', '2026-10-27'),
          task('保存历史周报与请求回查', 'todo', 'P1', 5, '2026-11-10', '2026-10-28'),
          task('接入 AI 文字组织与降级处理', 'todo', 'P2', 4, '2026-11-12', '2026-10-28'),
          task('补充周报生成验收测试', 'todo', 'P2', 3, '2026-11-13', '2026-10-28'),
        ],
      },
      {
        slug: 'access',
        title: '账号权限与组织切换',
        status: 'done',
        priority: 'P1',
        iteration: 'active',
        created: '2026-10-19',
        history: [
          ['2026-10-20', 'draft', 'confirmed'],
          ['2026-10-21', 'confirmed', 'in_progress'],
          ['2026-10-28', 'in_progress', 'done'],
        ],
        descriptionMd:
          '## 目标\n\n落实租户角色、项目成员资格与组织作用域校验，确保跨组织数据隔离与失权即时生效。',
        tasks: [
          task('梳理租户角色与项目权限矩阵', 'done', 'P1', 4, '2026-10-21', '2026-10-19', [
            ['2026-10-20', 'todo', 'in_progress'],
            ['2026-10-21', 'in_progress', 'done'],
          ]),
          task('实现组织切换与作用域校验', 'done', 'P0', 6, '2026-10-23', '2026-10-19', [
            ['2026-10-20', 'todo', 'in_progress'],
            ['2026-10-23', 'in_progress', 'done'],
          ]),
          task('登出与改密后撤销旧会话', 'done', 'P1', 5, '2026-10-24', '2026-10-19', [
            ['2026-10-21', 'todo', 'in_progress'],
            ['2026-10-24', 'in_progress', 'done'],
          ]),
          task('成员停用与恢复的权限边界', 'done', 'P1', 3, '2026-10-26', '2026-10-19', [
            ['2026-10-25', 'todo', 'done'],
          ]),
          task('跨组织数据隔离校验', 'done', 'P0', 4, '2026-10-27', '2026-10-19', [
            ['2026-10-22', 'todo', 'in_progress'],
            ['2026-10-27', 'in_progress', 'done'],
          ]),
          task('补充权限组合场景测试', 'done', 'P2', 4, '2026-10-28', '2026-10-19', [
            ['2026-10-26', 'todo', 'in_progress'],
            ['2026-10-28', 'in_progress', 'done'],
          ]),
        ],
      },
    ],
  },
};

function validateProjectData(key, data) {
  if (data.requirements.length !== 3)
    throw new Error(`${key}: expected 3 requirements, got ${data.requirements.length}`);
  if (data.iterations.length !== 2)
    throw new Error(`${key}: expected 2 iterations, got ${data.iterations.length}`);
  const taskCount = data.requirements.reduce((sum, item) => sum + item.tasks.length, 0);
  if (taskCount !== 20) throw new Error(`${key}: expected 20 tasks, got ${taskCount}`);
  if (data.iterations.filter((item) => item.status === 'active').length > 1)
    throw new Error(`${key}: more than one active iteration`);
}

async function seedProject(tx, project, data) {
  const iterations = new Map();
  for (const item of data.iterations) {
    const id = seededId(`${project.key}:iteration:${item.slug}`);
    const created = moment(item.created);
    await tx.iterations.create({
      data: {
        id,
        code: await nextBusinessCode(tx, TENANT_ID, project.id, 'I'),
        tenantId: TENANT_ID,
        projectId: project.id,
        name: item.name,
        goalMd: item.goalMd,
        status: item.status,
        plannedStartDate: dateOnly(item.start),
        plannedEndDate: dateOnly(item.end),
        actualStartedAt: item.actualStartedAt ? new Date(item.actualStartedAt) : null,
        createdBy: OWNER_ID,
        version: item.status === 'active' ? 1 : 0,
        createdAt: created,
        updatedAt: created,
      },
    });
    iterations.set(item.slug, { id });
  }

  let taskTotal = 0;
  for (const item of data.requirements) {
    const requirementId = seededId(`${project.key}:requirement:${item.slug}`);
    const iteration = item.iteration ? iterations.get(item.iteration) : null;
    if (item.iteration && !iteration)
      throw new Error(`${project.key}: unknown iteration ${item.iteration}`);
    if (item.status === 'in_progress' && !iteration)
      throw new Error(`${project.key}/${item.slug}: in_progress requires an iteration`);
    const created = moment(item.created);
    await tx.requirements.create({
      data: {
        id: requirementId,
        code: await nextBusinessCode(tx, TENANT_ID, project.id, 'R'),
        tenantId: TENANT_ID,
        projectId: project.id,
        iterationId: iteration?.id ?? null,
        title: item.title,
        descriptionMd: item.descriptionMd,
        priority: item.priority,
        status: item.status,
        assigneeId: OWNER_ID,
        createdBy: OWNER_ID,
        version: item.history.length,
        createdAt: created,
        updatedAt: moment(item.history.at(-1)?.[0] ?? item.created, 4),
      },
    });
    await tx.requirementStatusHistory.create({
      data: {
        id: seededId(`${project.key}:requirement:${item.slug}:history:0`),
        tenantId: TENANT_ID,
        requirementId,
        fromStatus: null,
        toStatus: 'draft',
        actorId: OWNER_ID,
        createdAt: created,
      },
    });
    for (const [index, [date, fromStatus, toStatus]] of item.history.entries()) {
      await tx.requirementStatusHistory.create({
        data: {
          id: seededId(`${project.key}:requirement:${item.slug}:history:${index + 1}`),
          tenantId: TENANT_ID,
          requirementId,
          fromStatus,
          toStatus,
          actorId: OWNER_ID,
          createdAt: moment(date, 4),
        },
      });
    }
    if (iteration) {
      await tx.iterationScopeEvents.create({
        data: {
          id: seededId(`${project.key}:requirement:${item.slug}:scope`),
          tenantId: TENANT_ID,
          iterationId: iteration.id,
          objectType: 'requirement',
          requirementId,
          eventType: 'added',
          effectiveDate: dateOnly(item.created),
          actorId: OWNER_ID,
          metadata: {},
        },
      });
    }

    for (const [index, taskItem] of item.tasks.entries()) {
      const taskId = seededId(`${project.key}:task:${item.slug}:${index}`);
      const taskCreated = moment(taskItem.created, 3);
      await tx.tasks.create({
        data: {
          id: taskId,
          code: await nextBusinessCode(tx, TENANT_ID, project.id, 'T'),
          tenantId: TENANT_ID,
          projectId: project.id,
          requirementId,
          iterationId: iteration?.id ?? null,
          title: taskItem.title,
          priority: taskItem.priority,
          status: taskItem.status,
          assigneeId: OWNER_ID,
          estimateHours: taskItem.estimate.toFixed(2),
          dueDate: dateOnly(taskItem.due),
          blockedReason: taskItem.status === 'blocked' ? taskItem.blockedReason : null,
          createdBy: OWNER_ID,
          version: taskItem.transitions.length,
          createdAt: taskCreated,
          updatedAt: moment(taskItem.transitions.at(-1)?.[0] ?? taskItem.created, 4),
        },
      });
      await tx.taskStatusHistory.create({
        data: {
          id: seededId(`${project.key}:task:${item.slug}:${index}:history:0`),
          tenantId: TENANT_ID,
          projectId: project.id,
          taskId,
          taskVersion: 0,
          fromStatus: null,
          toStatus: 'todo',
          actorId: OWNER_ID,
          metadata: { effectiveDate: taskItem.created },
          createdAt: taskCreated,
        },
      });
      for (const [
        transitionIndex,
        [date, fromStatus, toStatus],
      ] of taskItem.transitions.entries()) {
        await tx.taskStatusHistory.create({
          data: {
            id: seededId(
              `${project.key}:task:${item.slug}:${index}:history:${transitionIndex + 1}`,
            ),
            tenantId: TENANT_ID,
            projectId: project.id,
            taskId,
            taskVersion: transitionIndex + 1,
            fromStatus,
            toStatus,
            actorId: OWNER_ID,
            metadata: {
              effectiveDate: date,
              blockedReason: toStatus === 'blocked' ? taskItem.blockedReason : null,
              fromIterationId: iteration?.id ?? null,
              toIterationId: iteration?.id ?? null,
            },
            createdAt: moment(date, 4),
          },
        });
      }
      if (iteration) {
        await tx.iterationScopeEvents.create({
          data: {
            id: seededId(`${project.key}:task:${item.slug}:${index}:scope`),
            tenantId: TENANT_ID,
            iterationId: iteration.id,
            objectType: 'task',
            taskId,
            eventType: 'added',
            effectiveDate: dateOnly(taskItem.created),
            actorId: OWNER_ID,
            metadata: {},
          },
        });
      }
      taskTotal += 1;
    }
  }
  return {
    requirements: data.requirements.length,
    iterations: data.iterations.length,
    tasks: taskTotal,
  };
}

export async function seedProjectWork(db, projectKeys = PROJECT_KEYS) {
  const results = [];
  for (const key of projectKeys) {
    const data = PROJECT_DATA[key];
    if (!data) throw new Error(`UNKNOWN_PROJECT_DATA:${key}`);
    validateProjectData(key, data);
    const project = await db.projects.findFirst({
      where: { tenantId: TENANT_ID, key },
      select: { id: true, key: true },
    });
    if (!project) throw new Error(`PROJECT_NOT_FOUND:${key}`);
    const member = await db.projectMembers.findFirst({
      where: { tenantId: TENANT_ID, projectId: project.id, userId: OWNER_ID, status: 'active' },
      select: { id: true },
    });
    if (!member) throw new Error(`PROJECT_MEMBER_NOT_FOUND:${key}`);
    if (await db.iterations.findUnique({ where: { id: seededId(`${key}:iteration:active`) } })) {
      results.push({ project: key, projectId: project.id, skipped: true });
      continue;
    }
    const counts = await db.$transaction((tx) => seedProject(tx, project, data), {
      maxWait: 10000,
      timeout: 60000,
    });
    results.push({ project: key, projectId: project.id, skipped: false, ...counts });
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = new PrismaClient();
  try {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL_REQUIRED');
    const results = await seedProjectWork(db);
    console.log(JSON.stringify({ ok: true, results }));
  } catch (error) {
    console.error(
      JSON.stringify({
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      }),
    );
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
