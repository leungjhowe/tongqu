import Anthropic from '@anthropic-ai/sdk';
import { getProviderConfigs } from './config';

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LLMRequest {
  model: string;
  messages: LLMMessage[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface LLMResponse {
  content: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  raw?: unknown;
}

// ─── 模型能力 ───
export type ModelCapability = 'text' | 'image' | 'video' | 'audio';

// ─── 系统内置模型注册表 ───
export interface ModelDefinition {
  id: string;
  name: string;
  capabilities: ModelCapability[];
}

export interface ProviderDefinition {
  id: string;
  name: string;
  type: 'claude' | 'openai-compatible' | 'google';
  baseUrl: string;
  models: ModelDefinition[];
}

// 节点类型 → 需要的能力
const NODE_CAPABILITIES: Record<string, ModelCapability[]> = {
  text: ['text'],
  image: ['text', 'image'],
  video: ['text', 'video'],
  audio: ['text', 'audio'],
  data: ['text'],
  transform: ['text'],
  output: ['text'],
};

// ─── 用户自定义中转站 ───
export interface RelayConfig {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  models: string[]; // 用户自定义模型 ID 列表
}

const RELAY_STORAGE_KEY = 'tps-ai-relays';
const ACTIVE_MODEL_KEY = 'tps-ai-active-model';
const PROVIDER_API_KEYS_KEY = 'tps-ai-provider-api-keys';
const PROVIDER_API_KEY_TTL_KEY = 'tps-ai-provider-api-key-ttl';
const RELAY_API_KEYS_KEY = 'tps-ai-relay-api-keys';

// ─── 供应商 API Key 存储 ───

export function getProviderApiKeys(): Record<string, string> {
  try {
    const raw = localStorage.getItem(PROVIDER_API_KEYS_KEY);
    if (raw) return JSON.parse(raw) as Record<string, string>;
  } catch {
    // ignore
  }
  return {};
}

export function getProviderApiKey(providerId: string): string {
  return getProviderApiKeys()[providerId] ?? '';
}

export function setProviderApiKey(providerId: string, apiKey: string): void {
  const keys = getProviderApiKeys();
  keys[providerId] = apiKey;
  try {
    localStorage.setItem(PROVIDER_API_KEYS_KEY, JSON.stringify(keys));
  } catch {
    // ignore
  }
}

// ─── API Key 有效期（TTL）存储 ───

interface KeyTtlInfo {
  expiresAt: number | null; // null = 从不过期
}

export function getProviderKeyTtls(): Record<string, KeyTtlInfo> {
  try {
    const raw = localStorage.getItem(PROVIDER_API_KEY_TTL_KEY);
    if (raw) return JSON.parse(raw) as Record<string, KeyTtlInfo>;
  } catch {
    // ignore
  }
  return {};
}

export function setProviderKeyTtl(providerId: string, ttlHours: number): void {
  const ttls = getProviderKeyTtls();
  const expiresAt = ttlHours === 0 ? null : Date.now() + ttlHours * 3600 * 1000;
  ttls[providerId] = { expiresAt };
  try {
    localStorage.setItem(PROVIDER_API_KEY_TTL_KEY, JSON.stringify(ttls));
  } catch {
    // ignore
  }
}

// ─── 检查 API Key 是否有效（有 key 且未过期） ───

export interface KeyStatus {
  hasKey: boolean;
  expired: boolean;
  expiresAt: number | null;
}

export function getProviderKeyStatus(providerId: string): KeyStatus {
  const key = getProviderApiKey(providerId);
  const hasKey = !!key;
  const ttls = getProviderKeyTtls();
  const ttlInfo = ttls[providerId];
  const expiresAt = ttlInfo?.expiresAt ?? null;
  // 有 key 但未设置 ttl 视为永不过期；有 ttl 且过期则 expired=true
  const expired = hasKey && expiresAt !== null && Date.now() > expiresAt;
  return { hasKey, expired, expiresAt };
}

// ─── 中转站 API Key 存储（单独存储避免 RelayConfig 序列化泄露） ───

export function getRelayApiKeys(): Record<string, string> {
  try {
    const raw = localStorage.getItem(RELAY_API_KEYS_KEY);
    if (raw) return JSON.parse(raw) as Record<string, string>;
  } catch {
    // ignore
  }
  return {};
}

export function getRelayApiKey(relayId: string): string {
  return getRelayApiKeys()[relayId] ?? '';
}

export function setRelayApiKey(relayId: string, apiKey: string): void {
  const keys = getRelayApiKeys();
  keys[relayId] = apiKey;
  try {
    localStorage.setItem(RELAY_API_KEYS_KEY, JSON.stringify(keys));
  } catch {
    // ignore
  }
}

// ─── 获取节点所需能力 ───
export function getNodeCapabilities(nodeType: string): ModelCapability[] {
  return NODE_CAPABILITIES[nodeType] ?? ['text'];
}

// ─── 根据能力过滤模型 ───
export function filterModelsByCapability(
  provider: ProviderDefinition,
  capabilities: ModelCapability[]
): ModelDefinition[] {
  return provider.models.filter((m) =>
    capabilities.every((c) => m.capabilities.includes(c))
  );
}

// ─── 存储 ───

export function getRelays(): RelayConfig[] {
  try {
    const raw = localStorage.getItem(RELAY_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as RelayConfig[];
  } catch {
    // ignore
  }
  return [];
}

export function storeRelays(relays: RelayConfig[]): void {
  try {
    localStorage.setItem(RELAY_STORAGE_KEY, JSON.stringify(relays));
  } catch {
    // ignore
  }
}

export interface ActiveModel {
  providerId: string;
  modelId: string;
  relayId?: string; // 如果是中转站
}

export function getActiveModel(): ActiveModel {
  try {
    const raw = localStorage.getItem(ACTIVE_MODEL_KEY);
    if (raw) return JSON.parse(raw) as ActiveModel;
  } catch {
    // ignore
  }
  return { providerId: 'openai', modelId: 'gpt-4o' };
}

export function setActiveModel(model: ActiveModel): void {
  try {
    localStorage.setItem(ACTIVE_MODEL_KEY, JSON.stringify(model));
  } catch {
    // ignore
  }
}

// ─── Claude Provider（已有） ───

export class ClaudeProvider {
  private client: Anthropic | null = null;

  constructor(private apiKey: string) {}

  private getClient(): Anthropic {
    if (!this.client) {
      this.client = new Anthropic({
        apiKey: this.apiKey,
        dangerouslyAllowBrowser: true,
      });
    }
    return this.client;
  }

  async complete(req: LLMRequest): Promise<LLMResponse> {
    const client = this.getClient();
    const systemMsg = req.messages.find((m) => m.role === 'system');
    const nonSystemMessages = req.messages.filter((m) => m.role !== 'system');

    const msg = await client.messages.create({
      model: req.model,
      max_tokens: req.maxTokens ?? 4096,
      system: systemMsg?.content,
      messages: nonSystemMessages.map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      })),
      temperature: req.temperature ?? 0.7,
    });

    const content = msg.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as { text: string }).text)
      .join('\n');

    return {
      content,
      usage: {
        promptTokens: msg.usage?.input_tokens,
        completionTokens: msg.usage?.output_tokens,
        totalTokens: (msg.usage?.input_tokens ?? 0) + (msg.usage?.output_tokens ?? 0),
      },
      raw: msg,
    };
  }
}

