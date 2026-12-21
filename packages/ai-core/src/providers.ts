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

export interface RelayChatHttpResponse {
  status: number;
  body: string;
}

export interface RelayChatRequest {
  endpoint: string;
  apiKey: string;
  body: Record<string, unknown>;
  signal?: AbortSignal;
}

export type RelayChatTransport = (request: RelayChatRequest) => Promise<RelayChatHttpResponse>;

let relayChatTransport: RelayChatTransport | undefined;

/** Inject the desktop-native relay transport without coupling ai-core to Tauri. */
export function setRelayChatTransport(transport?: RelayChatTransport): void {
  relayChatTransport = transport;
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

export interface RelayModelsResult {
  models: string[];
  endpoint: string;
  status: number;
}

export interface RelayModelsHttpResponse {
  status: number;
  body: string;
}

export function getRelayModelsEndpoint(baseUrl: string): URL {
  const normalizedBaseUrl = baseUrl.trim().replace(/\/+$/, '');
  if (!normalizedBaseUrl) throw new Error('请先填写中转站 Base URL。');

  let endpoint: URL;
  try {
    endpoint = new URL(normalizedBaseUrl);
  } catch {
    throw new Error('Base URL 无效，请检查地址格式。');
  }
  if (!['http:', 'https:'].includes(endpoint.protocol)) {
    throw new Error('Base URL 必须使用 http 或 https。');
  }
  const path = endpoint.pathname.replace(/\/$/, '');
  if (path.endsWith('/chat/completions')) {
    endpoint.pathname = `${path.slice(0, -'/chat/completions'.length)}/models`;
  } else if (!/(^|\/)models$/.test(path)) {
    endpoint.pathname = `${path}/models`;
  }
  return endpoint;
}

function getBrowserRelayProxyEndpoint(endpoint: URL): URL {
  // The Vite dev shell proxies this request from the same origin. This is only
  // enabled for the local desktop dev port; production Tauri uses its native
  // command instead, and unit tests keep calling the supplied endpoint.
  if (typeof window === 'undefined' || window.location.port !== '1420') return endpoint;
  const proxy = new URL('/__relay_models', window.location.origin);
  proxy.searchParams.set('target', endpoint.toString());
  return proxy;
}

export function parseRelayModelsResponse(
  endpoint: string,
  status: number,
  body: string,
): RelayModelsResult {
  if (status < 200 || status >= 300) {
    if (status === 401 || status === 403) {
      throw new Error(`鉴权失败（HTTP ${status}）。请检查 API Key 是否有效。`);
    }
    if (status === 404 || status === 405) {
      throw new Error(`模型接口不可用（HTTP ${status}）。请确认 Base URL 指向 OpenAI-compatible API，通常应包含 /v1。`);
    }
    throw new Error(`读取模型失败（HTTP ${status}）。请检查 API Key 与中转站地址。`);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body) as unknown;
  } catch {
    throw new Error('中转站返回的模型列表不是有效 JSON。');
  }
  const modelRows = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object'
      ? (payload as { data?: unknown; models?: unknown }).data ?? (payload as { models?: unknown }).models
      : null;
  if (!Array.isArray(modelRows)) {
    throw new Error('模型列表格式不受支持，应返回 OpenAI-compatible 的 data/models 数组。');
  }
  const models = modelRows
    .map((row) => typeof row === 'string' ? row : row && typeof row === 'object' && 'id' in row ? (row as { id?: unknown }).id : null)
    .filter((id): id is string => typeof id === 'string' && !!id.trim())
    .map((id) => id.trim());
  return { models: [...new Set(models)], endpoint, status };
}

/** Fetch model IDs from an OpenAI-compatible relay's `/models` endpoint. */
export async function fetchRelayModelsDetailed(
  baseUrl: string,
  apiKey = '',
  nativeRequest?: (endpoint: string, apiKey: string) => Promise<RelayModelsHttpResponse>,
): Promise<RelayModelsResult> {
  const endpoint = getRelayModelsEndpoint(baseUrl);
  if (nativeRequest) {
    let nativeResponse: RelayModelsHttpResponse | undefined;
    try {
      nativeResponse = await nativeRequest(endpoint.toString(), apiKey.trim());
    } catch (error) {
      const detail = error instanceof Error && error.message ? `（${error.message}）` : '';
      throw new Error(`无法连接模型列表${detail}。请检查中转站地址与网络。`);
    }
    if (!nativeResponse || typeof nativeResponse.status !== 'number' || typeof nativeResponse.body !== 'string') {
      throw new Error('桌面端没有收到中转站响应。请检查网络请求适配器。');
    }
    return parseRelayModelsResponse(endpoint.toString(), nativeResponse.status, nativeResponse.body);
  }
  const requestEndpoint = getBrowserRelayProxyEndpoint(endpoint);

  let response: Response | undefined;
  try {
    response = await fetch(requestEndpoint, {
      headers: apiKey.trim() ? { Authorization: `Bearer ${apiKey.trim()}` } : {},
    });
  } catch (error) {
    const detail = error instanceof Error && error.message ? `（${error.message}）` : '';
    throw new Error(`无法连接模型列表${detail}。请检查地址、网络，或中转站是否允许桌面端跨域访问。`);
  }
  if (!response || typeof response.ok !== 'boolean') {
    throw new Error('桌面端没有收到中转站响应。请检查网络请求适配器或中转站跨域配置。');
  }
  let body: string;
  try {
    body = await response.text();
  } catch {
    throw new Error('无法读取中转站响应内容。');
  }
  return parseRelayModelsResponse(endpoint.toString(), response.status, body);
}

