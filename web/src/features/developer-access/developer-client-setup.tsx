import { Copy, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

const skillPath = '/skills/aiflow-development/SKILL.md';
const clients = [
  { id: 'codex-app', label: 'Codex App', directory: '.agents/skills' },
  { id: 'codex-cli', label: 'Codex CLI', directory: '.agents/skills' },
  { id: 'claude-code', label: 'Claude Code', directory: '.claude/skills' },
] as const;

export function DeveloperClientSetup({ copy }: { copy: (text: string) => Promise<void> }) {
  const origin = window.location.origin;
  const codex = `[mcp_servers.aiflow]\nurl = ${JSON.stringify(origin + '/api/mcp')}\nbearer_token_env_var = "AIFLOW_TOKEN"`;
  const claude = JSON.stringify(
    {
      mcpServers: {
        aiflow: {
          type: 'http',
          url: origin + '/api/mcp',
          headers: { Authorization: 'Bearer ${AIFLOW_TOKEN}' },
        },
      },
    },
    null,
    2,
  );
  return (
    <Tabs defaultValue="codex-app">
      <TabsList aria-label="编码助手客户端">
        {clients.map((client) => (
          <TabsTrigger key={client.id} value={client.id}>
            {client.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {clients.map((client) => {
        const isClaude = client.id === 'claude-code';
        const configuration = isClaude ? claude : codex;
        const destination = client.directory + '/aiflow-development/SKILL.md';
        const install = `mkdir -p ${client.directory}/aiflow-development\ncurl --fail --show-error --location --output ${destination} ${JSON.stringify(origin + skillPath)}`;
        return (
          <TabsContent key={client.id} value={client.id}>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={client.id + '-mcp-config'}>
                  {isClaude ? 'Claude Code 配置' : 'Codex App / CLI 配置'}
                </FieldLabel>
                <Textarea
                  id={client.id + '-mcp-config'}
                  readOnly
                  value={configuration}
                  rows={isClaude ? 10 : 4}
                />
              </Field>
              <Button variant="outline" onClick={() => void copy(configuration)}>
                <Copy data-icon="inline-start" />
                复制配置
              </Button>
              <p className="text-xs text-muted-foreground">
                {isClaude
                  ? '合并到仓库 .mcp.json，首次连接按客户端提示确认；只保存环境变量引用。'
                  : '合并到个人 ~/.codex/config.toml；Codex App 也可在设置的 MCP 服务中添加相同条目。'}
                在启动客户端的环境中设置 AIFLOW_TOKEN，随后重新连接。生产地址使用 HTTPS。
              </p>
              <Field>
                <FieldLabel htmlFor={client.id + '-skill-install'}>
                  在目标代码仓库安装统一 Skill（macOS / Linux）
                </FieldLabel>
                <Textarea id={client.id + '-skill-install'} readOnly value={install} rows={3} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => void copy(install)}>
                  <Copy data-icon="inline-start" />
                  复制安装命令
                </Button>
                <Button
                  variant="outline"
                  role="link"
                  render={<a href={skillPath} download="SKILL.md" aria-label="下载统一 Skill" />}
                  nativeButton={false}
                >
                  <Download data-icon="inline-start" />
                  下载统一 Skill
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                也可下载后保存为 {destination}。已有同名 Skill 时先保留副本。
                {isClaude
                  ? '重新打开会话后输入 /aiflow-development。'
                  : '重新打开会话后输入 $aiflow-development，也可从技能选择器调用。'}
                先读取并选择任务；完成前会展示结果并等待明确确认。
              </p>
            </FieldGroup>
          </TabsContent>
        );
      })}
    </Tabs>
  );
}
