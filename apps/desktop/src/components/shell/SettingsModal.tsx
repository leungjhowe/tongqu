import { useEffect, useState } from 'react';
import {
  llm,
  getProviderConfigs,
  getProviderApiKey,
  setProviderApiKey,
  getRelayApiKey,
  setRelayApiKey,
  type RelayConfig,
} from '@tongqu/ai-core';
import {
  X,
  Plus,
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
  const [activeMenu, setActiveMenu] = useState<MenuKey>('providers');
  const [apiKeys, setApiKeys] = useState<Record<string, string>>({});
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({});
  const [relays, setRelays] = useState<RelayConfig[]>([]);
  const [relayKeys, setRelayKeys] = useState<Record<string, string>>({});
  const [showRelayKeys, setShowRelayKeys] = useState<Record<string, boolean>>({});

  // 中转站编辑
  const [showRelayForm, setShowRelayForm] = useState(false);
  const [relayName, setRelayName] = useState('');
  const [relayBaseUrl, setRelayBaseUrl] = useState('');
  const [relayApiKey, setRelayApiKeyState] = useState('');
  const [relayModels, setRelayModels] = useState('');

  useEffect(() => {
    if (open) {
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
      setRelayModels('');
    }
  }, [open]);

  if (!open) return null;

  const handleSaveKey = (providerId: string) => {
    setProviderApiKey(providerId, apiKeys[providerId] ?? '');
  };

  const handleAddRelay = () => {
    if (!relayName.trim() || !relayBaseUrl.trim()) return;
    const id = `relay-${Date.now()}`;
    const newRelay: RelayConfig = {
      id,
      name: relayName.trim(),
      baseUrl: relayBaseUrl.trim().replace(/\/$/, ''),
      apiKey: '',
      models: relayModels
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean),
    };
    llm.addRelay(newRelay);
    setRelays([...llm.relays]);
    if (relayApiKey.trim()) {
      setRelayApiKey(id, relayApiKey.trim());
      setRelayKeys((prev) => ({ ...prev, [id]: relayApiKey.trim() }));
    }
    setShowRelayForm(false);
    setRelayName('');
    setRelayBaseUrl('');
    setRelayApiKeyState('');
    setRelayModels('');
  };

  const handleDeleteRelay = (id: string) => {
    llm.removeRelay(id);
    setRelays([...llm.relays]);
  };

  const handleSaveRelayKey = (relayId: string) => {
    setRelayApiKey(relayId, relayKeys[relayId] ?? '');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="设置"
      className="fixed inset-0 z-modal flex items-center justify-center bg-background/70 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[85vh] flex rounded-xl border border-border bg-card shadow-elevation-3 overflow-hidden">
        {/* ─── Left Sidebar ─── */}
        <div className="w-56 shrink-0 border-r border-border bg-secondary/30 flex flex-col">
          <div className="px-4 py-4 border-b border-border">
            <h2 className="text-display-md text-foreground">设置</h2>
          </div>
          <nav className="flex-1 py-2 px-2 flex flex-col gap-0.5">
            {MENU_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeMenu === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveMenu(item.key)}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${
                    isActive
                      ? 'bg-primary/10 text-foreground'
                      : 'text-muted-foreground hover:bg-secondary hover:text-foreground'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-primary' : ''}`} />
                  <div className="flex flex-col min-w-0">
                    <span className="text-sm font-medium">{item.label}</span>
                    <span className="text-[11px] text-muted-foreground/60 truncate">{item.desc}</span>
                  </div>
                </button>
              );
            })}
          </nav>
        </div>

        {/* ─── Right Content ─── */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-3 border-b border-border shrink-0">
            <h3 className="text-body-lg font-medium text-foreground">
              {MENU_ITEMS.find((m) => m.key === activeMenu)?.label}
            </h3>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
              aria-label="关闭"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-5">
            {activeMenu === 'providers' && (
              <div className="flex flex-col gap-4">
                <p className="text-sm text-muted-foreground">
                  配置各模型供应商的 API Key。密钥仅保存在本地浏览器，不会上传至任何服务器。
                </p>
                {getProviderConfigs().map((provider) => (
                  <div key={provider.id} className="rounded-lg border border-border p-4">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-primary" />
                        <span className="text-sm font-medium text-foreground">{provider.name}</span>
                        <span className="text-xs text-muted-foreground/50">
                          ({provider.models.length} models)
                        </span>
                      </div>
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground/50 bg-secondary px-1.5 py-0.5 rounded">
                        {provider.type}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <input
                          type={showKeys[provider.id] ? 'text' : 'password'}
                          value={apiKeys[provider.id] ?? ''}
                          onChange={(e) =>
                            setApiKeys((prev) => ({
                              ...prev,
                              [provider.id]: e.target.value,
                            }))
                          }
                          placeholder={`输入 ${provider.name} API Key`}
                          className="w-full h-9 px-3 pr-9 rounded-md border border-border bg-background text-sm text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-primary"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setShowKeys((prev) => ({
                              ...prev,
                              [provider.id]: !prev[provider.id],
                            }))
                          }
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground/50 hover:text-muted-foreground"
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
                        className="px-3 h-9 rounded-md text-xs font-medium bg-primary text-primary-foreground hover:bg-primary-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        保存
                      </button>
                    </div>
                    <div className="mt-2 text-[11px] text-muted-foreground/50 font-mono truncate">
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
                    onClick={() => setShowRelayForm((v) => !v)}
                    className="flex items-center gap-1 px-2.5 h-8 rounded-md text-xs font-medium bg-secondary text-secondary-foreground hover:bg-secondary/80 border border-border transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    新增
                  </button>
                </div>

                {showRelayForm && (
                  <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 flex flex-col gap-3">
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-muted-foreground">名称</label>
                      <input
                        type="text"
                        value={relayName}
                        onChange={(e) => setRelayName(e.target.value)}
                        placeholder="例如：我的私有部署"
                        className="w-full h-9 px-3 rounded-md border border-border bg-background text-sm text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-primary"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-muted-foreground">Base URL</label>
                      <input
                        type="text"
                        value={relayBaseUrl}
                        onChange={(e) => setRelayBaseUrl(e.target.value)}
                        placeholder="https://your-server.com/v1"
                        className="w-full h-9 px-3 rounded-md border border-border bg-background text-sm text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-primary font-mono"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-muted-foreground">API Key（可选）</label>
                      <input
                        type="password"
                        value={relayApiKey}
                        onChange={(e) => setRelayApiKeyState(e.target.value)}
                        placeholder="输入 API Key"
                        className="w-full h-9 px-3 rounded-md border border-border bg-background text-sm text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-primary"
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <label className="text-xs font-medium text-muted-foreground">模型 ID（逗号分隔）</label>
                      <input
                        type="text"
                        value={relayModels}
                        onChange={(e) => setRelayModels(e.target.value)}
                        placeholder="e.g. gpt-4o, gpt-4o-mini"
                        className="w-full h-9 px-3 rounded-md border border-border bg-background text-sm text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-primary font-mono"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowRelayForm(false)}
                        className="px-3 h-8 rounded-md text-xs text-muted-foreground hover:bg-secondary transition-colors"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={handleAddRelay}
                        disabled={!relayName.trim() || !relayBaseUrl.trim()}
                        className="px-3 h-8 rounded-md text-xs font-medium bg-primary text-primary-foreground hover:bg-primary-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        添加
                      </button>
                    </div>
                  </div>
                )}

                {relays.length === 0 ? (
                  <div className="text-center py-8 text-sm text-muted-foreground/50">
                    暂无中转站，点击「新增」添加自定义 API 服务
                  </div>
                ) : (
                  relays.map((relay) => (
                    <div key={relay.id} className="rounded-lg border border-border p-4">
                      <div className="flex items-center justify-between mb-3">
                        <div>
                          <span className="text-sm font-medium text-foreground">{relay.name}</span>
                          <div className="text-[11px] text-muted-foreground/50 font-mono truncate max-w-[400px]">
                            {relay.baseUrl}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteRelay(relay.id)}
                          className="w-7 h-7 flex items-center justify-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors"
                          aria-label="删除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {relay.models.length > 0 && (
                        <div className="flex flex-wrap gap-1 mb-3">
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
                            type={showRelayKeys[relay.id] ? 'text' : 'password'}
                            value={relayKeys[relay.id] ?? ''}
                            onChange={(e) =>
                              setRelayKeys((prev) => ({
                                ...prev,
                                [relay.id]: e.target.value,
                              }))
                            }
                            placeholder="输入 API Key"
                            className="w-full h-8 px-3 pr-9 rounded-md border border-border bg-background text-xs text-foreground placeholder:text-muted-foreground/50 outline-none focus:border-primary"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setShowRelayKeys((prev) => ({
                                ...prev,
                                [relay.id]: !prev[relay.id],
                              }))
                            }
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground/50 hover:text-muted-foreground"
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
                          className="px-3 h-8 rounded-md text-xs font-medium bg-primary text-primary-foreground hover:bg-primary-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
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
                  通用偏好设置（更多选项即将推出）。
                </p>
                <div className="rounded-lg border border-border p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-sm font-medium text-foreground">语言</span>
                      <p className="text-xs text-muted-foreground/60">界面显示语言</p>
                    </div>
                    <span className="text-sm text-muted-foreground">简体中文</span>
                  </div>
                </div>
                <div className="rounded-lg border border-border p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-sm font-medium text-foreground">主题</span>
                      <p className="text-xs text-muted-foreground/60">界面配色方案</p>
                    </div>
                    <span className="text-sm text-muted-foreground">暗色</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
