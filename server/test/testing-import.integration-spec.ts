import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import { AuthService } from '../src/modules/identity/auth.service.js';
import { newId } from '../src/common/utils/id.js';
import { xlsxChunks } from '../src/modules/exports/xlsx.js';
import { xmindFile } from '../src/modules/exports/xmind.js';
import {
  importExcelHeaders,
  parseExcelCases,
  parseXmindCases,
} from '../src/modules/testing/testing-import-parser.js';
import { testCaseImportResponse } from '../src/modules/testing/dto/testing-import.dto.js';
import type { Actor } from '../src/modules/identity/actor.js';

let f: ScopedFixture;

beforeAll(async () => {
  f = await scopedFixture();
});

afterAll(async () => {
  await f?.cleanup();
});

async function requirement() {
  const id = newId();
  await f.db.requirements.create({
    data: {
      id,
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: `IMP-R-${id.slice(-12)}`,
      title: '导入测试需求',
      priority: 'P2',
      createdBy: f.member.userId,
    },
  });
  return id;
}

it.each(['xlsx', 'xmind'] as const)(
  'roundtrips unclassified %s cases and detects duplicate empty-module titles',
  async (format) => {
    const requirementId = await requirement();
    const bytes =
      format === 'xlsx'
        ? await excel([
            [
              '',
              'unclassified case',
              '',
              '',
              '',
              '',
              'P2',
              '人工',
              '',
              '',
              '',
              '1. action',
              '1. result',
              '',
              '',
              '',
            ],
          ])
        : await xmindFile('requirement', [
            {
              code: 'SCOPED-C-1',
              title: 'unclassified case',
              moduleId: null,
              moduleName: '未分类',
              priority: 'P2',
              executionStatus: 'pending',
              assignee: '',
              precondition: null,
              steps: [{ action: 'action', expected: 'result' }],
            },
          ]);
    const first = await upload(f.member, requirementId, format, bytes);
    expect(first.statusCode, first.body).toBe(200);
    expect(testCaseImportResponse.parse(first.json<unknown>())).toMatchObject({
      importedCount: 1,
      invalidCount: 0,
    });
    expect(
      await f.db.testCases.findFirst({
        where: { requirementId },
        select: { businessModuleId: true },
      }),
    ).toEqual({ businessModuleId: null });
    const exported = await f.request(
      f.member,
      'GET',
      `/exports/test-cases.${format}?requirementId=${requirementId}`,
    );
    expect(exported.statusCode, exported.body).toBe(200);
    const again = await upload(f.member, requirementId, format, exported.rawPayload);
    expect(again.statusCode, again.body).toBe(200);
    expect(testCaseImportResponse.parse(again.json<unknown>())).toMatchObject({
      importedCount: 0,
      duplicateCount: 1,
      invalidCount: 0,
    });
  },
);
async function module(requirementId: string, name = '账号登录') {
  const id = newId();
  await f.db.requirementBusinessModules.create({
    data: { id, tenantId: f.tenantId, projectId: f.projectId, requirementId, name },
  });
  return { id, name };
}

async function excel(rows: string[][]) {
  async function* source() {
    for (const row of rows) yield await Promise.resolve(row);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of xlsxChunks([...importExcelHeaders], source())) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function multipart(file: Buffer, filename: string) {
  const boundary = `test-case-import-${newId()}`;
  return {
    boundary,
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
      ),
      file,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  };
}

async function upload(
  actor: Actor,
  requirementId: string,
  format: 'xlsx' | 'xmind',
  file: Buffer,
  key = newId(),
) {
  const token = await f.app.get(AuthService).issueAccess(actor, actor.tenantId);
  const body = multipart(file, `cases.${format}`);
  return f.app.inject({
    method: 'POST',
    url: `/api/tenants/${f.tenantId}/projects/${f.projectId}/requirements/${requirementId}/test-case-imports?format=${format}`,
    headers: {
      authorization: `Bearer ${token.accessToken}`,
      'idempotency-key': key,
      'content-type': `multipart/form-data; boundary=${body.boundary}`,
    },
    payload: body.payload,
  });
}

