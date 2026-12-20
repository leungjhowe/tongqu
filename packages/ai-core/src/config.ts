/// <reference types="vite/client" />

/**
 * 模型供应商配置
 *
 * 内置模型列表（OpenAI 17, Google 7, DeepSeek 2, Qwen 28+）。
 * 支持 .env 覆盖：VITE_MODELS_CONFIG 可传入 JSON 字符串完全替换对应供应商的 models。
 *
 * 优先级：.env > config.ts 内置
 */

import type { ModelDefinition } from './providers';

export interface ProviderConfig {
  id: string;
  name: string;
  type: 'claude' | 'openai-compatible' | 'google';
  baseUrl: string;
  models: ModelDefinition[];
}

// ─── OpenAI（17 models） ───

const OPENAI_MODELS: ModelDefinition[] = [
  // GPT-5.6 系列
  { id: 'gpt-5.6-sol', name: 'GPT-5.6 Sol', capabilities: ['text', 'image'] },
  { id: 'gpt-5.6-terra', name: 'GPT-5.6 Terra', capabilities: ['text', 'image'] },
  { id: 'gpt-5.6-luna', name: 'GPT-5.6 Luna', capabilities: ['text', 'image'] },
  // GPT-5 系列
  { id: 'gpt-5', name: 'GPT-5', capabilities: ['text', 'image'] },
  { id: 'gpt-5-codex', name: 'GPT-5 Codex', capabilities: ['text', 'image'] },
  { id: 'gpt-5-mini', name: 'GPT-5 Mini', capabilities: ['text', 'image'] },
  { id: 'gpt-5-nano', name: 'GPT-5 Nano', capabilities: ['text', 'image'] },
  // o 系列
  { id: 'o3-pro', name: 'o3 Pro', capabilities: ['text'] },
  { id: 'o3', name: 'o3', capabilities: ['text'] },
  { id: 'o4-mini', name: 'o4 Mini', capabilities: ['text'] },
  { id: 'o3-mini', name: 'o3 Mini', capabilities: ['text'] },
  { id: 'o1-pro', name: 'o1 Pro', capabilities: ['text'] },
  { id: 'o1', name: 'o1', capabilities: ['text'] },
  // GPT-4.1 系列
  { id: 'gpt-4.1', name: 'GPT-4.1', capabilities: ['text', 'image'] },
  { id: 'gpt-4.1-mini', name: 'GPT-4.1 Mini', capabilities: ['text', 'image'] },
  { id: 'gpt-4.1-nano', name: 'GPT-4.1 Nano', capabilities: ['text', 'image'] },
  // GPT-4o 系列
  { id: 'gpt-4o', name: 'GPT-4o', capabilities: ['text', 'image'] },
  { id: 'gpt-4o-mini', name: 'GPT-4o Mini', capabilities: ['text', 'image'] },
];

// ─── Google（7 models） ───

