import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DeveloperClientSetup } from './developer-client-setup';
const query = vi.hoisted(() => vi.fn());
vi.mock('./guides-api', () => ({ tenantGuidesQuery: query, tenantGuideQuery: query }));
it('shows package, login and workflow essentials without requesting old client guides', async () => {
  render(<DeveloperClientSetup tenantId="organization" />);
  expect(await screen.findByRole('link', { name: '下载完整 SpecFlow 文档包' })).toHaveAttribute(
    'href',
    window.location.origin + '/skills/specflow.zip',
  );
  expect(screen.getByText('$specflow 登录', { exact: true })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '一键接入' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '人工接入' })).toBeInTheDocument();
  expect(screen.getByRole('document', { name: '正文预览' })).toHaveTextContent(
    `npx skills@latest add "${window.location.origin}/skills/specflow.zip" --skill specflow --copy`,
  );
  expect(query).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('编码助手客户端')).not.toBeInTheDocument();
});
