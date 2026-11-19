import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import * as api from './api';
import { ChangePasswordDialog } from './change-password-dialog';
import { PasswordResetPage } from './password-reset-page';

vi.mock('./api');
vi.mock('@/lib/auth/session', () => ({
  csrfToken: vi.fn().mockResolvedValue('csrf-token'),
  changePasswordSession: vi.fn((operation: (token: string) => Promise<unknown>) =>
    operation('csrf-token'),
  ),
  logoutSession: vi.fn().mockResolvedValue(undefined),
}));
function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.pathname + location.search}</span>;
}

const token = 'a'.repeat(43);
function harness(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}
beforeEach(() => {
  vi.mocked(api.changePassword).mockReset();
  vi.mocked(api.completePasswordReset).mockReset().mockResolvedValue(undefined);
});

describe('change password dialog', () => {
  it('rejects a mismatched confirmation without calling the server', async () => {
    harness(
      <MemoryRouter initialEntries={['/organizations/x/workbench']}>
        <ChangePasswordDialog open onOpenChange={() => {}} />
        <LocationProbe />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('当前密码'), { target: { value: 'Old_Pass_2026' } });
    fireEvent.change(screen.getByLabelText('新密码'), { target: { value: 'New_Pass_2026' } });
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'Other_Pass_2026' } });
    fireEvent.click(screen.getByRole('button', { name: '保存新密码' }));
    expect(await screen.findByText('两次输入的新密码不一致')).toBeInTheDocument();
    expect(api.changePassword).not.toHaveBeenCalled();
  });

  it('sends the current and new password, then confirms', async () => {
    harness(
      <MemoryRouter initialEntries={['/organizations/x/workbench']}>
        <ChangePasswordDialog open onOpenChange={() => {}} />
        <LocationProbe />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('当前密码'), { target: { value: 'Old_Pass_2026' } });
    fireEvent.change(screen.getByLabelText('新密码'), { target: { value: 'New_Pass_2026' } });
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'New_Pass_2026' } });
    fireEvent.click(screen.getByRole('button', { name: '保存新密码' }));
    await waitFor(() =>
      expect(api.changePassword).toHaveBeenCalledWith(
        {
          currentPassword: 'Old_Pass_2026',
          newPassword: 'New_Pass_2026',
          confirmPassword: 'New_Pass_2026',
        },
        'csrf-token',
      ),
    );
    await waitFor(() => expect(screen.getByLabelText('当前密码')).toHaveValue(''));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('explains a rejected current password instead of failing silently', async () => {
    const { ApiError } = await import('@/lib/api/client');
    vi.mocked(api.changePassword).mockRejectedValue(new ApiError(401, 1001, 'nope'));
    harness(
      <MemoryRouter initialEntries={['/organizations/x/workbench']}>
        <ChangePasswordDialog open onOpenChange={() => {}} />
        <LocationProbe />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText('当前密码'), { target: { value: 'Wrong_2026' } });
    fireEvent.change(screen.getByLabelText('新密码'), { target: { value: 'New_Pass_2026' } });
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'New_Pass_2026' } });
    fireEvent.click(screen.getByRole('button', { name: '保存新密码' }));
    expect(await screen.findByText(/当前密码不正确/)).toBeInTheDocument();
  });
});

describe('password reset page', () => {
  function renderAt(path: string) {
    harness(
      <MemoryRouter initialEntries={[path]}>
        <PasswordResetPage />
      </MemoryRouter>,
    );
  }

  it('refuses to proceed without a token and points at the platform administrator', () => {
    renderAt('/password-reset');
    expect(screen.getByText('重置链接不可用')).toBeInTheDocument();
    expect(screen.getByText(/只能由平台管理员核验身份后发起/)).toBeInTheDocument();
  });

  it('submits the new password with the hash token', async () => {
    renderAt(`/password-reset#token=${token}`);
    fireEvent.change(screen.getByLabelText('新密码'), { target: { value: 'Reset_2026!x' } });
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'Reset_2026!x' } });
    fireEvent.click(screen.getByRole('button', { name: '重置密码' }));
    await waitFor(() =>
      expect(api.completePasswordReset).toHaveBeenCalledWith(
        { token, newPassword: 'Reset_2026!x', confirmPassword: 'Reset_2026!x' },
        'csrf-token',
      ),
    );
  });

  it('reports an expired link without pretending it worked', async () => {
    const { ApiError } = await import('@/lib/api/client');
    vi.mocked(api.completePasswordReset).mockRejectedValue(new ApiError(400, 1104, 'bad token'));
    renderAt(`/password-reset#token=${token}`);
    fireEvent.change(screen.getByLabelText('新密码'), { target: { value: 'Reset_2026!x' } });
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'Reset_2026!x' } });
    fireEvent.click(screen.getByRole('button', { name: '重置密码' }));
    expect(await screen.findByText(/重置链接无效、已过期或已被使用/)).toBeInTheDocument();
  });
});