// ─── OpenAI-compatible Provider ───

export interface ImageGenRequest {
  prompt: string;
  size?: string;
  model?: string;
  signal?: AbortSignal;
  /** 参考图（图生图）— data URL 或 http URL */
  image?: string;
}

export interface ImageGenResponse {
  imageDataUrl: string | null;
  imageUrl: string | null;
  raw?: unknown;
}

export class OpenAICompatibleProvider {
  constructor(
    private config: { baseUrl: string; apiKey: string; model: string },
  ) {}

  async complete(req: LLMRequest): Promise<LLMResponse> {
    const res = await fetch(`${this.config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.config.apiKey}`,
      },
      body: JSON.stringify({
        model: req.model || this.config.model,
        messages: req.messages,
        temperature: req.temperature ?? 0.7,
        max_tokens: req.maxTokens ?? 4096,
      }),
      signal: req.signal,
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`API error ${res.status}: ${err}`);
    }

    const data: any = await res.json();
    return {
      content: data.choices?.[0]?.message?.content ?? '',
      usage: data.usage,
      raw: data,
    };
  }

  /** 图片生成 — 走 /images/generations 端点 */
  async generateImage(req: ImageGenRequest): Promise<ImageGenResponse> {
    const body: Record<string, unknown> = {
      model: req.model || this.config.model,
      prompt: req.prompt,
      size: req.size ?? '1024x1024',
      response_format: 'b64_json',
      watermark: false,
    };
    // 参考图 — 豆包 Seedream 支持图生图
    if (req.image) {
      body.image = req.image;
    }
    const res = await fetch(`${this.config.baseUrl}/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.config.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: req.signal,
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`图片生成 API error ${res.status}: ${err}`);
    }

    const data: any = await res.json();
    const item = data.data?.[0];
    if (!item) return { imageDataUrl: null, imageUrl: null, raw: data };

    if (item.b64_json) {
      return {
        imageDataUrl: `data:image/png;base64,${item.b64_json}`,
        imageUrl: item.url ?? null,
        raw: data,
      };
    }
    return { imageDataUrl: null, imageUrl: item.url ?? null, raw: data };
  }
}

// ─── LLM Service（路由层） ───

export class LLMService {
  relays: RelayConfig[];

  constructor() {
    this.relays = getRelays();
  }

  getActiveModel(): ActiveModel {
    return getActiveModel();
  }

  setActiveModel(model: ActiveModel): void {
    setActiveModel(model);
  }

  // 获取当前选中的模型定义
  getCurrentModel(): { provider: ProviderDefinition; model: ModelDefinition } | null {
    const active = this.getActiveModel();
    // 先查系统供应商
    const provider = getProviderConfigs().find((p) => p.id === active.providerId);
    if (provider) {
      const model = provider.models.find((m) => m.id === active.modelId);
      if (model) return { provider, model };
    }
    return null;
  }

  // 获取当前选中模型的显示名称（含中转站）
  getCurrentModelLabel(): string {
    const active = this.getActiveModel();
    // 中转站
    if (active.relayId) {
      const relay = this.getRelay(active.relayId);
      if (relay) {
        const firstModel = relay.models[0] ?? '未配置';
        return `${relay.name} · ${firstModel}`;
      }
    }
    // 系统供应商
    const provider = getProviderConfigs().find((p) => p.id === active.providerId);
    if (provider) {
      const model = provider.models.find((m) => m.id === active.modelId);
      if (model) return model.name;
    }
    return '选择模型';
  }

  // 获取中转站
  getRelay(relayId: string): RelayConfig | null {
    return this.relays.find((r) => r.id === relayId) ?? null;
  }

  addRelay(config: RelayConfig): void {
    this.relays.push(config);
    storeRelays(this.relays);
  }

  removeRelay(id: string): void {
    this.relays = this.relays.filter((r) => r.id !== id);
    storeRelays(this.relays);
  }

  async complete(req: LLMRequest): Promise<LLMResponse> {
    const active = this.getActiveModel();

    // 中转站
    if (active.relayId) {
      const relay = this.getRelay(active.relayId);
      if (!relay) throw new Error(`Unknown relay: ${active.relayId}`);
      return new OpenAICompatibleProvider({
        baseUrl: relay.baseUrl,
        apiKey: getRelayApiKey(relay.id),
        model: active.modelId,
      }).complete(req);
    }

    const provider = getProviderConfigs().find((p) => p.id === active.providerId);
    if (!provider) throw new Error(`Unknown provider: ${active.providerId}`);

    const apiKey = getProviderApiKey(provider.id);

    if (provider.type === 'claude') {
      return new ClaudeProvider(apiKey).complete(req);
    }
    // Google / OpenAI-compatible — 统一走 fetch
    return new OpenAICompatibleProvider({
      baseUrl: provider.baseUrl,
      apiKey,
      model: active.modelId,
    }).complete(req);
  }

  /** 图片生成（文生图） */
  async generateImage(req: ImageGenRequest): Promise<ImageGenResponse> {
    const active = this.getActiveModel();

    // 中转站
    if (active.relayId) {
      const relay = this.getRelay(active.relayId);
      if (!relay) throw new Error(`Unknown relay: ${active.relayId}`);
      return new OpenAICompatibleProvider({
        baseUrl: relay.baseUrl,
        apiKey: getRelayApiKey(relay.id),
        model: active.modelId,
      }).generateImage(req);
    }

    const provider = getProviderConfigs().find((p) => p.id === active.providerId);
    if (!provider) throw new Error(`Unknown provider: ${active.providerId}`);

    const apiKey = getProviderApiKey(provider.id);

    return new OpenAICompatibleProvider({
      baseUrl: provider.baseUrl,
      apiKey,
      model: active.modelId,
    }).generateImage(req);
  }
}