export async function fetchRelayModels(baseUrl: string, apiKey = ''): Promise<string[]> {
  return (await fetchRelayModelsDetailed(baseUrl, apiKey)).models;
}

export interface ActiveModel {
  providerId: string;
  modelId: string;
  relayId?: string; // 如果是中转站
}

/** Build the persisted selection for either a built-in provider or a relay model. */
export function createActiveModelSelection(providerId: string, modelId: string, relays = getRelays()): ActiveModel {
  const relay = relays.find((item) => item.id === providerId);
  return relay
    ? { providerId: 'relay', modelId, relayId: relay.id }
    : { providerId, modelId };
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

function extractResponsesText(data: any, rawBody: string): string | undefined {
  if (typeof data.output_text === 'string') return data.output_text;
  if (Array.isArray(data.output)) {
    const text = data.output
      .flatMap((item: any) => Array.isArray(item?.content) ? item.content : [])
      .filter((item: any) => item?.type === 'output_text')
      .map((item: any) => item?.text)
      .filter((value: unknown): value is string => typeof value === 'string')
      .join('\n');
    if (text) return text;
  }

  // Responses streaming returns one JSON event per `data:` line. Keep the
  // parser tolerant of comments, event names, and a final [DONE] marker.
  const deltas: string[] = [];
  let completedText: string | undefined;
  for (const line of rawBody.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const payload = trimmed.slice('data:'.length).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const event = JSON.parse(payload) as any;
      if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
        deltas.push(event.delta);
      } else if (event.type === 'response.output_text.done' && typeof event.text === 'string') {
        completedText = event.text;
      } else if (event.type === 'response.completed' && typeof event.response?.output_text === 'string') {
        completedText = event.response.output_text;
      }
    } catch {
      // Ignore non-JSON SSE lines; the final error below remains readable.
    }
  }
  // Terminal events contain the complete answer. Prefer one over appending it
  // to deltas, which would duplicate the response; reasoning events are ignored.
  return completedText ?? (deltas.length > 0 ? deltas.join('') : undefined);
}

export class OpenAICompatibleProvider {
  constructor(
    private config: { baseUrl: string; apiKey: string; model: string },
    private transport?: RelayChatTransport,
  ) {}

