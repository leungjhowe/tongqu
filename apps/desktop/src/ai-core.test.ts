import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  suggestTemplate,
  llm,
  LLMService,
  OpenAICompatibleProvider,
  setRelayApiKey,
  setRelayChatTransport,
} from '@tongqu/ai-core';

describe('@tongqu/ai-core/suggestTemplate', () => {
  it('匹配 "数据" 关键词 → 返回含数据关键词的模板名', () => {
    const name = suggestTemplate('我想分析一组销售数据');
    expect(typeof name).toBe('string');
    expect(name.length).toBeGreaterThan(0);
  });

  it('匹配 "地图" 关键词', () => {
    const name = suggestTemplate('生成地图');
    expect(name).toMatch(/地图/);
  });

  it('匹配 "图片" / "图像" 关键词', () => {
    expect(suggestTemplate('生成图片')).toMatch(/图片|图像/);
    expect(suggestTemplate('图像生成')).toMatch(/图片|图像/);
  });

  it('匹配 "预测" 关键词', () => {
    const name = suggestTemplate('预测未来销量');
    expect(name.length).toBeGreaterThan(0);
  });

  it('匹配大小写无关', () => {
    const name1 = suggestTemplate('SALES DATA Analysis');
    const name2 = suggestTemplate('sales data analysis');
    expect(name1).toBe(name2);
  });

  it('未匹配任何关键词 → 返回 "自定义工作流"', () => {
    expect(suggestTemplate('xyz 无意义的中文文本 123 !@#')).toBe('自定义工作流');
  });

  it('空字符串 → "自定义工作流"', () => {
    expect(suggestTemplate('')).toBe('自定义工作流');
  });
});

/**
 * 未配置 API key 时必须前置拦截，不能带着空 Bearer 打真实接口。
 *
 * 回归背景：`getActiveModel()` 默认 `{providerId:'openai', modelId:'gpt-4o'}`，
 * 全新安装（没配过 key）跑工作流时 text-gen 节点会真的向 api.openai.com 发 POST，
 * 拿到 401 后把 OpenAI 的原始错误正文抛给用户。
 */
