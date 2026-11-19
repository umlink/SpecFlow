import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { loginSession } from '@/lib/auth/session';
import { LoginPage } from './login-page';

vi.mock('@/lib/auth/session', () => ({
  useSession: () => ({ status: 'anonymous', tenants: [] }),
  loginSession: vi.fn(),
  recoverSession: vi.fn(),
}));
beforeEach(() => {
  vi.mocked(loginSession).mockReset();
});

it('keeps frontend required validation inline without sending a request', async () => {
  render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: '登录' }));
  expect(await screen.findByText('请输入邮箱或用户名')).toBeInTheDocument();
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(loginSession).not.toHaveBeenCalled();
});

it('reports a rejected login once and dismisses feedback without clearing credentials or resending', async () => {
  vi.mocked(loginSession).mockRejectedValue(
    new ApiError(401, serverErrorCodes.AUTH_REQUIRED, 'rejected'),
  );
  render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText('邮箱或用户名'), { target: { value: 'tester' } });
  fireEvent.change(screen.getByLabelText('密码', { exact: true }), {
    target: { value: 'wrong-password' },
  });
  fireEvent.click(screen.getByRole('button', { name: '登录' }));
  const feedback = await screen.findByRole('alertdialog');
  expect(feedback).toHaveTextContent('账号或密码不正确，请检查后重试。');
  expect(screen.getAllByText('账号或密码不正确，请检查后重试。')).toHaveLength(1);
  fireEvent.click(within(feedback).getByRole('button', { name: '知道了' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(screen.getByDisplayValue('tester')).toBeInTheDocument();
  expect(screen.getByDisplayValue('wrong-password')).toBeInTheDocument();
  expect(loginSession).toHaveBeenCalledTimes(1);
});
