import { afterEach, describe, expect, it, vi } from 'vitest';
import { createActiveModelSelection, fetchRelayModels, fetchRelayModelsDetailed, LLMService } from '@tongqu/ai-core';

afterEach(() => vi.unstubAllGlobals());

describe('fetchRelayModels', () => {
  it('requests the OpenAI-compatible models endpoint with the optional bearer key', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: 'model-a' }, { id: 'model-b' }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    await expect(fetchRelayModels('https://relay.example/v1/', ' secret ')).resolves.toEqual(['model-a', 'model-b']);
    expect(fetch).toHaveBeenCalledWith(new URL('https://relay.example/v1/models'), { headers: { Authorization: 'Bearer secret' } });
  });

  it('accepts string IDs and de-duplicates entries', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ models: ['a', 'a', 'b'] }), { status: 200 })));
    await expect(fetchRelayModels('https://relay.example/v1')).resolves.toEqual(['a', 'b']);
  });

  it('returns actionable errors for HTTP and invalid response formats', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('denied', { status: 401 })));
    await expect(fetchRelayModels('https://relay.example/v1', 'bad')).rejects.toThrow('HTTP 401');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ result: [] }), { status: 200 })));
    await expect(fetchRelayModels('https://relay.example/v1')).rejects.toThrow('格式不受支持');
  });

  it('explains an invalid fetch response instead of throwing a bare TypeError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(undefined));
    await expect(fetchRelayModels('http://127.0.0.1:3001/v1', 'secret'))
      .rejects.toThrow('没有收到中转站响应');
  });

  it('keeps a models suffix when the user pastes the complete endpoint', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: 'model-a' }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    await fetchRelayModels('https://relay.example/v1/models', 'secret');
    expect(fetch).toHaveBeenCalledWith(new URL('https://relay.example/v1/models'), { headers: { Authorization: 'Bearer secret' } });
  });

  it('uses the supplied native transport and parses its HTTP response', async () => {
    const nativeRequest = vi.fn().mockResolvedValue({
      status: 200,
      body: JSON.stringify({ data: [{ id: 'gpt-6.2-sol' }] }),
    });
    await expect(fetchRelayModelsDetailed('http://127.0.0.1:3001/v1', 'secret', nativeRequest))
      .resolves.toMatchObject({ models: ['gpt-6.2-sol'], status: 200 });
    expect(nativeRequest).toHaveBeenCalledWith('http://127.0.0.1:3001/v1/models', 'secret');
  });

  it('normalizes a pasted chat completions endpoint to the sibling models endpoint', async () => {
    const nativeRequest = vi.fn().mockResolvedValue({ status: 200, body: JSON.stringify({ data: [] }) });
    await fetchRelayModelsDetailed('https://relay.example/v1/chat/completions', '', nativeRequest);
    expect(nativeRequest).toHaveBeenCalledWith('https://relay.example/v1/models', '');
  });
});

describe('active model selection', () => {
  it('keeps relay identity so node model choices use the configured relay route', () => {
    expect(createActiveModelSelection('relay-private', 'provider-model', [
      { id: 'relay-private', name: '私有服务', baseUrl: 'https://relay.example/v1', apiKey: '', models: ['provider-model'] },
    ])).toEqual({ providerId: 'relay', modelId: 'provider-model', relayId: 'relay-private' });
    expect(createActiveModelSelection('openai', 'gpt-4o', [])).toEqual({ providerId: 'openai', modelId: 'gpt-4o' });
  });

  it('resolves a selected relay model for node-chat completion', () => {
    const service = new LLMService();
    service.relays = [{
      id: 'relay-zzz',
      name: 'zzz',
      baseUrl: 'http://127.0.0.1:3001/v1',
      apiKey: '',
      models: ['gpt-6.2-sol'],
    }];
    service.setActiveModel(createActiveModelSelection('relay-zzz', 'gpt-6.2-sol', service.relays));

    expect(service.getCurrentModel()).toMatchObject({
      provider: { id: 'relay', name: 'zzz', baseUrl: 'http://127.0.0.1:3001/v1' },
      model: { id: 'gpt-6.2-sol', name: 'gpt-6.2-sol' },
    });
  });
});
