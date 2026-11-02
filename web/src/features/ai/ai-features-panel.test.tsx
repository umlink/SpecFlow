import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ApiError } from '@/lib/api/client';
import { serverErrorCodes } from '@/lib/api/error-codes';
import { AiFeaturesPanel } from './ai-features-panel';
import { aiKeys } from './queries';
import * as api from './api';
import type { AiFeature } from './schemas';
const tenant = '00000000-0000-4000-8000-000000000001';
vi.mock('./api');
const config = (feature: AiFeature, version = 3) => ({
  feature,
  enabled: false,
  providerId: null,
  model: null,
  temperature: null,
  contextTokens: 64000,
  maxOutputTokens: 4096,
  promptTemplate: null,
  version,
  isCustom: false,
});
beforeEach(() => {
  vi.mocked(api.getAiFeature)
    .mockReset()
    .mockImplementation((_tenant, feature) => Promise.resolve(config(feature)));
  vi.mocked(api.getAiTemplate)
    .mockReset()
    .mockImplementation((_tenant, feature) =>
      Promise.resolve({
        feature,
        builtInTemplate: '内置 {{requirement}}',
        effectiveTemplate: '内置 {{requirement}}',
        variables: ['requirement'],
        readOnlyConstraints: '固定授权边界，不调用工具。',
        isCustom: false,
      }),
    );
  vi.mocked(api.previewAiTemplate)
    .mockReset()
    .mockResolvedValue({ preview: '展开：虚拟需求', usesVirtualData: true, callsProvider: false });
  vi.mocked(api.updateAiFeature).mockReset().mockResolvedValue(config('breakdown', 4));
});
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([
    { path: '/', element: <AiFeaturesPanel tenantId={tenant} providers={[]} /> },
  ]);
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  };
}
async function editor() {
  return within(await screen.findByRole('region', { name: '需求拆解配置' }));
}
describe('AI template draft preview and explicit save', () => {
  it('sends only the prompt draft when its existing model is not configured in the runtime', async () => {
    vi.mocked(api.getAiFeature).mockImplementation((_tenant, feature) =>
      Promise.resolve({
        ...config(feature),
        enabled: true,
        model: 'unregistered-model',
        providerId: tenant,
      }),
    );
    mount();
    const card = await editor();
    fireEvent.change(card.getByLabelText('业务提示词'), {
      target: { value: '仅保存策略 {{requirement}}' },
    });
    fireEvent.click(card.getByRole('button', { name: '保存提示词' }));
    await waitFor(() =>
      expect(api.updateAiFeature).toHaveBeenCalledWith(
        tenant,
        expect.objectContaining({ version: 3, model: 'unregistered-model' }),
        { promptTemplate: '仅保存策略 {{requirement}}' },
      ),
    );
  });
  it('saves model and budgets together and retains a rejected draft', async () => {
    mount();
    const card = await editor();
    fireEvent.change(card.getByLabelText('模型标识'), { target: { value: 'new-model' } });
    fireEvent.change(card.getByLabelText('上下文限制（token，含输入与输出）'), {
      target: { value: '128000' },
    });
    fireEvent.change(card.getByLabelText('最大输出 token'), { target: { value: '8192' } });
    expect(api.updateAiFeature).not.toHaveBeenCalled();
    vi.mocked(api.updateAiFeature).mockRejectedValue(
      new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'conflict'),
    );
    fireEvent.click(card.getByRole('button', { name: '保存模型参数' }));
    await screen.findByText(/配置已被他人更新/);
    expect(api.updateAiFeature).toHaveBeenCalledWith(
      tenant,
      expect.objectContaining({ version: 3 }),
      {
        model: 'new-model',
        contextTokens: 128000,
        maxOutputTokens: 8192,
      },
    );
    expect(card.getByLabelText('上下文限制（token，含输入与输出）')).toHaveValue(128000);
    expect(card.getByLabelText('最大输出 token')).toHaveValue(8192);
    expect(card.getByRole('button', { name: '保存模型参数' })).toBeEnabled();
  });
  it('rejects invalid combined budgets locally and keeps the draft version across refreshes', async () => {
    const { client } = mount();
    const card = await editor();
    fireEvent.change(card.getByLabelText('上下文限制（token，含输入与输出）'), {
      target: { value: '4096' },
    });
    expect(card.getByRole('button', { name: '保存模型参数' })).toBeDisabled();
    expect(api.updateAiFeature).not.toHaveBeenCalled();
    fireEvent.change(card.getByLabelText('上下文限制（token，含输入与输出）'), {
      target: { value: '128000' },
    });
    await act(async () => {
      client.setQueryData(aiKeys.feature(tenant, 'breakdown'), config('breakdown', 8));
      await Promise.resolve();
    });
    fireEvent.click(card.getByRole('button', { name: '保存模型参数' }));
    await waitFor(() =>
      expect(api.updateAiFeature).toHaveBeenCalledWith(
        tenant,
        expect.objectContaining({ version: 3 }),
        expect.objectContaining({ contextTokens: 128000 }),
      ),
    );
  });

  it('previews the unsaved draft and never saves configuration', async () => {
    mount();
    const card = await editor();
    fireEvent.change(card.getByLabelText('业务提示词'), {
      target: { value: '草稿 {{requirement}}' },
    });
    fireEvent.click(card.getByRole('button', { name: '虚拟预览' }));
    await screen.findByText('展开：虚拟需求');
    expect(api.previewAiTemplate).toHaveBeenCalledWith(
      tenant,
      'breakdown',
      '草稿 {{requirement}}',
      expect.any(AbortSignal),
    );
    expect(api.updateAiFeature).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '关闭预览' }));
    expect(card.getByLabelText('业务提示词')).toHaveValue('草稿 {{requirement}}');
    expect(card.getByRole('button', { name: '保存提示词' })).toBeEnabled();
  });
  it('restores a local default and clears the custom override only after explicit save', async () => {
    mount();
    const card = await editor();
    fireEvent.change(card.getByLabelText('业务提示词'), { target: { value: '自定义草稿' } });
    fireEvent.click(card.getByRole('button', { name: '恢复默认' }));
    expect(api.updateAiFeature).not.toHaveBeenCalled();
    expect(card.getByLabelText('业务提示词')).toHaveValue('内置 {{requirement}}');
    fireEvent.click(card.getByRole('button', { name: '保存提示词' }));
    await waitFor(() =>
      expect(api.updateAiFeature).toHaveBeenCalledWith(
        tenant,
        expect.objectContaining({ version: 3 }),
        expect.objectContaining({ promptTemplate: null }),
      ),
    );
  });
  it('keeps the draft and its original version after background refresh and conflict', async () => {
    const { client } = mount();
    const card = await editor();
    vi.mocked(api.updateAiFeature).mockRejectedValue(
      new ApiError(409, serverErrorCodes.VERSION_CONFLICT, '内容已更新'),
    );
    fireEvent.change(card.getByLabelText('业务提示词'), { target: { value: '本人的草稿' } });
    await act(async () => {
      client.setQueryData(aiKeys.feature(tenant, 'breakdown'), config('breakdown', 8));
      await Promise.resolve();
    });
    fireEvent.click(card.getByRole('button', { name: '保存提示词' }));
    await screen.findByText(/配置已被他人更新/);
    expect(api.updateAiFeature).toHaveBeenCalledWith(
      tenant,
      expect.objectContaining({ version: 3 }),
      expect.objectContaining({ promptTemplate: '本人的草稿' }),
    );
    expect(card.getByLabelText('业务提示词')).toHaveValue('本人的草稿');
    expect(card.getByRole('button', { name: '保存提示词' })).toBeEnabled();
  });
  it('keeps parameter saves independent from template overrides and locks them while a prompt is dirty', async () => {
    mount();
    const card = await editor();
    fireEvent.change(card.getByLabelText('模型标识'), { target: { value: 'another-model' } });
    fireEvent.click(card.getByRole('button', { name: '保存模型参数' }));
    await waitFor(() => expect(api.updateAiFeature).toHaveBeenCalled());
    expect(vi.mocked(api.updateAiFeature).mock.calls[0]?.[2]).toEqual({
      model: 'another-model',
      contextTokens: 64000,
      maxOutputTokens: 4096,
    });
    await waitFor(() => expect(card.getByLabelText('业务提示词')).toBeEnabled());
    fireEvent.change(card.getByLabelText('业务提示词'), { target: { value: '尚未确认的草稿' } });
    expect(card.getByLabelText('模型标识')).toBeDisabled();
    expect(api.updateAiFeature).toHaveBeenCalledTimes(1);
    expect(card.getByLabelText('业务提示词')).toHaveValue('尚未确认的草稿');
  });
  it('shows unknown-variable errors without clearing the draft or retrying automatically', async () => {
    vi.mocked(api.previewAiTemplate).mockRejectedValue(
      new ApiError(400, serverErrorCodes.UNKNOWN_TEMPLATE_VARIABLE, 'bad variable'),
    );
    mount();
    const card = await editor();
    fireEvent.change(card.getByLabelText('业务提示词'), { target: { value: '{{unknown}}' } });
    fireEvent.click(card.getByRole('button', { name: '虚拟预览' }));
    await screen.findByText(/提示词包含未知变量/);
    expect(api.previewAiTemplate).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: '关闭预览' }));
    expect(card.getByLabelText('业务提示词')).toHaveValue('{{unknown}}');
  });
  it('aborts a closed preview and ignores a late result', async () => {
    let resolve: (value: {
      preview: string;
      usesVirtualData: true;
      callsProvider: false;
    }) => void = () => {};
    vi.mocked(api.previewAiTemplate).mockImplementation(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    mount();
    const card = await editor();
    fireEvent.click(card.getByRole('button', { name: '虚拟预览' }));
    const signal = vi.mocked(api.previewAiTemplate).mock.calls[0]?.[3];
    fireEvent.click(screen.getByRole('button', { name: '取消预览' }));
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      resolve({ preview: '迟到结果', usesVirtualData: true, callsProvider: false });
      await Promise.resolve();
    });
    expect(screen.queryByText('迟到结果')).not.toBeInTheDocument();
  });
  it('disables preview and save for empty or oversized drafts', async () => {
    mount();
    const card = await editor();
    for (const value of [' ', 'x'.repeat(20001)]) {
      fireEvent.change(card.getByLabelText('业务提示词'), { target: { value } });
      expect(card.getByRole('button', { name: '虚拟预览' })).toBeDisabled();
      expect(card.getByRole('button', { name: '保存提示词' })).toBeDisabled();
    }
    expect(api.previewAiTemplate).not.toHaveBeenCalled();
  });
});