  async complete(req: LLMRequest): Promise<LLMResponse> {
    const body = {
      model: req.model || this.config.model,
      messages: req.messages,
      temperature: req.temperature ?? 0.7,
      max_tokens: req.maxTokens ?? 4096,
    };
    const baseUrl = this.config.baseUrl.trim().replace(/\/+$/, '');
    const endpoint = /\/chat\/completions$/i.test(baseUrl)
      ? baseUrl
      : `${baseUrl}/chat/completions`;

    const responseEndpoint = /\/responses$/i.test(baseUrl)
      ? baseUrl
      : /\/chat\/completions$/i.test(baseUrl)
        ? `${baseUrl.slice(0, -'/chat/completions'.length)}/responses`
        : `${baseUrl}/responses`;

    const send = async (requestEndpoint: string, requestBody: Record<string, unknown>): Promise<{ status: number; body: string }> => {
      if (this.transport) {
        let response: RelayChatHttpResponse | undefined;
        try {
          response = await this.transport({
            endpoint: requestEndpoint,
            apiKey: this.config.apiKey,
            body: requestBody,
            signal: req.signal,
          });
        } catch (error) {
          if (req.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error;
          throw new Error(`无法连接中转站：${error instanceof Error ? error.message : '网络请求失败'}`);
        }
        if (!response || typeof response.status !== 'number' || typeof response.body !== 'string') {
          throw new Error('桌面端没有收到中转站响应，请重试或检查连接。');
        }
        return response;
      }

      let response: Response | undefined;
      try {
        response = await fetch(requestEndpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.config.apiKey}`,
          },
          body: JSON.stringify(requestBody),
          signal: req.signal,
        });
      } catch (error) {
        if (req.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error;
        throw new Error(`无法连接模型服务：${error instanceof Error ? error.message : '网络请求失败'}`);
      }
      if (!response || typeof response.ok !== 'boolean') {
        throw new Error('模型服务没有返回有效响应，请检查连接后重试。');
      }
      let responseBody: string;
      try {
        responseBody = await response.text();
      } catch {
        throw new Error('无法读取模型服务的响应内容。');
      }
      return { status: response.status, body: responseBody };
    };

    const isResponsesOnlyError = (status: number, responseBody: string): boolean =>
      status === 404 && /responses|wire_api|只支持.*接口/i.test(responseBody);

    const responsesBody: Record<string, unknown> = {
      model: body.model,
      input: req.messages.map((message) => ({
        role: message.role,
        content: [{ type: 'input_text', text: message.content }],
      })),
      max_output_tokens: body.max_tokens,
      stream: true,
    };
    if (req.temperature !== undefined) responsesBody.temperature = req.temperature;

    let { status, body: responseBody } = await send(endpoint, body);
    let usedResponses = false;
    if (isResponsesOnlyError(status, responseBody)) {
      ({ status, body: responseBody } = await send(responseEndpoint, responsesBody));
      usedResponses = true;
    }

    if (status < 200 || status >= 300) {
      // 服务端可能返回超长 HTML 错误页，截断避免整页塞进 UI 错误提示
      throw new Error(`API error ${status}: ${responseBody.slice(0, 200)}`);
    }

    let data: any;
    try {
      data = JSON.parse(responseBody);
    } catch {
      if (usedResponses) data = {};
      else throw new Error('模型服务返回的内容不是有效 JSON。');
    }
    const responseContent = usedResponses
      ? extractResponsesText(data, responseBody)
      : data.choices?.[0]?.message?.content;
    if (typeof responseContent !== 'string') {
      const serverMessage = data.error?.message ?? data.message;
      throw new Error(typeof serverMessage === 'string' ? serverMessage : '模型服务没有返回有效的文本内容。');
    }
    return {
      content: responseContent,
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
    if (active.relayId) {
      const relay = this.getRelay(active.relayId);
      if (!relay || !relay.models.includes(active.modelId)) return null;
      const provider: ProviderDefinition = {
        id: 'relay',
        name: relay.name,
        type: 'openai-compatible',
        baseUrl: relay.baseUrl,
        models: relay.models.map((id) => ({ id, name: id, capabilities: ['text', 'image'] })),
      };
      const model = provider.models.find((item) => item.id === active.modelId);
      return model ? { provider, model } : null;
    }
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

  updateRelay(config: RelayConfig): void {
    this.relays = this.relays.map((relay) => relay.id === config.id ? config : relay);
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
      const relayKey = getRelayApiKey(relay.id);
      if (!relayKey.trim()) {
        throw new Error(`未配置中转站「${relay.name}」的 API key，请先在「设置」中填写。`);
      }
      return new OpenAICompatibleProvider({
        baseUrl: relay.baseUrl,
        apiKey: relayKey,
        model: active.modelId,
      }, relayChatTransport).complete(req);
    }

    const provider = getProviderConfigs().find((p) => p.id === active.providerId);
    if (!provider) throw new Error(`Unknown provider: ${active.providerId}`);

    const apiKey = getProviderApiKey(provider.id);
    // 前置校验：没配 key 时直接抛中文提示，避免带着空 Bearer 打真实接口
    // （默认 activeModel 是 openai/gpt-4o，全新安装必然命中这里）
    if (!apiKey.trim()) {
      throw new Error(`未配置 ${provider.name} 的 API key，请先在「设置 → 模型供应商」中填写。`);
    }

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
      const relayKey = getRelayApiKey(relay.id);
      if (!relayKey.trim()) {
        throw new Error(`未配置中转站「${relay.name}」的 API key，请先在「设置」中填写。`);
      }
      return new OpenAICompatibleProvider({
        baseUrl: relay.baseUrl,
        apiKey: relayKey,
        model: active.modelId,
      }).generateImage(req);
    }

    const provider = getProviderConfigs().find((p) => p.id === active.providerId);
    if (!provider) throw new Error(`Unknown provider: ${active.providerId}`);

    const apiKey = getProviderApiKey(provider.id);
    if (!apiKey.trim()) {
      throw new Error(`未配置 ${provider.name} 的 API key，请先在「设置 → 模型供应商」中填写。`);
    }

    return new OpenAICompatibleProvider({
      baseUrl: provider.baseUrl,
      apiKey,
      model: active.modelId,
    }).generateImage(req);
  }
}

