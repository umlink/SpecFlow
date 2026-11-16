import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import ExcelJS from 'exceljs';
import { Readable } from 'node:stream';
import { scopedFixture, type ScopedFixture } from './support/scoped-fixture.js';
import { newId } from '../src/common/utils/id.js';
import {
  businessModuleList,
  businessModuleBatchResult,
  businessModuleUpdateResult,
} from '../src/modules/requirements/dto/business-modules.dto.js';
import { testCaseList, testCaseResponse } from '../src/modules/testing/dto/testing.dto.js';
import { xmindContent, xmindEntries } from './support/xmind.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';
import { sessionResponse } from '../src/modules/developer-access/developer-rest.dto.js';
let f: ScopedFixture;
beforeAll(async () => {
  f = await scopedFixture();
});
afterAll(async () => {
  vi.restoreAllMocks();
  if (f) {
    await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
    await f.cleanup();
  }
});
async function requirement() {
  const id = newId();
  await f.db.requirements.create({
    data: {
      id,
      tenantId: f.tenantId,
      projectId: f.projectId,
      code: 'R-' + id.slice(-12),
      title: '登录管理',
      descriptionMd: '支持登录、退出和权限校验。',
      priority: 'P2',
      createdBy: f.member.userId,
    },
  });
  return id;
}
async function modules(id: string, names = ['账号登录', '访问权限']) {
  const result = await f.request(f.member, 'POST', `/requirements/${id}/business-modules/batch`, {
    version: 0,
    names,
  });
  expect(result.statusCode, result.body).toBe(200);
  return businessModuleBatchResult.parse(result.json<unknown>());
}
async function createCase(requirementId: string, businessModuleId: string, extra = {}) {
  const result = await f.request(f.member, 'POST', `/requirements/${requirementId}/test-cases`, {
    businessModuleId,
    title: '正常登录',
    method: 'manual',
    steps: [{ action: '输入正确账号密码并登录', expected: '进入系统首页' }],
    ...extra,
  });
  expect(result.statusCode, result.body).toBe(200);
  return testCaseResponse.parse(result.json<unknown>());
}
describe('requirement business modules and classified test cases', () => {
  it('deduplicates trimmed names and retries, and rejects conflicting edits and concurrent collection versions', async () => {
    const id = await requirement(),
      path = `/requirements/${id}/business-modules/batch`,
      key = newId();
    const body = { version: 0, names: [' 登录 ', '登录', '权限'] };
    const first = await f.request(f.member, 'POST', path, body, key);
    expect(first.statusCode, first.body).toBe(200);
    const list = businessModuleBatchResult.parse(first.json<unknown>());
    expect(list.items.map((m) => m.name)).toEqual(['登录', '权限']);
    expect((await f.request(f.member, 'POST', path, body, key)).json()).toEqual(first.json());
    const duplicate = await f.request(f.member, 'POST', path, {
      version: list.version,
      names: ['登录'],
    });
    expect(businessModuleBatchResult.parse(duplicate.json<unknown>()).version).toBe(list.version);
    const rename = await f.request(
      f.member,
      'PATCH',
      `/requirements/${id}/business-modules/${list.items[0]?.id}`,
      { version: 0, name: '权限' },
    );
    expect(rename.statusCode).toBe(409);
    const results = await Promise.all(
      ['订单', '库存'].map((name) =>
        f.request(f.member, 'POST', path, { version: list.version, names: [name] }),
      ),
    );
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await f.db.requirementBusinessModules.count({ where: { requirementId: id } })).toBe(3);
  });
  it('requires a module in the same requirement, defaults/changes qualified owners, and filters on both fields', async () => {
    const id = await requirement(),
      list = await modules(id),
      module = list.items[0];
    if (!module) throw new Error('Missing module');
    const body = {
      title: '验证登录',
      method: 'manual',
      steps: [{ action: '点击登录', expected: '显示登录页面' }],
    };
    expect(
      (await f.request(f.member, 'POST', `/requirements/${id}/test-cases`, body)).statusCode,
    ).toBe(400);
    const other = await requirement(),
      foreign = (await modules(other)).items[0];
    expect(
      (
        await f.request(f.member, 'POST', `/requirements/${id}/test-cases`, {
          ...body,
          businessModuleId: foreign?.id,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await f.request(f.member, 'POST', `/requirements/${id}/test-cases`, {
          ...body,
          businessModuleId: module.id,
          assigneeId: f.outsider.userId,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await f.request(f.member, 'POST', `/requirements/${id}/test-cases`, {
          ...body,
          businessModuleId: module.id,
          objectiveMd: 'obsolete',
        })
      ).statusCode,
    ).toBe(400);
    const row = await createCase(id, module.id);
    expect(row.assignee?.id).toBe(f.member.userId);
    const edit = await f.request(f.member, 'PATCH', `/test-cases/${row.id}`, {
      version: row.version,
      assigneeId: f.leader.userId,
    });
    expect(edit.statusCode, edit.body).toBe(200);
    expect(testCaseResponse.parse(edit.json<unknown>()).assignee?.id).toBe(f.leader.userId);
    const page = await f.request(
      f.member,
      'GET',
      `/test-cases?requirementId=${id}&businessModuleId=${module.id}&assigneeId=${f.leader.userId}`,
    );
    expect(testCaseList.parse(page.json<unknown>()).items.map((item) => item.id)).toEqual([row.id]);
    expect(
      testCaseList.parse(
        (
          await f.request(
            f.member,
            'GET',
            `/test-cases?requirementId=${id}&assigneeId=${f.member.userId}`,
          )
        ).json<unknown>(),
      ).total,
    ).toBe(0);
  });
  it('renames referenced modules and deletes them atomically without deleting cases or resetting execution results', async () => {
    const id = await requirement(),
      module = (await modules(id)).items[0];
    if (!module) throw new Error('Missing module');
    const row = await createCase(id, module.id);
    await f.request(f.member, 'POST', `/test-cases/${row.id}/execution-status`, {
      version: row.version,
      status: 'passed',
    });
    const renamed = await f.request(
      f.member,
      'PATCH',
      `/requirements/${id}/business-modules/${module.id}`,
      { version: 0, name: '登录流程' },
    );
    expect(renamed.statusCode, renamed.body).toBe(200);
    const current = businessModuleUpdateResult.parse(renamed.json<unknown>()).item;
    expect(
      (
        await f.request(f.member, 'DELETE', `/requirements/${id}/business-modules/${module.id}`, {
          version: current?.version,
        })
      ).statusCode,
    ).toBe(200);
    const updated = testCaseResponse.parse(
      (await f.request(f.member, 'GET', `/test-cases/${row.id}`)).json<unknown>(),
    );
    expect(updated.businessModule).toBeNull();
    expect(updated.executionStatus).toBe('passed');
    expect(updated.version).toBe(2);
  });
  it('exports every matching page as a structured XMind and keeps Excel columns aligned', async () => {
    const id = await requirement(),
      list = await modules(id),
      module = list.items[0],
      other = list.items[1];
    if (!module || !other) throw new Error('Missing modules');
    for (let i = 0; i < 3; i++)
      await createCase(id, module.id, { title: `登录验证 ${i}`, preconditionMd: '账号可用' });
    await createCase(id, other.id, { title: '不应导出的用例' });
    const filter = `requirementId=${id}&businessModuleId=${module.id}&assigneeId=${f.member.userId}&limit=1`;
    const response = await f.request(f.member, 'GET', `/exports/test-cases.xmind?${filter}`);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers['content-disposition']).toContain('.xmind');
    const entries = await xmindEntries(response.rawPayload);
    const root = xmindContent.parse(entries['content.json'])[0]?.rootTopic;
    expect(root?.children?.attached).toHaveLength(1);
    expect(root?.children?.attached?.[0]?.title).toBe(module.name);
    expect(root?.children?.attached?.[0]?.children?.attached).toHaveLength(3);
    const excel = await f.request(f.member, 'GET', `/exports/test-cases.xlsx?${filter}`);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.read(Readable.from([excel.rawPayload]));
    const sheet = workbook.getWorksheet(1);
    expect(sheet?.rowCount).toBe(4);
    const header = sheet?.getRow(1).values;
    expect(header).toContain('业务模块');
    expect(header).toContain('责任人');
    expect(header).not.toContain('测试数据');
    expect(header).not.toContain('测试目标');
  });
  it('rejects outsiders, source conflicts and archived writes/exports according to existing access rules', async () => {
    const id = await requirement(),
      list = await modules(id);
    expect(
      (await f.request(f.outsider, 'GET', `/requirements/${id}/business-modules`)).statusCode,
    ).toBe(404);
    expect(
      (await f.request(f.outsider, 'GET', `/exports/test-cases.xmind?requirementId=${id}`))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await f.request(f.member, 'POST', `/requirements/${id}/business-modules/batch`, {
          version: list.version,
          sourceVersion: 999,
          names: ['错误来源'],
        })
      ).statusCode,
    ).toBe(409);
    await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'archived' } });
    try {
      expect(
        (
          await f.request(f.member, 'POST', `/requirements/${id}/business-modules/batch`, {
            version: list.version,
            names: ['不可保存'],
          })
        ).statusCode,
      ).toBe(409);
    } finally {
      await f.db.projects.update({ where: { id: f.projectId }, data: { status: 'active' } });
    }
  });
  it('exposes the same deduplicated module list/save contract through authenticated SpecFlow REST', async () => {
    const id = await requirement();
    await f.db.tenantSettings.update({
      where: { tenantId: f.tenantId },
      data: { developerAccessEnabled: true },
    });
    const token = await f.app
      .get(DeveloperTokensService)
      .create(f.member, f.tenantId, { name: 'business-modules-fixture' });
    const exchanged = await f.app.inject({
      method: 'POST',
      url: '/api/developer/token',
      headers: { authorization: 'Bearer ' + token.token },
      payload: {},
    });
    const session = sessionResponse.parse(exchanged.json<unknown>());
    const headers = { authorization: 'Bearer ' + session.accessToken };
    const payload = { projectId: f.projectId, requirementId: id };
    const list = await f.app.inject({
      method: 'POST',
      url: '/api/developer/requirements/business-modules/query',
      headers,
      payload,
    });
    const before = businessModuleList.parse(list.json<unknown>());
    const saved = await f.app.inject({
      method: 'POST',
      url: '/api/developer/requirements/business-modules',
      headers,
      payload: {
        ...payload,
        version: before.version,
        sourceVersion: before.sourceVersion,
        prdVersion: before.prdVersion,
        names: ['账号登录', '账号登录'],
        idempotencyKey: newId(),
      },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(businessModuleBatchResult.parse(saved.json<unknown>()).items).toHaveLength(1);
  });
});