describe('@tongqu/ai-core/LLMService 未配置 API key 的前置校验', () => {
  const KEYS = ['tps-ai-provider-api-keys', 'tps-ai-relay-api-keys', 'tps-ai-active-model', 'tps-ai-relays'];
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    for (const k of KEYS) localStorage.removeItem(k);
    fetchSpy = vi.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    for (const k of KEYS) localStorage.removeItem(k);
  });

  it('complete() 未配 key → 抛中文提示且不发任何请求', async () => {
    await expect(
      llm.complete({ model: 'gpt-4o', messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toThrow(/未配置.*API key/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('generateImage() 未配 key → 抛中文提示且不发任何请求', async () => {
    await expect(
      llm.generateImage({ prompt: '一张图' }),
    ).rejects.toThrow(/未配置.*API key/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('key 为纯空格 → 同样拦截（trim 后为空）', async () => {
    localStorage.setItem('tps-ai-provider-api-keys', JSON.stringify({ openai: '   ' }));
    await expect(
      llm.complete({ model: 'gpt-4o', messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toThrow(/未配置.*API key/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('中转站未配 key → 抛中转站专属提示', async () => {
    localStorage.setItem('tps-ai-relays', JSON.stringify([
      { id: 'r1', name: '我的中转站', baseUrl: 'https://example.com/v1', apiKey: '', models: ['m1'] },
    ]));
    localStorage.setItem('tps-ai-active-model', JSON.stringify({ relayId: 'r1', modelId: 'm1' }));
    // LLMService 在构造时就把 relays 读进内存，必须用新实例才能读到刚写入的中转站
    const svc = new LLMService();
    await expect(
      svc.complete({ model: 'm1', messages: [{ role: 'user', content: 'hi' }] }),
    ).rejects.toThrow(/未配置中转站「我的中转站」的 API key/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('OpenAI-compatible relay chat transport', () => {
  const request = {
    model: 'gpt-6.2-sol',
    messages: [{ role: 'user' as const, content: '1+1' }],
  };

  it('用注入的桌面传输发送正确端点和所选模型并解析响应', async () => {
    const transport = vi.fn().mockResolvedValue({
      status: 200,
      body: JSON.stringify({ choices: [{ message: { content: '2' } }] }),
    });
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'https://relay.example/v1/',
      apiKey: 'secret',
      model: 'gpt-6.2-sol',
    }, transport);

    await expect(provider.complete(request)).resolves.toMatchObject({ content: '2' });
    expect(transport).toHaveBeenCalledWith(expect.objectContaining({
      endpoint: 'https://relay.example/v1/chat/completions',
      apiKey: 'secret',
      body: expect.objectContaining({ model: 'gpt-6.2-sol' }),
    }));
  });

  it('将未收到原生传输响应转成可读错误', async () => {
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'https://relay.example/v1',
      apiKey: 'secret',
      model: 'gpt-6.2-sol',
    }, vi.fn().mockResolvedValue(undefined));

    await expect(provider.complete(request)).rejects.toThrow(/没有收到中转站响应/);
  });

  it('中转站声明只支持 Responses 时自动重试并解析 output_text', async () => {
    const transport = vi.fn()
      .mockResolvedValueOnce({
        status: 404,
        body: JSON.stringify({ error: { message: '本站只支持 Responses 接口，请设置 wire_api = "responses"' } }),
      })
      .mockResolvedValueOnce({
        status: 200,
        body: JSON.stringify({ output_text: '2' }),
      });
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'https://relay.example/v1',
      apiKey: 'secret',
      model: 'gpt-6.2-sol',
    }, transport);

    await expect(provider.complete(request)).resolves.toMatchObject({ content: '2' });
    expect(transport).toHaveBeenNthCalledWith(2, expect.objectContaining({
      endpoint: 'https://relay.example/v1/responses',
      body: expect.objectContaining({
        model: 'gpt-6.2-sol',
        stream: true,
        input: [{ role: 'user', content: [{ type: 'input_text', text: '1+1' }] }],
      }),
    }));
  });

  it('解析 Responses 流式 output_text delta', async () => {
    const transport = vi.fn()
      .mockResolvedValueOnce({ status: 404, body: '只支持 Responses 接口' })
      .mockResolvedValueOnce({
        status: 200,
        body: [
          'event: response.output_text.delta',
          'data: {"type":"response.output_text.delta","delta":"广"}',
          'data: {"type":"response.output_text.delta","delta":"州"}',
          'data: [DONE]',
          '',
        ].join('\n'),
      });
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'https://relay.example/v1',
      apiKey: 'secret',
      model: 'gpt-6.2-sol',
    }, transport);

    await expect(provider.complete(request)).resolves.toMatchObject({ content: '广州' });
  });

  it('忽略 Responses 推理事件，并优先采用最终文本避免重复答案', async () => {
    const transport = vi.fn()
      .mockResolvedValueOnce({ status: 404, body: '只支持 Responses 接口' })
      .mockResolvedValueOnce({
        status: 200,
        body: [
          'data: {"type":"response.reasoning_summary_text.delta","delta":"Interpreting text-node input"}',
          'data: {"type":"response.output_text.delta","delta":"2"}',
          'data: {"type":"response.output_text.done","text":"2"}',
          'data: {"type":"response.completed","response":{"output_text":"2"}}',
          'data: [DONE]',
          '',
        ].join('\n'),
      });
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'https://relay.example/v1',
      apiKey: 'secret',
      model: 'gpt-6.2-sol',
    }, transport);

    await expect(provider.complete(request)).resolves.toMatchObject({ content: '2' });
  });

  it('从 Responses 对象中只读取最终 output_text，不拼入推理摘要', async () => {
    const transport = vi.fn()
      .mockResolvedValueOnce({ status: 404, body: '只支持 Responses 接口' })
      .mockResolvedValueOnce({
        status: 200,
        body: JSON.stringify({ output: [
          { type: 'reasoning', content: [{ type: 'summary_text', text: 'Interpreting text-node input' }] },
          { type: 'message', content: [{ type: 'output_text', text: '2' }] },
        ] }),
      });
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'https://relay.example/v1',
      apiKey: 'secret',
      model: 'gpt-6.2-sol',
    }, transport);

    await expect(provider.complete(request)).resolves.toMatchObject({ content: '2' });
  });

  it('LLMService 将当前选中的中转模型路由到桌面传输', async () => {
    localStorage.setItem('tps-ai-relays', JSON.stringify([{
      id: 'relay-test',
      name: '测试中转站',
      baseUrl: 'https://relay.example/v1',
      apiKey: '',
      models: ['gpt-6.2-sol'],
    }]));
    localStorage.setItem('tps-ai-active-model', JSON.stringify({ relayId: 'relay-test', modelId: 'gpt-6.2-sol' }));
    setRelayApiKey('relay-test', 'relay-test-key');
    const transport = vi.fn().mockResolvedValue({
      status: 200,
      body: JSON.stringify({ choices: [{ message: { content: '2' } }] }),
    });
    setRelayChatTransport(transport);

    try {
      await expect(new LLMService().complete(request)).resolves.toMatchObject({ content: '2' });
      expect(transport).toHaveBeenCalledWith(expect.objectContaining({
        endpoint: 'https://relay.example/v1/chat/completions',
        apiKey: 'relay-test-key',
        body: expect.objectContaining({ model: 'gpt-6.2-sol' }),
      }));
    } finally {
      setRelayChatTransport(undefined);
      for (const key of ['tps-ai-relays', 'tps-ai-active-model', 'tps-ai-relay-api-keys']) {
        localStorage.removeItem(key);
      }
    }
  });
});
