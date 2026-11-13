import { describe, expect, it } from 'vitest';
import { xmindFile } from './xmind.js';
import { xmindContent, xmindEntries } from '../../../test/support/xmind.js';
describe('XMind file interoperability structure', () => {
  it('packages a Chinese module tree with matched step expectations and an unclassified branch', async () => {
    const file = await xmindFile('需求：登录', [
      {
        code: 'A-C-10',
        title: '登录失败',
        moduleId: 'login',
        moduleName: '账号登录',
        priority: 'P1',
        executionStatus: 'failed',
        assignee: '林沐',
        precondition: '账号存在',
        steps: [
          { action: '输入错误密码\n点击登录', expected: '提示密码错误' },
          { action: '清空密码', expected: '登录按钮禁用' },
        ],
      },
      {
        code: 'A-C-2',
        title: '退出登录',
        moduleId: null,
        moduleName: '未分类',
        priority: 'P2',
        executionStatus: 'pending',
        assignee: '',
        precondition: null,
        steps: [{ action: '点击退出', expected: '返回登录页面' }],
      },
    ]);
    const entries = await xmindEntries(file);
    expect(entries).toHaveProperty('content.json');
    expect(entries).toHaveProperty('manifest.json');
    expect(entries).toHaveProperty('metadata.json');
    const root = xmindContent.parse(entries['content.json'])[0]?.rootTopic;
    expect(root?.title).toBe('需求：登录');
    expect(root?.structureClass).toBe('org.xmind.ui.logic.right');
    const groups = root?.children?.attached;
    expect(groups?.map((g) => g.title)).toEqual(expect.arrayContaining(['账号登录', '未分类']));
    const item = groups?.find((g) => g.title === '账号登录')?.children?.attached?.[0];
    expect(item?.labels).toEqual(['P1', '失败', '林沐']);
    const steps = item?.children?.attached?.find((t) => t.title === '测试步骤')?.children?.attached;
    expect(steps?.[0]?.title).toBe('1. 输入错误密码\n点击登录');
    expect(steps?.[0]?.children?.attached?.[0]?.title).toBe('预期：提示密码错误');
    expect(steps?.[1]?.children?.attached?.[0]?.title).toBe('预期：登录按钮禁用');
  });
  it('exports an empty workbook with its requirement root', async () => {
    const entries = await xmindEntries(await xmindFile('空需求', []));
    const root = xmindContent.parse(entries['content.json'])[0]?.rootTopic;
    expect(root?.title).toBe('空需求');
    expect(root?.structureClass).toBe('org.xmind.ui.logic.right');
  });
});
