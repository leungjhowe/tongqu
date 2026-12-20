import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import SettingsModal from './SettingsModal';

const relayState = vi.hoisted(() => {
  const relay = { id: 'relay-existing', name: '自建服务', baseUrl: 'https://relay.example/v1', apiKey: '', models: ['model-a'] };
  return {
    relays: [relay] as typeof relay[],
    keys: { 'relay-existing': 'stored-secret' } as Record<string, string>,
    addRelay: vi.fn(),
    updateRelay: vi.fn(),
    removeRelay: vi.fn(),
    setRelayApiKey: vi.fn(),
    fetchRelayModels: vi.fn(),
  };
});

vi.mock('@/hooks/useDialogFocus', () => ({ useDialogFocus: () => {} }));
vi.mock('@/hooks/useTheme', () => ({ useTheme: () => ({ preference: 'dark', setThemePreference: vi.fn() }) }));
vi.mock('@tongqu/ai-core', () => ({
  llm: {
    get relays() { return relayState.relays; },
    addRelay: relayState.addRelay,
    updateRelay: relayState.updateRelay,
    removeRelay: relayState.removeRelay,
  },
  getProviderConfigs: () => [],
  getProviderApiKey: () => '',
  setProviderApiKey: vi.fn(),
  getRelayApiKey: (id: string) => relayState.keys[id] ?? '',
  setRelayApiKey: relayState.setRelayApiKey,
  fetchRelayModels: relayState.fetchRelayModels,
}));

function openRelaySettings() {
  render(<SettingsModal open onClose={vi.fn()} />);
  expect(screen.getByRole('dialog', { name: '设置' }).parentElement).toBe(document.body);
  fireEvent.click(screen.getByRole('tab', { name: /中转站/ }));
}

beforeEach(() => {
  vi.clearAllMocks();
  relayState.relays = [{ id: 'relay-existing', name: '自建服务', baseUrl: 'https://relay.example/v1', apiKey: '', models: ['model-a'] }];
  relayState.keys = { 'relay-existing': 'stored-secret' };
  relayState.fetchRelayModels.mockResolvedValue(['model-a', 'model-b', 'model-c']);
});

afterEach(() => cleanup());

describe('relay settings', () => {
  it('edits an existing relay, preserves its ID and stored key, and persists selected models', async () => {
    openRelaySettings();
    fireEvent.click(screen.getByRole('button', { name: '编辑中转站：自建服务' }));
    fireEvent.change(screen.getByLabelText('名称'), { target: { value: '规划中转站' } });
    fireEvent.click(screen.getByRole('button', { name: '获取模型' }));
    const modelB = await screen.findByRole('button', { name: /model-b/ });
    expect(modelB.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(modelB);
    expect(modelB.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));

    expect(relayState.updateRelay).toHaveBeenCalledWith({
      id: 'relay-existing', name: '规划中转站', baseUrl: 'https://relay.example/v1', apiKey: '', models: ['model-a', 'model-c'],
    });
    expect(relayState.setRelayApiKey).not.toHaveBeenCalled();
  });

  it('adds a manually entered model and retains all fetched model choices', async () => {
    openRelaySettings();
    fireEvent.click(screen.getByRole('button', { name: '新增' }));
    fireEvent.change(screen.getByLabelText('名称'), { target: { value: '新服务' } });
    fireEvent.change(screen.getByLabelText('Base URL'), { target: { value: 'https://new.example/v1' } });
    fireEvent.click(screen.getByRole('button', { name: '获取模型' }));
    await screen.findByRole('button', { name: /model-c/ });
    fireEvent.change(screen.getByLabelText('手动输入模型 ID'), { target: { value: 'custom-model' } });
    fireEvent.click(screen.getByRole('button', { name: /^添加$/ }));
    expect(screen.getByRole('button', { name: /custom-model/ }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: '添加中转站' }));
    expect(relayState.addRelay).toHaveBeenCalledWith(expect.objectContaining({
      name: '新服务', models: ['model-a', 'model-b', 'model-c', 'custom-model'],
    }));
  });

  it('reports a model discovery failure without discarding the relay form', async () => {
    relayState.fetchRelayModels.mockRejectedValueOnce(new Error('HTTP 401'));
    openRelaySettings();
    fireEvent.click(screen.getByRole('button', { name: '编辑中转站：自建服务' }));
    fireEvent.click(screen.getByRole('button', { name: '获取模型' }));
    expect((await screen.findByRole('alert')).textContent).toContain('HTTP 401');
    expect(screen.getByLabelText('名称')).toBeTruthy();
  });

  it('tests the connection without changing the selected model set', async () => {
    openRelaySettings();
    fireEvent.click(screen.getByRole('button', { name: '编辑中转站：自建服务' }));
    fireEvent.click(screen.getByRole('button', { name: '测试连接' }));
    await waitFor(() => expect(screen.getByText(/连接成功/)).toBeTruthy());
    expect(screen.getByText('已选 1 个模型')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /model-b/ })).toBeNull();
  });
});