const GOOGLE_MODELS: ModelDefinition[] = [
  { id: 'gemini-3.5-flash', name: 'Gemini 3.5 Flash', capabilities: ['text', 'image', 'video'] },
  { id: 'gemini-3.1-pro-preview', name: 'Gemini 3.1 Pro Preview', capabilities: ['text', 'image', 'video'] },
  { id: 'gemini-3.1-flash-lite', name: 'Gemini 3.1 Flash Lite', capabilities: ['text', 'image', 'video'] },
  { id: 'gemini-3-flash-preview', name: 'Gemini 3 Flash Preview', capabilities: ['text', 'image', 'video'] },
  { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', capabilities: ['text', 'image', 'video'] },
  { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', capabilities: ['text', 'image', 'video'] },
  { id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash Lite', capabilities: ['text', 'image', 'video'] },
];

// ─── DeepSeek（2 models） ───

const DEEPSEEK_MODELS: ModelDefinition[] = [
  { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', capabilities: ['text', 'image'] },
  { id: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash', capabilities: ['text', 'image'] },
];

// ─── Qwen（28+ models） ───

const QWEN_MODELS: ModelDefinition[] = [
  // 通义千问 Max/Plus/Turbo
  { id: 'qwen-max', name: 'Qwen Max', capabilities: ['text', 'image'] },
  { id: 'qwen-max-latest', name: 'Qwen Max (Latest)', capabilities: ['text', 'image'] },
  { id: 'qwen-plus', name: 'Qwen Plus', capabilities: ['text', 'image'] },
  { id: 'qwen-plus-latest', name: 'Qwen Plus (Latest)', capabilities: ['text', 'image'] },
  { id: 'qwen-turbo', name: 'Qwen Turbo', capabilities: ['text', 'image'] },
  { id: 'qwen-turbo-latest', name: 'Qwen Turbo (Latest)', capabilities: ['text', 'image'] },
  // 通义千问 2.5
  { id: 'qwen2.5-72b-instruct', name: 'Qwen2.5 72B Instruct', capabilities: ['text'] },
  { id: 'qwen2.5-32b-instruct', name: 'Qwen2.5 32B Instruct', capabilities: ['text'] },
  { id: 'qwen2.5-14b-instruct', name: 'Qwen2.5 14B Instruct', capabilities: ['text'] },
  { id: 'qwen2.5-7b-instruct', name: 'Qwen2.5 7B Instruct', capabilities: ['text'] },
  { id: 'qwen2.5-3b-instruct', name: 'Qwen2.5 3B Instruct', capabilities: ['text'] },
  { id: 'qwen2.5-1.5b-instruct', name: 'Qwen2.5 1.5B Instruct', capabilities: ['text'] },
  { id: 'qwen2.5-0.5b-instruct', name: 'Qwen2.5 0.5B Instruct', capabilities: ['text'] },
  // 通义千问 VL（视觉语言）
  { id: 'qwen-vl-max', name: 'Qwen VL Max', capabilities: ['text', 'image'] },
  { id: 'qwen-vl-max-latest', name: 'Qwen VL Max (Latest)', capabilities: ['text', 'image'] },
  { id: 'qwen-vl-plus', name: 'Qwen VL Plus', capabilities: ['text', 'image'] },
  { id: 'qwen-vl-plus-latest', name: 'Qwen VL Plus (Latest)', capabilities: ['text', 'image'] },
  { id: 'qwen2-vl-72b-instruct', name: 'Qwen2 VL 72B Instruct', capabilities: ['text', 'image'] },
  { id: 'qwen2-vl-7b-instruct', name: 'Qwen2 VL 7B Instruct', capabilities: ['text', 'image'] },
  { id: 'qwen2-vl-2b-instruct', name: 'Qwen2 VL 2B Instruct', capabilities: ['text', 'image'] },
  { id: 'qwen2.5-vl-72b-instruct', name: 'Qwen2.5 VL 72B Instruct', capabilities: ['text', 'image'] },
  { id: 'qwen2.5-vl-32b-instruct', name: 'Qwen2.5 VL 32B Instruct', capabilities: ['text', 'image'] },
  { id: 'qwen2.5-vl-7b-instruct', name: 'Qwen2.5 VL 7B Instruct', capabilities: ['text', 'image'] },
  { id: 'qwen2.5-vl-3b-instruct', name: 'Qwen2.5 VL 3B Instruct', capabilities: ['text', 'image'] },
  // 通义千问 Math/Code/Audio
  { id: 'qwen2.5-math-72b-instruct', name: 'Qwen2.5 Math 72B', capabilities: ['text'] },
  { id: 'qwen2.5-coder-32b-instruct', name: 'Qwen2.5 Coder 32B', capabilities: ['text'] },
  { id: 'qwen2.5-coder-14b-instruct', name: 'Qwen2.5 Coder 14B', capabilities: ['text'] },
  { id: 'qwen2.5-coder-7b-instruct', name: 'Qwen2.5 Coder 7B', capabilities: ['text'] },
  { id: 'qwen2.5-coder-3b-instruct', name: 'Qwen2.5 Coder 3B', capabilities: ['text'] },
  { id: 'qwen2.5-coder-1.5b-instruct', name: 'Qwen2.5 Coder 1.5B', capabilities: ['text'] },
  { id: 'qwen2-audio-chat', name: 'Qwen2 Audio Chat', capabilities: ['text', 'audio'] },
  { id: 'qwen2.5-math-1.5b-instruct', name: 'Qwen2.5 Math 1.5B', capabilities: ['text'] },
];

// ─── 豆包（Doubao）— 火山引擎 ───

const DOUBAO_MODELS: ModelDefinition[] = [
  // 图片生成（文生图）
  { id: 'doubao-seedream-5-0-260128', name: '豆包 Seedream 5.0 Lite', capabilities: ['text', 'image'] },
  { id: 'doubao-seedream-4-5-251128', name: '豆包 Seedream 4.5', capabilities: ['text', 'image'] },
  { id: 'doubao-seedream-4-0-250828', name: '豆包 Seedream 4.0', capabilities: ['text', 'image'] },
  // 通用对话
  { id: 'doubao-pro-32k', name: '豆包 Pro 32K', capabilities: ['text'] },
  { id: 'doubao-pro-128k', name: '豆包 Pro 128K', capabilities: ['text'] },
  { id: 'doubao-lite-32k', name: '豆包 Lite 32K', capabilities: ['text'] },
  { id: 'doubao-lite-4k', name: '豆包 Lite 4K', capabilities: ['text'] },
  // 视觉理解
  { id: 'doubao-vision-pro-32k', name: '豆包 Vision Pro 32K', capabilities: ['text', 'image'] },
  { id: 'doubao-vision-lite-32k', name: '豆包 Vision Lite 32K', capabilities: ['text', 'image'] },
];

// ─── MiniMax（实测 2026-12-10 可用模型） ───
//
// 端点是 OpenAI 兼容的（/v1/chat/completions），可直接走 OpenAICompatibleProvider。
// 注意：MiniMax-M2 / M2.1 / abab6.5s-chat 已下线（返 2069），不要加进来。
// M3 / M2.5 是推理模型，会把思考过程以 <think>…</think> 内联进 content，
// 由 text-gen 执行器的 stripThinkTags 剥离。
const MINIMAX_MODELS: ModelDefinition[] = [
  { id: 'MiniMax-M3', name: 'MiniMax M3', capabilities: ['text'] },
  { id: 'MiniMax-M3.1-Flash', name: 'MiniMax M3.1 Flash', capabilities: ['text'] },
  { id: 'MiniMax-M2.5', name: 'MiniMax M2.5', capabilities: ['text'] },
];

// ─── 内置供应商配置 ───

export const BUILTIN_PROVIDER_CONFIGS: ProviderConfig[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    type: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    models: OPENAI_MODELS,
  },
  {
    id: 'google',
    name: 'Google',
    type: 'google',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    models: GOOGLE_MODELS,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    type: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    models: DEEPSEEK_MODELS,
  },
  {
    id: 'qwen',
    name: 'Qwen',
    type: 'openai-compatible',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: QWEN_MODELS,
  },
  {
    id: 'doubao',
    name: '豆包',
    type: 'openai-compatible',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    models: DOUBAO_MODELS,
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    type: 'openai-compatible',
    baseUrl: 'https://api.minimax.cn/v1',
    models: MINIMAX_MODELS,
  },
];

// ─── .env 覆盖逻辑 ───

/**
 * 从 VITE_MODELS_CONFIG 解析覆盖配置。
 * 格式：JSON 对象，key 为供应商 ID，value 为 ModelDefinition[]。
 * 示例：VITE_MODELS_CONFIG={"openai":[{"id":"custom","name":"Custom","capabilities":["text"]}]}
 */
function parseEnvOverride(): Record<string, ModelDefinition[]> | null {
  try {
    const raw = import.meta.env.VITE_MODELS_CONFIG;
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null) {
      return parsed as Record<string, ModelDefinition[]>;
    }
  } catch {
    // ignore parse errors
  }
  return null;
}

/**
 * 获取最终供应商配置（含 .env 覆盖）。
 */
export function getProviderConfigs(): ProviderConfig[] {
  const override = parseEnvOverride();
  if (!override) return BUILTIN_PROVIDER_CONFIGS;

  return BUILTIN_PROVIDER_CONFIGS.map((provider) => {
    const overrideModels = override[provider.id];
    if (overrideModels && Array.isArray(overrideModels) && overrideModels.length > 0) {
      return { ...provider, models: overrideModels };
    }
    return provider;
  });
}

/**
 * 获取单个供应商配置。
 */
export function getProviderConfig(providerId: string): ProviderConfig | undefined {
  return getProviderConfigs().find((p) => p.id === providerId);
}