describe('test case import', () => {
  it('persists valid Excel rows, skips duplicates before malformed steps, and replays idempotently', async () => {
    const requirementId = await requirement();
    const businessModule = await module(requirementId);
    const file = await excel([
      [
        '',
        '错误密码登录',
        '',
        '',
        businessModule.name,
        '',
        'P1',
        '人工',
        '',
        '',
        '已有账号',
        '输入错误密码',
        '显示密码错误提示',
        '',
        '',
        '',
      ],
      [
        '',
        '错误密码登录',
        '',
        '',
        businessModule.name,
        '',
        'P1',
        '人工',
        '',
        '',
        '',
        '1. 输入错误密码\n2. 再次输入',
        '1. 显示密码错误提示',
        '',
        '',
        '',
      ],
      [
        '',
        '未知模块用例',
        '',
        '',
        '不存在的模块',
        '',
        'P2',
        '人工',
        '',
        '',
        '',
        '输入账号',
        '显示登录页面',
        '',
        '',
        '',
      ],
    ]);
    const key = newId();
    const first = await upload(f.member, requirementId, 'xlsx', file, key);
    expect(first.statusCode, first.body).toBe(200);
    const result = testCaseImportResponse.parse(first.json<unknown>());
    expect(result).toEqual({
      importedCount: 1,
      duplicateCount: 1,
      invalidCount: 1,
      skippedCount: 2,
      errors: [expect.objectContaining({ row: 4, title: '未知模块用例' })],
    });
    const cases = await f.db.testCases.findMany({ where: { requirementId } });
    expect(cases).toEqual([
      expect.objectContaining({
        businessModuleId: businessModule.id,
        assigneeId: f.member.userId,
        title: '错误密码登录',
        state: 'active',
        executionStatus: 'pending',
        priority: 'P1',
      }),
    ]);
    expect(cases[0]?.code).toMatch(/-C-\d+$/);
    const replay = await upload(f.member, requirementId, 'xlsx', file, key);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json()).toEqual(first.json());
    expect(await f.db.testCases.count({ where: { requirementId } })).toBe(1);
  });

  it('persists valid XMind input and downloads templates that can be parsed back', async () => {
    const requirementId = await requirement();
    const businessModule = await module(requirementId);
    const xmind = await xmindFile('需求：导入测试', [
      {
        code: 'IMP-C-1',
        title: '正常登录',
        moduleId: businessModule.id,
        moduleName: businessModule.name,
        priority: 'P2',
        executionStatus: 'pending',
        assignee: '',
        precondition: '账号已注册',
        steps: [{ action: '输入正确账号密码', expected: '成功进入系统首页' }],
      },
    ]);
    const imported = await upload(f.member, requirementId, 'xmind', xmind);
    expect(imported.statusCode, imported.body).toBe(200);
    expect(testCaseImportResponse.parse(imported.json<unknown>())).toMatchObject({
      importedCount: 1,
      skippedCount: 0,
    });
    expect(
      await f.db.testCases.findFirst({
        where: { requirementId, title: '正常登录', businessModuleId: businessModule.id },
      }),
    ).toBeTruthy();

    const xlsxTemplate = await f.request(
      f.member,
      'GET',
      `/requirements/${requirementId}/test-case-import-template?format=xlsx`,
    );
    expect(xlsxTemplate.statusCode, xlsxTemplate.body).toBe(200);
    expect(xlsxTemplate.headers['content-type']).toContain('spreadsheetml.sheet');
    expect(xlsxTemplate.headers['content-disposition']).toContain('.xlsx');
    await expect(parseExcelCases(xlsxTemplate.rawPayload)).resolves.toEqual([
      expect.objectContaining({ moduleName: businessModule.name }),
    ]);

    const xmindTemplate = await f.request(
      f.member,
      'GET',
      `/requirements/${requirementId}/test-case-import-template?format=xmind`,
    );
    expect(xmindTemplate.statusCode, xmindTemplate.body).toBe(200);
    expect(xmindTemplate.headers['content-type']).toContain('xmind');
    expect(xmindTemplate.headers['content-disposition']).toContain('.xmind');
    await expect(parseXmindCases(xmindTemplate.rawPayload)).resolves.toEqual([
      expect.objectContaining({ moduleName: businessModule.name }),
    ]);
  });

  it('accepts the 200 active-case capacity in one import', async () => {
    const requirementId = await requirement();
    const businessModule = await module(requirementId);
    const file = await excel(
      Array.from({ length: 200 }, (_, index) => [
        '',
        `容量用例 ${index + 1}`,
        '',
        '',
        businessModule.name,
        '',
        'P2',
        '人工',
        '',
        '',
        '',
        `执行第 ${index + 1} 步`,
        `显示第 ${index + 1} 步结果`,
        '',
        '',
        '',
      ]),
    );
    const response = await upload(f.member, requirementId, 'xlsx', file);
    expect(response.statusCode, response.body).toBe(200);
    expect(testCaseImportResponse.parse(response.json<unknown>())).toMatchObject({
      importedCount: 200,
      skippedCount: 0,
    });
    expect(await f.db.testCases.count({ where: { requirementId, state: 'active' } })).toBe(200);
  });

  it('rejects project outsiders, cancelled requirements, and archived projects', async () => {
    const requirementId = await requirement();
    const businessModule = await module(requirementId);
    const file = await excel([
      [
        '',
        '登录页面展示',
        '',
        '',
        businessModule.name,
        '',
        'P2',
        '人工',
        '',
        '',
        '',
        '打开登录页',
        '显示登录页面内容',
        '',
        '',
        '',
      ],
    ]);
    expect((await upload(f.outsider, requirementId, 'xlsx', file)).statusCode).toBe(404);
    await f.db.requirements.update({ where: { id: requirementId }, data: { status: 'cancelled' } });
    expect((await upload(f.member, requirementId, 'xlsx', file)).statusCode).toBe(409);
    await f.db.requirements.update({ where: { id: requirementId }, data: { status: 'draft' } });
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    try {
      expect((await upload(f.member, requirementId, 'xlsx', file)).statusCode).toBe(409);
    } finally {
      await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
    }
  });
});
