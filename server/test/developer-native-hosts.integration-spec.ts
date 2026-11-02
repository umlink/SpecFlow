import { execFile, spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { scopedFixture } from './support/scoped-fixture.js';
import type { ScopedFixture } from './support/scoped-fixture.js';
import { fixtureCode } from './support/business-code.js';
import { newId } from '../src/common/utils/id.js';
import { DeveloperTokensService } from '../src/modules/developer-access/developer-tokens.service.js';

// Opt in: requires locally installed native clients. No model request or shared user config.
const native = process.env.RUN_NATIVE_MCP_SMOKE === '1';
const run = promisify(execFile);
const reply = z.object({
  id: z.number().optional(),
  result: z.unknown().optional(),
  error: z.unknown().optional(),
});
const toolResult = z.object({
  isError: z.boolean().nullable().optional(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
});
function toolData(value: unknown) {
  const result = toolResult.parse(value);
  expect(result.isError).not.toBe(true);
  const text = result.content.find((item) => item.type === 'text')?.text;
  if (!text) throw new Error('Native client returned no tool text');
  return z.object({ data: z.unknown() }).parse(JSON.parse(text)).data;
}

describe.skipIf(!native)('native MCP host smoke (dedicated test database)', () => {
  let f: ScopedFixture, root: string, url: string, token: string;
  const report: Record<string, unknown> = {};
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'aiflow-native-'));
    await run('git', ['init', '--quiet', root]);
    for (const directory of [
      'codex',
      'claude',
      '.agents/skills/aiflow-development',
      '.claude/skills/aiflow-development',
    ])
      await mkdir(join(root, directory), { recursive: true });
    for (const directory of ['.agents', '.claude'])
      await copyFile(
        new URL('../../web/public/skills/aiflow-development/SKILL.md', import.meta.url),
        join(root, directory, 'skills/aiflow-development/SKILL.md'),
      );
    f = await scopedFixture();
    await f.db.tenantSettings.update({
      where: { tenantId: f.tenantId },
      data: { developerAccessEnabled: true },
    });
    token = (
      await f.app.get(DeveloperTokensService).create(f.member, f.tenantId, { name: 'native smoke' })
    ).token;
    await f.app.listen(0, '127.0.0.1');
    url = (await f.app.getUrl()) + '/api/mcp';
    await writeFile(
      join(root, '.aiflow.json'),
      JSON.stringify({ tenantId: f.tenantId, projectId: f.projectId }),
    );
    report.scope =
      'Isolated native client configuration, discovery and direct MCP calls; no LLM or human-confirmation acceptance';
    report.checkedAt = new Date().toISOString();
    report.codexVersion = (await run('codex', ['--version'])).stdout.trim();
    report.claudeVersion = (await run('claude', ['--version'])).stdout.trim();
  }, 60000);
  afterAll(async () => {
    if (root && process.env.NATIVE_MCP_REPORT) {
      const serialized = JSON.stringify(report, null, 2) + '\n';
      if (token && serialized.includes(token))
        throw new Error('Native report contains a credential');
      await writeFile(process.env.NATIVE_MCP_REPORT, serialized);
    }
    if (f) {
      await f.db.personalAccessTokens.deleteMany({ where: { tenantId: f.tenantId } });
      await f.cleanup();
    }
    if (root) await rm(root, { recursive: true, force: true });
  });

  it('Codex CLI parses the private configuration; app-server discovers Skill and reads/writes through real HTTP', async () => {
      await writeFile(
        join(root, 'codex/config.toml'),
        // Compatibility path: the documented default carries the token in http_headers.
        `[mcp_servers.aiflow]\nurl = ${JSON.stringify(url)}\nbearer_token_env_var = "AIFLOW_TOKEN"\n`,
      );
    const env = { ...process.env, CODEX_HOME: join(root, 'codex'), AIFLOW_TOKEN: token };
    const configured = JSON.parse(
      (await run('codex', ['mcp', 'get', 'aiflow', '--json'], { cwd: root, env })).stdout,
    ) as unknown;
    expect(
      z
        .object({ transport: z.object({ url: z.string(), bearer_token_env_var: z.string() }) })
        .parse(configured).transport,
    ).toMatchObject({ url, bearer_token_env_var: 'AIFLOW_TOKEN' });
    const child = spawn('codex', ['app-server', '--stdio'], {
      cwd: root,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const lines = createInterface({ input: child.stdout });
    const pending = new Map<
      number,
      {
        resolve: (value: unknown) => void;
        reject: (reason: Error) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    >();
    let sequence = 0;
    // Native stderr may contain local configuration details; never forward it to logs.
    child.stderr.resume();
    lines.on('line', (line) => {
      let decoded: unknown;
      try {
        decoded = JSON.parse(line);
      } catch {
        return;
      }
      const parsed = reply.safeParse(decoded);
      if (!parsed.success || parsed.data.id === undefined) return;
      const item = pending.get(parsed.data.id);
      if (!item) return;
      clearTimeout(item.timer);
      pending.delete(parsed.data.id);
      if (parsed.data.error !== undefined)
        item.reject(
          new Error('Native app-server request failed: ' + JSON.stringify(parsed.data.error)),
        );
      else item.resolve(parsed.data.result);
    });
    const request = (method: string, params: unknown): Promise<unknown> => {
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error('Native request timed out: ' + method));
        }, 30000);
        pending.set(id, { resolve, reject, timer });
        child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
      });
    };
    try {
      await request('initialize', {
        clientInfo: { name: 'aiflow-native-smoke', version: '1.0' },
        capabilities: { experimentalApi: true },
      });
      child.stdin.write(JSON.stringify({ method: 'initialized' }) + '\n');
      const skills = z
        .object({
          data: z.array(
            z.object({
              skills: z.array(
                z.object({ name: z.string(), path: z.string(), enabled: z.boolean() }),
              ),
            }),
          ),
        })
        .parse(await request('skills/list', { cwds: [root], forceReload: true }));
      expect(
        skills.data
          .flatMap((item) => item.skills)
          .some((item) => item.name === 'aiflow-development' && item.enabled),
      ).toBe(true);
      const started = z.object({ thread: z.object({ id: z.string() }) }).parse(
        await request('thread/start', {
          cwd: root,
          ephemeral: true,
          sandbox: 'read-only',
          approvalPolicy: 'never',
        }),
      );
      const threadId = started.thread.id;
      const inventory = z
        .object({
          data: z.array(z.object({ name: z.string(), tools: z.record(z.string(), z.unknown()) })),
        })
        .parse(
          await request('mcpServerStatus/list', {
            threadId,
            serverName: 'aiflow',
            detail: 'toolsAndAuthOnly',
          }),
        );
      const tools = Object.keys(inventory.data.find((item) => item.name === 'aiflow')?.tools ?? {});
      // Names, not a count: the tool set grows with each read/write slice.
      expect(tools).toEqual(
        expect.arrayContaining([
          'get_tenant_context',
          'list_my_projects',
          'get_project_context',
          'complete_my_task',
        ]),
      );
      const call = (tool: string, args: unknown) =>
        request('mcpServer/tool/call', { threadId, server: 'aiflow', tool, arguments: args });
      const context = z
        .object({ tenantId: z.string(), userId: z.string(), project: z.object({ id: z.string() }) })
        .parse(toolData(await call('get_project_context', { projectId: f.projectId })));
      expect(context).toMatchObject({
        tenantId: f.tenantId,
        userId: f.member.userId,
        project: { id: f.projectId },
      });
      const task = await f.db.tasks.create({
        data: {
          id: newId(),
          tenantId: f.tenantId,
          projectId: f.projectId,
          code: fixtureCode('T'),
          title: 'Native fixture task',
          priority: 'P2',
          assigneeId: f.member.userId,
          createdBy: f.leader.userId,
        },
      });
      const arguments_ = {
        projectId: f.projectId,
        taskId: task.id,
        expectedVersion: task.version,
        summary: 'Native direct-call transport check; no human confirmation proof.',
        idempotencyKey: newId(),
        checks: [],
        unverified: ['No LLM or interactive confirmation exercised'],
        clientName: 'Codex app-server smoke',
      };
      const completed = z.object({
        task: z.object({ status: z.string() }),
        commentId: z.string(),
        replayed: z.boolean(),
      });
      expect(completed.parse(toolData(await call('complete_my_task', arguments_))).replayed).toBe(
        false,
      );
      expect(completed.parse(toolData(await call('complete_my_task', arguments_))).replayed).toBe(
        true,
      );
      expect(
        await f.db.comments.count({ where: { tenantId: f.tenantId, documentId: task.id } }),
      ).toBe(1);
      report.codex = {
        configurationParsed: true,
        skillDiscovered: true,
        tools: tools.sort(),
        realHttpRead: true,
        directWriteAndReplay: true,
        appServerEngine: true,
        appUiVerified: false,
        humanConfirmationVerified: false,
      };
    } finally {
      child.kill('SIGTERM');
      lines.close();
      for (const item of pending.values()) {
        clearTimeout(item.timer);
        item.reject(new Error('Native client closed'));
      }
    }
  }, 120000);

  it('Claude Code resolves the environment-only HTTP configuration and connects without changing user settings', async () => {
    const env = { ...process.env, CLAUDE_CONFIG_DIR: join(root, 'claude'), AIFLOW_TOKEN: token };
    const definition = JSON.stringify({
      type: 'http',
      url,
      headers: { Authorization: 'Bearer ${AIFLOW_TOKEN}' },
    });
    await run('claude', ['mcp', 'add-json', '--scope', 'local', 'aiflow', definition], {
      cwd: root,
      env,
      timeout: 30000,
    });
    const listed = await run('claude', ['mcp', 'list'], { cwd: root, env, timeout: 30000 });
    // Keep client output private: errors can include expanded headers. Only assert known status.
    expect(/aiflow[^\n]*Connected/i.test(listed.stdout)).toBe(true);
    const installed = await readFile(
      join(root, '.claude/skills/aiflow-development/SKILL.md'),
      'utf8',
    );
    expect(installed).toBe(
      await readFile(
        new URL('../../web/public/skills/aiflow-development/SKILL.md', import.meta.url),
        'utf8',
      ),
    );
    report.claude = {
      environmentHeaderResolved: true,
      realHttpConnected: true,
      skillFileInstalled: true,
      skillDiscoveryVerified: false,
      humanConfirmationVerified: false,
    };
  }, 60000);
});
