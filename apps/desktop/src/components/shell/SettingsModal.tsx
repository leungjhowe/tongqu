import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { useTheme } from '@/hooks/useTheme';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import {
  llm,
  getProviderConfigs,
  getProviderApiKey,
  setProviderApiKey,
  getRelayApiKey,
  setRelayApiKey,
  fetchRelayModels,
  fetchRelayModelsDetailed,
  type RelayConfig,
  type RelayModelsHttpResponse,
} from '@tongqu/ai-core';
import {
  X,
  Plus,
  Pencil,
  Check,
  Loader2,
  Trash2,
  Eye,
  EyeOff,
  Server,
  Key,
  Settings as SettingsIcon,
} from 'lucide-react';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

type MenuKey = 'providers' | 'relays' | 'general';

interface MenuItem {
  key: MenuKey;
  label: string;
  icon: typeof Key;
  desc: string;
}

const MENU_ITEMS: MenuItem[] = [
  { key: 'providers', label: '模型供应商', icon: Key, desc: '配置 API Key' },
  { key: 'relays', label: '中转站', icon: Server, desc: '自定义 API 服务' },
  { key: 'general', label: '通用', icon: SettingsIcon, desc: '偏好设置' },
];

export default function SettingsModal({ open, onClose }: SettingsModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const settingsId = useId();
  const close = useCallback(() => onClose(), [onClose]);
  useDialogFocus(open, panelRef, close);
  const { preference, setThemePreference } = useTheme();
  const [notice, setNotice] = useState('');
  const [relayError, setRelayError] = useState('');
  const [activeMenu, setActiveMenu] = useState<MenuKey>('providers');
  const [apiKeys, setApiKeys] = useState<Record<string, string>>({});
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [relays, setRelays] = useState<RelayConfig[]>([]);
  const [relayKeys, setRelayKeys] = useState<Record<string, string>>({});
  const [showRelayKeys, setShowRelayKeys] = useState<Record<string, boolean>>({});

  // 中转站编辑
  const [showRelayForm, setShowRelayForm] = useState(false);
  const [editingRelayId, setEditingRelayId] = useState<string | null>(null);
  const [relayName, setRelayName] = useState('');
  const [relayBaseUrl, setRelayBaseUrl] = useState('');
  const [relayApiKey, setRelayApiKeyState] = useState('');
  const [relayModels, setRelayModels] = useState<string[]>([]);
  const [availableRelayModels, setAvailableRelayModels] = useState<string[]>([]);
  const [customRelayModel, setCustomRelayModel] = useState('');
  const [fetchingRelayModels, setFetchingRelayModels] = useState(false);
  const [testingRelay, setTestingRelay] = useState(false);
  const [relayConnectionStatus, setRelayConnectionStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [relayConnectionMessage, setRelayConnectionMessage] = useState('');

  useEffect(() => {
    if (open) {
      setNotice('');
      setRelayError('');
      // 加载 API Keys
      const keys: Record<string, string> = {};
      getProviderConfigs().forEach((p) => {
        keys[p.id] = getProviderApiKey(p.id);
      });
      setApiKeys(keys);
      setShowKeys({});

      // 加载中转站
      setRelays([...llm.relays]);
      const rKeys: Record<string, string> = {};
      llm.relays.forEach((r) => {
        rKeys[r.id] = getRelayApiKey(r.id);
      });
      setRelayKeys(rKeys);
      setShowRelayKeys({});

      // 重置表单
      setShowRelayForm(false);
      setRelayName('');
      setRelayBaseUrl('');
      setRelayApiKeyState('');
      setRelayModels([]);
      setAvailableRelayModels([]);
      setCustomRelayModel('');
      setEditingRelayId(null);
      setFetchingRelayModels(false);
      setTestingRelay(false);
      setRelayConnectionStatus('idle');
      setRelayConnectionMessage('');
    }
  }, [open]);

  if (!open) return null;

  const handleSaveKey = (providerId: string) => {
    setProviderApiKey(providerId, apiKeys[providerId] ?? '');
    setNotice('API Key 已保存在此设备。');
  };

  const resetRelayForm = () => {
    setShowRelayForm(false);
    setEditingRelayId(null);
    setRelayName('');
    setRelayBaseUrl('');
    setRelayApiKeyState('');
    setRelayModels([]);
    setAvailableRelayModels([]);
    setCustomRelayModel('');
    setRelayError('');
    setRelayConnectionStatus('idle');
    setRelayConnectionMessage('');
  };

  const handleEditRelay = (relay: RelayConfig) => {
    setEditingRelayId(relay.id);
    setRelayName(relay.name);
    setRelayBaseUrl(relay.baseUrl);
    setRelayApiKeyState('');
    setRelayModels([...relay.models]);
    setAvailableRelayModels([...relay.models]);
    setCustomRelayModel('');
    setRelayError('');
    setRelayConnectionStatus('idle');
    setRelayConnectionMessage('');
    setShowRelayForm(true);
  };

  const readRelayModels = async () => {
    const apiKey = relayApiKey.trim() || (editingRelayId ? getRelayApiKey(editingRelayId) : '');
    const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
    if (isTauri) {
      const result = await fetchRelayModelsDetailed(relayBaseUrl, apiKey, (endpoint, key) =>
        invoke<RelayModelsHttpResponse>('fetch_relay_models', { endpoint, apiKey: key }),
      );
      return result;
    }
    return { models: await fetchRelayModels(relayBaseUrl, apiKey) };
  };

  const handleFetchRelayModels = async () => {
    setFetchingRelayModels(true);
    setRelayError('');
    setRelayConnectionStatus('idle');
    setRelayConnectionMessage('');
    try {
      const result = await readRelayModels();
      const models = result.models;
      if (models.length === 0) {
        setRelayError('已连接，但中转站没有返回可用模型。也可以手动添加模型 ID。');
        return;
      }
      setAvailableRelayModels((current) => [...new Set([...current, ...models])]);
      setRelayModels((current) => [...new Set([...current, ...models])]);
    } catch (error) {
      setRelayError(error instanceof Error ? error.message : '读取模型失败，请检查中转站配置。');
    } finally {
      setFetchingRelayModels(false);
    }
  };

  const handleTestRelay = async () => {
    setTestingRelay(true);
    setRelayError('');
    setRelayConnectionStatus('idle');
    setRelayConnectionMessage('正在测试模型接口…');
    try {
      const result = await readRelayModels();
      setRelayConnectionStatus('success');
      setRelayConnectionMessage(result.models.length > 0
        ? `连接成功 · 已发现 ${result.models.length} 个模型`
        : '连接成功 · 接口可用，但暂未返回模型');
    } catch (error) {
      setRelayConnectionStatus('error');
      setRelayConnectionMessage(error instanceof Error ? error.message : '连接测试失败。');
    } finally {
      setTestingRelay(false);
    }
  };

  const handleToggleRelayModel = (model: string) => {
    setRelayModels((current) => current.includes(model)
      ? current.filter((item) => item !== model)
      : [...current, model]);
  };

  const handleAddRelayModel = () => {
    const model = customRelayModel.trim();
    if (!model) return;
    setAvailableRelayModels((current) => current.includes(model) ? current : [...current, model]);
    setRelayModels((current) => current.includes(model) ? current : [...current, model]);
    setCustomRelayModel('');
  };

  const handleSaveRelay = () => {
    if (!relayName.trim() || !relayBaseUrl.trim()) return;
    try {
      const url = new URL(relayBaseUrl.trim());
      if (!['https:', 'http:'].includes(url.protocol)) throw new Error('protocol');
    } catch {
      setRelayError('请输入以 https:// 或 http:// 开头的有效地址。');
      return;
    }
    setRelayError('');
    const id = editingRelayId ?? `relay-${Date.now()}`;
    const newRelay: RelayConfig = {
      id,
      name: relayName.trim(),
      baseUrl: relayBaseUrl.trim().replace(/\/$/, ''),
      apiKey: '',
      models: relayModels,
    };
    if (editingRelayId) llm.updateRelay(newRelay);
    else llm.addRelay(newRelay);
    setRelays([...llm.relays]);
    if (relayApiKey.trim()) {
      setRelayApiKey(id, relayApiKey.trim());
      setRelayKeys((prev) => ({ ...prev, [id]: relayApiKey.trim() }));
    }
    resetRelayForm();
    setNotice(editingRelayId ? '中转站已更新。' : '中转站已添加。');
  };

  const handleDeleteRelay = (id: string) => {
    llm.removeRelay(id);
    setRelays([...llm.relays]);
  };

  const handleSaveRelayKey = (relayId: string) => {
    setRelayApiKey(relayId, relayKeys[relayId] ?? '');
    setNotice('中转站密钥已保存在此设备。');
  };

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const currentIndex = MENU_ITEMS.findIndex((item) => item.key === activeMenu);
    const nextIndex = event.key === 'ArrowDown' || event.key === 'ArrowRight'
      ? (currentIndex + 1) % MENU_ITEMS.length
      : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
        ? (currentIndex - 1 + MENU_ITEMS.length) % MENU_ITEMS.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? MENU_ITEMS.length - 1 : -1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const nextItem = MENU_ITEMS[nextIndex];
    setActiveMenu(nextItem.key);
    panelRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus();
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="设置"
      className="app-dialog-backdrop settings-dialog"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={panelRef} tabIndex={-1} className="settings-dialog__panel">
        {/* ─── Left Sidebar ─── */}
        <div className="settings-dialog__sidebar">
          <div className="settings-dialog__brand">
            <p>工作空间</p>
            <h2>设置</h2>
          </div>
          <nav className="settings-dialog__nav" role="tablist" aria-label="设置分类" aria-orientation="vertical">
            {MENU_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeMenu === item.key;
              return (
                <button
                  key={item.key}
                  id={`${settingsId}-${item.key}`}
                  type="button"
                  onClick={() => setActiveMenu(item.key)}
                  onKeyDown={handleMenuKeyDown}
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`${settingsId}-panel`}
                  tabIndex={isActive ? 0 : -1}
                  className="settings-dialog__tab"
                >
                  <Icon className="settings-dialog__tab-icon" />
                  <div className="settings-dialog__tab-copy">
                    <span className="text-sm font-medium">{item.label}</span>
                    <span className="text-[11px] text-muted-foreground truncate">{item.desc}</span>
                  </div>
                </button>
              );
            })}
          </nav>
        </div>

        {/* ─── Right Content ─── */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Header */}
          <div className="settings-dialog__topbar">
            <div><h3>
              {MENU_ITEMS.find((m) => m.key === activeMenu)?.label}
            </h3></div>
            <button
              type="button"
              onClick={onClose}
              className="ui-icon-button"
              aria-label="关闭"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Content */}
          <div id={`${settingsId}-panel`} role="tabpanel" aria-labelledby={`${settingsId}-${activeMenu}`} className="settings-dialog__content">
            {notice && <p role="status" className="settings-dialog__notice">{notice}</p>}
            {activeMenu === 'providers' && (
              <div className="flex flex-col gap-4">
                <p className="text-sm text-muted-foreground">
                  密钥保存在此设备。发起模型请求时，会发送给你选定的服务商。
                </p>
                {getProviderConfigs().map((provider) => (
                  <div key={provider.id} className="settings-dialog__section">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-foreground">{provider.name}</span>
                        <span className="text-xs text-muted-foreground">
                          ({provider.models.length} models)
                        </span>
                      </div>
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground bg-secondary px-1.5 py-0.5 rounded">
                        {provider.type}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <input
                          aria-label={`${provider.name} API Key`}
                          autoComplete="off"
                          type={showKeys[provider.id] ? 'text' : 'password'}
                          value={apiKeys[provider.id] ?? ''}
                          onChange={(e) =>
                            setApiKeys((prev) => ({
                              ...prev,
                              [provider.id]: e.target.value,
                            }))
                          }
                          placeholder={`输入 ${provider.name} API Key`}
                          className="ui-input pr-10"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setShowKeys((prev) => ({
                              ...prev,
                              [provider.id]: !prev[provider.id],
                            }))
                          }
                          className="absolute right-1 top-1/2 -translate-y-1/2 ui-icon-button"
                          aria-label={showKeys[provider.id] ? '隐藏' : '显示'}
                        >
                          {showKeys[provider.id] ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSaveKey(provider.id)}
                        disabled={apiKeys[provider.id] === getProviderApiKey(provider.id)}
                        className="ui-button ui-button--primary ui-button--sm"
                      >
                        保存
                      </button>
                    </div>
                    <div className="mt-2 text-[11px] text-muted-foreground font-mono truncate">
                      {provider.baseUrl}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {activeMenu === 'relays' && (
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-muted-foreground">
                    自定义中转站（OpenAI-compatible API）。支持任何兼容 Chat Completions 接口的服务。
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      if (showRelayForm) resetRelayForm();
                      else { resetRelayForm(); setShowRelayForm(true); }
                    }}
                    className="ui-button ui-button--secondary ui-button--sm"
                  >
                    <Plus className="w-3 h-3" />
                    {showRelayForm ? '取消编辑' : '新增'}
                  </button>
                </div>

                {showRelayForm && (
                  <div className="settings-dialog__relay-form">
                    <div className="settings-dialog__relay-form-heading"><strong>{editingRelayId ? '编辑中转站' : '新增中转站'}</strong><span>配置服务地址与可用模型</span></div>
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="relay-name" className="text-caption font-medium text-foreground">名称</label>
                      <input
                        type="text"
                        id="relay-name"
                        value={relayName}
                        onChange={(e) => setRelayName(e.target.value)}
                        placeholder="例如：我的私有部署"
                        className="ui-input"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="relay-url" className="text-caption font-medium text-foreground">Base URL</label>
                      <input
                        type="text"
                        id="relay-url"
                        value={relayBaseUrl}
                        onChange={(e) => setRelayBaseUrl(e.target.value)}
                        placeholder="https://your-server.com/v1"
                        className="ui-input font-mono"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="relay-key" className="text-caption font-medium text-foreground">API Key（可选）</label>
                      <input
                        type="password"
                        id="relay-key"
                        value={relayApiKey}
                        onChange={(e) => setRelayApiKeyState(e.target.value)}
                        placeholder="输入 API Key"
                        className="ui-input"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <div className="settings-dialog__model-label"><span className="text-caption font-medium text-foreground">可用模型</span><div className="flex items-center gap-2"><button type="button" className="ui-button ui-button--ghost ui-button--sm" onClick={() => void handleTestRelay()} disabled={testingRelay || fetchingRelayModels || !relayBaseUrl.trim()}>{testingRelay ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Server size={14} aria-hidden />}{testingRelay ? '测试中…' : '测试连接'}</button><button type="button" className="ui-button ui-button--secondary ui-button--sm" onClick={() => void handleFetchRelayModels()} disabled={fetchingRelayModels || testingRelay || !relayBaseUrl.trim()}>{fetchingRelayModels ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Plus size={14} aria-hidden />}{fetchingRelayModels ? '正在读取…' : '获取模型'}</button></div></div>
                      <p className="settings-dialog__model-hint">获取服务端模型列表，也可以手动添加模型 ID。</p>
                      {relayConnectionMessage && <p role={relayConnectionStatus === 'error' ? 'alert' : 'status'} className={`settings-dialog__connection-status settings-dialog__connection-status--${relayConnectionStatus}`}>{relayConnectionMessage}</p>}
                      {availableRelayModels.length > 0 && <div className="settings-dialog__model-options" role="group" aria-label="选择可用模型">{availableRelayModels.map((model) => { const selected = relayModels.includes(model); return <button key={model} type="button" className="settings-dialog__model-option" aria-pressed={selected} onClick={() => handleToggleRelayModel(model)}><span>{selected && <Check size={12} aria-hidden />}</span>{model}</button>; })}</div>}
                      <div className="settings-dialog__model-manual"><label htmlFor="relay-model-manual" className="sr-only">手动输入模型 ID</label><input type="text" id="relay-model-manual" value={customRelayModel} onChange={(event) => setCustomRelayModel(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); handleAddRelayModel(); } }} placeholder="手动输入模型 ID" className="ui-input font-mono" /><button type="button" className="ui-button ui-button--secondary ui-button--sm" onClick={handleAddRelayModel} disabled={!customRelayModel.trim()}>添加</button></div>
                      <span className="settings-dialog__model-count">已选 {relayModels.length} 个模型</span>
                    </div>
                    {relayError && <p role="alert" className="text-caption text-destructive">{relayError}</p>}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={resetRelayForm}
                        className="ui-button ui-button--ghost ui-button--sm"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveRelay}
                        disabled={!relayName.trim() || !relayBaseUrl.trim()}
                        className="ui-button ui-button--primary ui-button--sm"
                      >
                        {editingRelayId ? '保存修改' : '添加中转站'}
                      </button>
                    </div>
                  </div>
                )}

                {relays.length === 0 ? (
                  <div className="text-center py-8 text-sm text-muted-foreground">
                    暂无中转站，点击「新增」添加自定义 API 服务
                  </div>
                ) : (
                  relays.map((relay) => (
                    <div key={relay.id} className="settings-dialog__section">
                      <div className="flex items-center justify-between mb-3">
                        <div>
                          <span className="text-sm font-medium text-foreground">{relay.name}</span>
                          <div className="text-[11px] text-muted-foreground font-mono truncate max-w-[400px]">
                            {relay.baseUrl}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleEditRelay(relay)}
                          className="ui-icon-button"
                          aria-label={`编辑中转站：${relay.name}`}
                          title="编辑中转站"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRelay(relay.id)}
                          className="ui-icon-button hover:text-destructive"
                          aria-label="删除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {relay.models.length > 0 && (
                        <div className="settings-dialog__relay-models">
                          {relay.models.map((m) => (
                            <span
                              key={m}
                              className="text-[10px] px-1.5 py-0.5 rounded bg-secondary text-secondary-foreground font-mono"
                            >
                              {m}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="flex gap-2">
                        <div className="relative flex-1">
                          <input
                            aria-label={`${relay.name} API Key`}
                            autoComplete="off"
                            type={showRelayKeys[relay.id] ? 'text' : 'password'}
                            value={relayKeys[relay.id] ?? ''}
                            onChange={(e) =>
                              setRelayKeys((prev) => ({
                                ...prev,
                                [relay.id]: e.target.value,
                              }))
                            }
                            placeholder="输入 API Key"
                            className="ui-input pr-10"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setShowRelayKeys((prev) => ({
                                ...prev,
                                [relay.id]: !prev[relay.id],
                              }))
                            }
                            aria-label={showRelayKeys[relay.id] ? "隐藏密钥" : "显示密钥"}
                            className="absolute right-1 top-1/2 -translate-y-1/2 ui-icon-button"
                          >
                            {showRelayKeys[relay.id] ? (
                              <EyeOff className="w-3 h-3" />
                            ) : (
                              <Eye className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleSaveRelayKey(relay.id)}
                          disabled={relayKeys[relay.id] === getRelayApiKey(relay.id)}
                          className="ui-button ui-button--primary ui-button--sm"
                        >
                          保存
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {activeMenu === 'general' && (
              <div className="flex flex-col gap-4">
                <p className="text-sm text-muted-foreground">
                  让工作环境适合你的使用习惯。
                </p>
                <div className="settings-dialog__section">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-sm font-medium text-foreground">语言</span>
                      <p className="text-xs text-muted-foreground">界面显示语言</p>
                    </div>
                    <span className="text-sm text-muted-foreground">简体中文</span>
                  </div>
                </div>
                <div className="settings-dialog__section">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-sm font-medium text-foreground">主题</span>
                      <p className="text-xs text-muted-foreground">界面配色方案</p>
                    </div>
                    <select aria-label="界面配色方案" value={preference} onChange={(event) => setThemePreference(event.target.value as 'dark' | 'light' | 'system')} className="ui-select settings-dialog__theme-select">
                      <option value="dark">深色石墨</option><option value="light">浅色工作台</option><option value="system">跟随系统</option>
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
