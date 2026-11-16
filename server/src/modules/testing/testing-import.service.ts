import { Injectable } from '@nestjs/common';
import type { Multipart } from '@fastify/multipart';
import type { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { BusinessError } from '../../common/errors/business-error.js';
import { commonErrorCodes } from '../../common/errors/error-codes.js';
import { dbTransaction } from '../../common/utils/db-transaction.js';
import { idempotent } from '../../common/utils/idempotency.js';
import { newId } from '../../common/utils/id.js';
import { writeAudit } from '../../common/utils/audit.js';
import { PrismaService } from '../../infrastructure/database/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import type { Actor } from '../identity/actor.js';
import { qualifiedAssignees } from '../work-items/work-item-policy.js';
import { xlsxChunks } from '../exports/xlsx.js';
import { xmindFile } from '../exports/xmind.js';
import { testCaseCodeSchema } from './testing-cases.service.js';
import * as dto from './dto/testing.dto.js';
import * as importDto from './dto/testing-import.dto.js';
import { importExcelHeaders, parseExcelCases, parseXmindCases } from './testing-import-parser.js';

const maximumBytes = 5 * 1024 * 1024;
const activeCasesPerRequirement = 200;
const userRows = z.array(z.object({ userId: z.string(), displayName: z.string() }));
const requirementRow = z.object({ id: z.string(), status: z.string(), title: z.string() });
type ImportFormat = z.infer<typeof importDto.testCaseImportFormat>;

function method(value: string) {
  return { 人工: 'manual', 接口: 'api', 浏览器: 'browser', 脚本: 'script' }[value] ?? value;
}

@Injectable()
export class TestingImportService {
  constructor(
    private readonly db: PrismaService,
    private readonly access: AccessService,
  ) {}

  private async readFile(parts: AsyncIterableIterator<Multipart>) {
    let result: { bytes: Buffer; filename: string; mimetype: string } | undefined;
    for await (const part of parts) {
      if (part.type !== 'file' || part.fieldname !== 'file' || result) {
        if (part.type === 'file') part.file.destroy();
        throw new BusinessError(400, 'INVALID_MULTIPART');
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of part.file) {
        if (!Buffer.isBuffer(chunk) || (size += chunk.length) > maximumBytes) {
          part.file.destroy();
          throw new BusinessError(413, 'FILE_TOO_LARGE');
        }
        chunks.push(chunk);
      }
      if (part.file.truncated) throw new BusinessError(413, 'FILE_TOO_LARGE');
      result = { bytes: Buffer.concat(chunks), filename: part.filename, mimetype: part.mimetype };
    }
    if (!result) throw new BusinessError(400, 'INVALID_MULTIPART');
    return result;
  }

  private async assertRequirement(
    tx: Prisma.TransactionClient,
    tenantId: string,
    projectId: string,
    requirementId: string,
    lock = false,
  ) {
    if (lock)
      await tx.$queryRaw`SELECT id FROM requirements WHERE id=${requirementId} AND tenant_id=${tenantId} AND project_id=${projectId} FOR UPDATE`;
    const raw = await tx.requirements.findFirst({
      where: { id: requirementId, tenantId, projectId },
      select: { id: true, status: true, title: true },
    });
    if (!raw) throw new BusinessError(404, commonErrorCodes.NOT_FOUND);
    const requirement = requirementRow.parse(raw);
    if (requirement.status === 'cancelled')
      throw new BusinessError(409, commonErrorCodes.STATE_CONFLICT, 'Requirement is cancelled.');
    return requirement;
  }

  private async parsed(format: ImportFormat, bytes: Buffer) {
    return format === 'xlsx' ? parseExcelCases(bytes) : parseXmindCases(bytes);
  }

  async import(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    format: ImportFormat,
    parts: AsyncIterableIterator<Multipart>,
    key: string,
  ) {
    await this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx, write: true });
      await this.assertRequirement(tx, tenantId, projectId, requirementId);
    });
    const file = await this.readFile(parts);
    const ext = file.filename.slice(file.filename.lastIndexOf('.') + 1).toLowerCase();
    if (ext !== format)
      throw new BusinessError(400, 'INVALID_FILE_TYPE', '文件扩展名与导入格式不一致。');
    const rows = await this.parsed(format, file.bytes);
    const fileHash = createHash('sha256').update(file.bytes).digest('hex');
    return dbTransaction(
      this.db,
      (tx) =>
        idempotent(
          tx,
          {
            tenantId,
            userId: actor.userId,
            scope: 'testing.cases.import',
            key,
            method: 'POST',
            path: `/tenants/${tenantId}/projects/${projectId}/requirements/${requirementId}/test-case-imports`,
            body: { format, fileHash, requirementId },
            validateReplay: async () => {
              await this.access.project(actor, tenantId, projectId, { tx, write: true });
              await this.assertRequirement(tx, tenantId, projectId, requirementId);
            },
          },
          importDto.testCaseImportResponse,
          async () => {
            await this.access.project(actor, tenantId, projectId, { tx, write: true });
            await this.assertRequirement(tx, tenantId, projectId, requirementId, true);
            const [modules, memberRows, existingCases, activeCount] = await Promise.all([
              tx.requirementBusinessModules.findMany({
                where: { tenantId, projectId, requirementId },
                select: { id: true, name: true },
              }),
              tx.$queryRaw`SELECT pm.user_id AS userId,u.display_name AS displayName FROM project_members pm INNER JOIN tenant_members tm ON tm.tenant_id=pm.tenant_id AND tm.user_id=pm.user_id INNER JOIN users u ON u.id=pm.user_id WHERE pm.tenant_id=${tenantId} AND pm.project_id=${projectId} AND pm.status='active' AND tm.status='active' AND u.status='active'`,
              tx.testCases.findMany({
                where: { tenantId, projectId, requirementId },
                select: { businessModuleId: true, title: true },
              }),
              tx.testCases.count({
                where: { tenantId, projectId, requirementId, state: 'active' },
              }),
            ]);
            const members = userRows.parse(memberRows);
            const moduleByName = new Map(modules.map((item) => [item.name, item.id]));
            const usersByName = new Map<string, string[]>();
            for (const member of members)
              usersByName.set(member.displayName, [
                ...(usersByName.get(member.displayName) ?? []),
                member.userId,
              ]);
            const errors: z.infer<typeof importDto.testCaseImportError>[] = [];
            let importedCount = 0;
            let duplicateCount = 0;
            const inserts: {
              businessModuleId: string | null;
              assigneeId: string;
              title: string;
              priority: z.infer<typeof dto.testCaseCreate>['priority'];
              method: z.infer<typeof dto.testCaseCreate>['method'];
              preconditionMd: string | null | undefined;
              stepsJson: ReturnType<typeof dto.normalizeTestCaseSteps>;
              applicabilityMd: string | null | undefined;
            }[] = [];
            const existing = new Set(
              existingCases.map(
                (item) => `${item.businessModuleId ?? ''}\u0000${item.title.trim()}`,
              ),
            );
            for (const row of rows) {
              const invalid = (message: string) =>
                errors.push({ row: row.row, title: row.title, reason: message.slice(0, 500) });
              if (
                row.title === '示例：请修改为实际用例' ||
                row.title === '请将此示例改为用例名称'
              ) {
                invalid('请先将模板中的示例用例修改为实际用例。');
                continue;
              }
              const businessModuleId = row.moduleName.trim()
                ? moduleByName.get(row.moduleName)
                : null;
              if (businessModuleId === undefined) {
                invalid('业务模块必须与当前需求的业务模块名称完全一致。');
                continue;
              }
              const duplicateKey = `${businessModuleId ?? ''}\u0000${row.title?.trim() ?? ''}`;
              if (row.title?.trim() && existing.has(duplicateKey)) {
                duplicateCount++;
                continue;
              }
              if (row.error) {
                invalid(row.error);
                continue;
              }
              const matched = row.assigneeName
                ? (usersByName.get(row.assigneeName) ?? [])
                : members.some((member) => member.userId === actor.userId)
                  ? [actor.userId]
                  : [];
              const assigneeId = matched[0];
              if (matched.length !== 1 || !assigneeId) {
                invalid(
                  row.assigneeName ? '责任人不存在或名称不唯一。' : '当前创建人不是有效项目成员。',
                );
                continue;
              }
              const input = dto.testCaseCreate
                .extend({ businessModuleId: z.uuid().nullable() })
                .safeParse({
                  businessModuleId,
                  assigneeId,
                  title: row.title ?? '',
                  priority: row.priority || 'P2',
                  method: method(row.method || 'manual'),
                  preconditionMd: row.preconditionMd,
                  steps: row.steps,
                  applicabilityMd: row.applicabilityMd,
                });
              if (!input.success) {
                invalid(input.error.issues[0]?.message ?? '用例字段不合法。');
                continue;
              }
              if (activeCount + inserts.length >= activeCasesPerRequirement) {
                invalid('该需求最多保留 200 条有效测试用例。');
                continue;
              }
              let normalizedSteps: ReturnType<typeof dto.normalizeTestCaseSteps>;
              try {
                normalizedSteps = dto.normalizeTestCaseSteps(input.data.steps);
              } catch (error) {
                const response = error instanceof BusinessError ? error.getResponse() : undefined;
                const code =
                  response &&
                  typeof response === 'object' &&
                  'code' in response &&
                  typeof response.code === 'string'
                    ? response.code
                    : undefined;
                if (code !== 'TEST_CASE_TOO_LARGE') throw error;
                invalid('测试步骤内容超过 16 KiB 限制。');
                continue;
              }
              inserts.push({
                businessModuleId: input.data.businessModuleId,
                assigneeId,
                title: input.data.title,
                priority: input.data.priority,
                method: input.data.method,
                preconditionMd: input.data.preconditionMd,
                stepsJson: normalizedSteps,
                applicabilityMd: input.data.applicabilityMd,
              });
              importedCount++;
              existing.add(duplicateKey);
            }
            await qualifiedAssignees(
              tx,
              tenantId,
              projectId,
              inserts.map((item) => item.assigneeId),
            );
            if (inserts.length) {
              await tx.$executeRaw`INSERT INTO business_code_counters (tenant_id,project_id,kind,\`last_value\`) VALUES (${tenantId},${projectId},'C',${inserts.length}) ON DUPLICATE KEY UPDATE \`last_value\`=\`last_value\`+${inserts.length}`;
              const [counter, project] = await Promise.all([
                tx.businessCodeCounters.findUniqueOrThrow({
                  where: { tenantId_projectId_kind: { tenantId, projectId, kind: 'C' } },
                  select: { lastValue: true },
                }),
                tx.projects.findFirstOrThrow({
                  where: { tenantId, id: projectId },
                  select: { key: true },
                }),
              ]);
              const firstCode = counter.lastValue - inserts.length + 1;
              await tx.testCases.createMany({
                data: inserts.map((item, index) => ({
                  id: newId(),
                  tenantId,
                  projectId,
                  requirementId,
                  code: testCaseCodeSchema.parse(`${project.key}-C-${firstCode + index}`),
                  title: item.title,
                  businessModuleId: item.businessModuleId,
                  assigneeId: item.assigneeId,
                  priority: item.priority,
                  method: item.method,
                  preconditionMd: item.preconditionMd ?? null,
                  stepsJson: item.stepsJson,
                  sourceRefsJson: [],
                  applicabilityMd: item.applicabilityMd ?? null,
                  state: 'active',
                  executionStatus: 'pending',
                  createdBy: actor.userId,
                  updatedBy: actor.userId,
                })),
              });
            }
            await writeAudit(tx, {
              tenantId,
              actorUserId: actor.userId,
              action: 'test_case.import',
              objectType: 'requirement',
              objectId: requirementId,
              metadata: {
                format,
                importedCount,
                duplicateCount,
                invalidCount: errors.length,
              },
            });
            return {
              importedCount,
              duplicateCount,
              invalidCount: errors.length,
              skippedCount: duplicateCount + errors.length,
              errors,
            };
          },
        ),
      { maxWait: 200, timeout: 15000 },
    );
  }

  async template(
    actor: Actor,
    tenantId: string,
    projectId: string,
    requirementId: string,
    format: ImportFormat,
  ) {
    const { requirement, modules } = await this.db.$transaction(async (tx) => {
      await this.access.project(actor, tenantId, projectId, { tx });
      const requirement = await this.assertRequirement(tx, tenantId, projectId, requirementId);
      const modules = await tx.requirementBusinessModules.findMany({
        where: { tenantId, projectId, requirementId },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      });
      return { requirement, modules };
    });
    if (format === 'xlsx') {
      async function* rows() {
        if (modules[0])
          yield await Promise.resolve([
            '',
            '示例：请修改为实际用例',
            '',
            '',
            modules[0].name,
            '',
            'P2',
            '人工',
            '',
            '',
            '',
            '操作',
            '预期结果',
            '',
            '',
            '',
          ]);
        else
          yield await Promise.resolve([
            '',
            '请先在需求详情维护业务模块后再填写',
            '',
            '',
            '',
            '',
            'P2',
            '人工',
            '',
            '',
            '',
            '操作',
            '预期结果',
            '',
            '',
            '',
          ]);
      }
      const chunks: Buffer[] = [];
      for await (const chunk of xlsxChunks(
        [...importExcelHeaders],
        rows(),
        () => false,
        maximumBytes,
      ))
        chunks.push(chunk);
      return Buffer.concat(chunks);
    }
    return xmindFile(
      `需求：${requirement.title}（测试用例导入模板${modules.length ? '' : '，请先维护业务模块'}）`,
      modules[0]
        ? [
            {
              code: 'DEMO-C-1',
              title: '请将此示例改为用例名称',
              moduleId: modules[0].id,
              moduleName: modules[0].name,
              priority: 'P2',
              executionStatus: 'pending',
              assignee: '',
              precondition: null,
              steps: [{ action: '填写操作步骤', expected: '填写预期结果' }],
            },
          ]
        : [],
    );
  }
}