it('requires explicit review before retrying a prompt draft with the newest version', async () => {
  vi.mocked(api.updateAiFeature).mockRejectedValueOnce(
    new ApiError(409, serverErrorCodes.VERSION_CONFLICT, 'stale'),
  );
  mount();
  const card = await editor();
  fireEvent.change(card.getByLabelText('业务提示词'), {
    target: { value: '保留的策略 {{requirement}}' },
  });
  fireEvent.click(card.getByRole('button', { name: '保存提示词' }));
  const review = await card.findByRole('button', { name: '查看最新内容' });
  vi.mocked(api.getAiFeature).mockImplementation((_tenant, feature) =>
    Promise.resolve({ ...config(feature, 9), promptTemplate: '服务器策略' }),
  );
  fireEvent.click(review);
  await screen.findByDisplayValue('服务器策略');
  expect(api.updateAiFeature).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: '已核对，保留我的编辑' }));
  expect(card.getByLabelText('业务提示词')).toHaveValue('保留的策略 {{requirement}}');
  fireEvent.click(card.getByRole('button', { name: '保存提示词' }));
  await waitFor(() =>
    expect(api.updateAiFeature).toHaveBeenLastCalledWith(
      tenant,
      expect.objectContaining({ version: 9 }),
      { promptTemplate: '保留的策略 {{requirement}}' },
    ),
  );
});
