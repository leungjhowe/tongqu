import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { MutableRefObject } from 'react';
import type { WorkflowGraph, WorkflowNode } from '@tongqu/workflow-core';
import type { AIInputPayload } from '@tongqu/workflow-ui';

// Mock ai-core 的 llm 单例
vi.mock('@tongqu/ai-core', () => ({
  llm: {
    complete: vi.fn(),
    generateImage: vi.fn(),
    getCurrentModel: vi.fn(),
  },
}));

// Mock workflow-ui 的 upstream-context（hook 内部依赖这两个 pure function）
vi.mock('@tongqu/workflow-ui', async () => {
  const actual = await vi.importActual<typeof import('@tongqu/workflow-ui')>('@tongqu/workflow-ui');
  return {
    ...actual,
    collectUpstreamContext: vi.fn(),
    contextToPrompt: vi.fn(),
  };
});

import { llm } from '@tongqu/ai-core';
import { collectUpstreamContext, contextToPrompt } from '@tongqu/workflow-ui';
import { useNodeChat } from './useNodeChat';

function makeNode(overrides: Partial<WorkflowNode>): WorkflowNode {
  return {
    id: 'n1',
    type: 'text',
    position: { x: 0, y: 0 },
    params: { content: 'existing content' },
    title: '节点1',
    ...overrides,
  };
}

function makeGraph(nodes: WorkflowNode[]): WorkflowGraph {
  return { id: 'g1', name: '', nodes, edges: [] };
}

describe('useNodeChat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // 默认 mock 行为：返回纯文本回复
    vi.mocked(llm.getCurrentModel).mockReturnValue({
      provider: { id: 'mock', name: 'Mock', type: 'openai-compatible', baseUrl: '', models: [] },
      model: { id: 'mock-model', name: 'Mock', capabilities: [] },
    });
    vi.mocked(llm.complete).mockResolvedValue({
      content: 'AI 回复',
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    });
    vi.mocked(collectUpstreamContext).mockReturnValue({
      texts: [],
      images: [],
      files: [],
      data: [],
      mapLayers: [],
    });
    vi.mocked(contextToPrompt).mockReturnValue('');
  });

  describe('初始状态', () => {
    it('空 maps + 空 set', () => {
      const graphRef = { current: makeGraph([]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      expect(result.current.nodeMessages.size).toBe(0);
      expect(result.current.nodeDrafts.size).toBe(0);
      expect(result.current.pendingNodeIds.size).toBe(0);
    });
  });

  describe('setDraft', () => {
    it('写入草稿 map', () => {
      const graphRef = { current: makeGraph([]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      act(() => result.current.setDraft('n1', 'hello'));
      expect(result.current.nodeDrafts.get('n1')).toBe('hello');

      // 不同节点独立
      act(() => result.current.setDraft('n2', 'world'));
      expect(result.current.nodeDrafts.get('n1')).toBe('hello');
      expect(result.current.nodeDrafts.get('n2')).toBe('world');
    });
  });

  describe('sendChat - 文本节点', () => {
    it('用户消息入栈 + 草稿保留 + pending 加入', async () => {
      const node = makeNode({ id: 'n1', type: 'text' });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      act(() => result.current.setDraft('n1', 'hi'));
      let p!: Promise<boolean>;
      act(() => {
        p = result.current.sendChat('n1', 'hi');
      });

      // pending 中
      expect(result.current.pendingNodeIds.has('n1')).toBe(true);

      await act(async () => {
        await p;
      });

      // pending 移除
      expect(result.current.pendingNodeIds.has('n1')).toBe(false);
      // 草稿保留
      expect(result.current.nodeDrafts.get('n1')).toBe('hi');
      // 请求成功时，用户 + AI 两条消息
      const msgs = result.current.nodeMessages.get('n1') ?? [];
      expect(msgs).toHaveLength(2);
      expect(msgs[0]?.role).toBe('user');
      expect(msgs[0]?.content).toBe('hi');
      expect(msgs[1]?.role).toBe('ai');
      expect(msgs[1]?.content).toBe('AI 回复');
    });

    it('调用 llm.complete 携带 system + user messages', async () => {
      const node = makeNode({ id: 'n1', type: 'text' });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('n1', 'question');
      });

      expect(llm.complete).toHaveBeenCalledTimes(1);
      const callArgs = vi.mocked(llm.complete).mock.calls[0]?.[0];
      expect(callArgs?.model).toBe('mock-model');
      expect(callArgs?.messages).toHaveLength(2);
      expect(callArgs?.messages?.[0]?.role).toBe('system');
      expect(callArgs?.messages?.[0]?.content).toContain('节点：节点1');
      expect(callArgs?.messages?.[0]?.content).toContain('(text)');
      expect(callArgs?.messages?.[1]).toEqual({ role: 'user', content: 'question' });
      expect(callArgs?.maxTokens).toBe(512);
      expect(callArgs?.signal).toBeInstanceOf(AbortSignal);
    });

    it('AI 回复写入 params.content（updateGraph 调用）', async () => {
      const node = makeNode({ id: 'n1', type: 'text', params: { content: 'old' } });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn((updater) => {
        if (typeof updater === 'function') {
          const next = updater(graphRef.current);
          graphRef.current = next;
        }
      });
      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('n1', 'q');
      });

      expect(updateGraph).toHaveBeenCalled();
      // params.content 现在是 AI 回复
      const updatedNode = graphRef.current.nodes[0];
      expect(updatedNode?.params.content).toBe('AI 回复');
    });

    it('mention / attachment payload 注入到 system prompt', async () => {
      const node = makeNode({ id: 'n1', type: 'text' });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      const payload: AIInputPayload = {
        text: 'q',
        mentions: [{ id: 'm1', display: '数据节点' }],
        attachments: [{ id: 'a1', file: new File([], 'foo.csv'), type: 'file' }],
      };

      await act(async () => {
        await result.current.sendChat('n1', 'q', payload);
      });

      const callArgs = vi.mocked(llm.complete).mock.calls[0]?.[0];
      const sysContent = callArgs?.messages?.[0]?.content as string;
      expect(sysContent).toContain('@提及：数据节点(m1)');
      expect(sysContent).toContain('附件：foo.csv(file)');
    });
  });

  describe('sendChat - 图片节点', () => {
    it('调用 llm.generateImage 并把 dataURL 写回 params.src', async () => {
      const node = makeNode({ id: 'img1', type: 'image', params: {} });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn((updater) => {
        if (typeof updater === 'function') {
          const next = updater(graphRef.current);
          graphRef.current = next;
        }
      });
      vi.mocked(llm.generateImage).mockResolvedValue({
        imageDataUrl: 'data:image/png;base64,AAA',
        imageUrl: null,
      });

      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('img1', '生成一只猫');
      });

      expect(llm.generateImage).toHaveBeenCalledTimes(1);
      expect(llm.complete).not.toHaveBeenCalled();
      const genArgs = vi.mocked(llm.generateImage).mock.calls[0]?.[0];
      expect(genArgs?.model).toBe('mock-model');
      expect(genArgs?.prompt).toContain('生成一只猫');
      expect(genArgs?.size).toBe('1024x1024');
      // 图片写回 params.src
      const updated = graphRef.current.nodes[0];
      expect(updated?.params.src).toBe('data:image/png;base64,AAA');
    });

    it('上游有 image 时传给 generateImage.image 作为图生图输入', async () => {
      const node = makeNode({ id: 'img1', type: 'image', params: {} });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      vi.mocked(collectUpstreamContext).mockReturnValue({
        texts: [],
        images: [{ nodeId: 'upstream', title: '上游图片', src: 'data:image/png;base64,UPSTREAM' }],
        files: [],
        data: [],
        mapLayers: [],
      });
      vi.mocked(llm.generateImage).mockResolvedValue({
        imageDataUrl: 'data:image/png;base64,OUT',
        imageUrl: null,
      });

      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('img1', '变换风格');
      });

      const genArgs = vi.mocked(llm.generateImage).mock.calls[0]?.[0];
      expect(genArgs?.image).toBe('data:image/png;base64,UPSTREAM');
    });

    it('generateImage 返回 imageUrl（无 imageDataUrl）也能写回', async () => {
      const node = makeNode({ id: 'img1', type: 'image', params: {} });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn((updater) => {
        if (typeof updater === 'function') {
          const next = updater(graphRef.current);
          graphRef.current = next;
        }
      });
      vi.mocked(llm.generateImage).mockResolvedValue({
        imageDataUrl: null,
        imageUrl: 'https://cdn.example.com/x.png',
      });

      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('img1', 'q');
      });

      const updated = graphRef.current.nodes[0];
      expect(updated?.params.src).toBe('https://cdn.example.com/x.png');
    });

    it('generateImage 返回 null dataUrl → AI 消息"图片生成失败"', async () => {
      const node = makeNode({ id: 'img1', type: 'image', params: {} });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      vi.mocked(llm.generateImage).mockResolvedValue({
        imageDataUrl: null,
        imageUrl: null,
      });

      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('img1', 'q');
      });

      const msgs = result.current.nodeMessages.get('img1') ?? [];
      expect(msgs[1]?.content).toBe('图片生成失败');
    });
  });

  describe('sendChat - text-gen 节点 + upstream prompt', () => {
    it('text-gen 节点使用文本生成指令', async () => {
      const node = makeNode({ id: 'n1', type: 'text-gen', title: '文本生成器' });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('n1', 'q');
      });

      const callArgs = vi.mocked(llm.complete).mock.calls[0]?.[0];
      const sysContent = callArgs?.messages?.[0]?.content as string;
      expect(sysContent).toContain('你是文本生成节点');
      expect(sysContent).toContain('节点：文本生成器 (text-gen)');
    });

    it('非 text 节点使用 TPS 助手指令', async () => {
      const node = makeNode({ id: 'n1', type: 'data', title: '数据节点' });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('n1', 'q');
      });

      const callArgs = vi.mocked(llm.complete).mock.calls[0]?.[0];
      const sysContent = callArgs?.messages?.[0]?.content as string;
      expect(sysContent).toContain('TPS 交通规划 AI 工作流系统');
      expect(sysContent).toContain('(data)');
    });

    it('上游有文本时注入到 system prompt', async () => {
      const node = makeNode({ id: 'n1', type: 'text' });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      vi.mocked(collectUpstreamContext).mockReturnValue({
        texts: [{ nodeId: 'upstream', title: '上游节点', content: '上游文本' }],
        images: [],
        files: [],
        data: [],
        mapLayers: [],
      });
      vi.mocked(contextToPrompt).mockReturnValue('上游上下文：\n- 上游文本');

      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('n1', 'q');
      });

      const callArgs = vi.mocked(llm.complete).mock.calls[0]?.[0];
      const sysContent = callArgs?.messages?.[0]?.content as string;
      expect(sysContent).toContain('上游上下文：\n- 上游文本');
    });
  });

  describe('sendChat - 未选模型', () => {
    it('getCurrentModel 返回 null 时记录错误但不写入 AI 回复', async () => {
      vi.mocked(llm.getCurrentModel).mockReturnValue(null);
      const node = makeNode({ id: 'n1' });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('n1', 'q');
      });

      expect(llm.complete).not.toHaveBeenCalled();
      expect(llm.generateImage).not.toHaveBeenCalled();
      const msgs = result.current.nodeMessages.get('n1') ?? [];
      expect(msgs).toHaveLength(1);
      expect(result.current.nodeChatErrors.get('n1')).toBe('请先选择可用的 AI 模型。');
      expect(graphRef.current.nodes[0]?.params.content).toBe('existing content');
    });
  });

  describe('abortChat', () => {
    it('调用 abortChat 后 sendChat 收到 AbortError，不写入失败内容', async () => {
      const node = makeNode({ id: 'n1' });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      // llm.complete 监听 signal，abort 时 reject AbortError
      vi.mocked(llm.complete).mockImplementationOnce(({ signal }) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        }),
      );

      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      let p!: Promise<boolean>;
      act(() => {
        p = result.current.sendChat('n1', 'q');
      });
      // pending 中
      expect(result.current.pendingNodeIds.has('n1')).toBe(true);

      // 立即中止
      act(() => {
        result.current.abortChat('n1');
      });

      await act(async () => {
        await p;
      });

      expect(result.current.pendingNodeIds.has('n1')).toBe(false);
      const msgs = result.current.nodeMessages.get('n1') ?? [];
      expect(msgs).toHaveLength(1);
      expect(result.current.nodeChatErrors.has('n1')).toBe(false);
    });

    it('不传 activeNodeId 时只 abort controller，不清 pending', async () => {
      const node = makeNode({ id: 'n1' });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      vi.mocked(llm.complete).mockImplementationOnce(({ signal }) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        }),
      );

      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      let p!: Promise<boolean>;
      act(() => {
        p = result.current.sendChat('n1', 'q');
      });
      expect(result.current.pendingNodeIds.has('n1')).toBe(true);

      // 不传 activeNodeId — 不清 pending，但 signal 仍触发 abort
      act(() => {
        result.current.abortChat();
      });
      expect(result.current.pendingNodeIds.has('n1')).toBe(true);

      await act(async () => {
        await p;
      });
    });
  });

  describe('异常分支', () => {
    it('LLM 失败时只记录内联错误，不写 AI 消息或节点正文', async () => {
      const node = makeNode({ id: 'n1', params: { content: '原节点内容' } });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      vi.mocked(llm.complete).mockRejectedValueOnce(new Error('网络错误'));

      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('n1', 'q');
      });

      const msgs = result.current.nodeMessages.get('n1') ?? [];
      expect(msgs).toHaveLength(1);
      expect(result.current.nodeChatErrors.get('n1')).toBe('网络错误');
      expect(graphRef.current.nodes[0]?.params.content).toBe('原节点内容');
      expect(updateGraph).not.toHaveBeenCalled();
      expect(result.current.pendingNodeIds.has('n1')).toBe(false);
    });

    it('LLM 抛非 Error 值时显示通用错误 tag', async () => {
      const node = makeNode({ id: 'n1' });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      vi.mocked(llm.complete).mockRejectedValueOnce('string error');

      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('n1', 'q');
      });

      const msgs = result.current.nodeMessages.get('n1') ?? [];
      expect(msgs).toHaveLength(1);
      expect(result.current.nodeChatErrors.get('n1')).toBe('请求失败，请检查模型配置后重试。');
    });
  });

  describe('边界分支', () => {
    it('图片节点 + 空 prompt → 使用默认 prompt “生成一张图片”', async () => {
      // 覆盖 `prompt || '生成一张图片'` 的 false 分支
      const node = makeNode({ id: 'img1', type: 'image', params: {} });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      vi.mocked(llm.generateImage).mockResolvedValue({
        imageDataUrl: 'data:image/png;base64,XYZ',
        imageUrl: null,
      });

      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('img1', '   '); // 全空格 → trim 后为空
      });

      const args = vi.mocked(llm.generateImage).mock.calls[0]?.[0];
      expect(args?.prompt).toBe('生成一张图片');
    });

    it('上游 prompt 为空 → system prompt 不插入上游段', async () => {
      // 覆盖 `upstreamPrompt ? '\n${upstreamPrompt}' : ''` 的 false 分支
      vi.mocked(contextToPrompt).mockReturnValueOnce('');
      const node = makeNode({ id: 'n1', type: 'text', title: '测试', params: {} });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      vi.mocked(llm.complete).mockResolvedValue({ content: '回复' });

      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('n1', 'hi');
      });

      const args = vi.mocked(llm.complete).mock.calls[0]?.[0];
      // system prompt 不应包含“上游”
      expect(args?.messages[0]?.content).not.toContain('上游');
    });

    it('重复 sendChat 到同一节点 → 消息数组追加', async () => {
      // 覆盖 `next.get(nodeId) ?? []` 的 false 分支（第一次 get undefined）
      const node = makeNode({ id: 'n1', type: 'text' });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      vi.mocked(llm.complete).mockResolvedValue({ content: '回复' });

      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('n1', 'q1');
      });
      await act(async () => {
        await result.current.sendChat('n1', 'q2');
      });

      const msgs = result.current.nodeMessages.get('n1') ?? [];
      // 2 个 user + 2 个 ai = 4 条
      expect(msgs).toHaveLength(4);
      expect(msgs[0]?.role).toBe('user');
      expect(msgs[1]?.role).toBe('ai');
      expect(msgs[2]?.role).toBe('user');
      expect(msgs[3]?.role).toBe('ai');
    });

    it('文本节点 + generateImage 返回 null → params.content 而非 src', async () => {
      // 覆盖 ternary `isImageNode && generatedImageDataUrl ? ... : ...` 的 false 分支
      // （文本节点本不应走 generateImage 路径，这里验证 else 分支返回 content-only）
      const node = makeNode({ id: 'n1', type: 'text', params: { content: 'old' } });
      const graphRef = {
        current: makeGraph([node]),
      } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn((updater) => {
        if (typeof updater === 'function') {
          graphRef.current = updater(graphRef.current);
        }
      });
      vi.mocked(llm.complete).mockResolvedValue({ content: 'new content' });

      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('n1', 'q');
      });

      const updated = graphRef.current.nodes[0];
      expect(updated?.params.content).toBe('new content');
      // 文本节点 → params 不应有 src
      expect(updated?.params.src).toBeUndefined();
    });

    it('nodeId 不在 graph 中 → system prompt fallback 使用 nodeId/未知', async () => {
      // 覆盖 `node?.title ?? nodeId` 和 `node?.type ?? '未知'` 的 false 分支
      const node = makeNode({ id: 'n1', type: 'text' });
      const graphRef = { current: makeGraph([node]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn();
      vi.mocked(llm.complete).mockResolvedValue({ content: 'ok' });

      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        // 发送到 graph 中不存在的 nodeId
        await result.current.sendChat('ghost-node', 'q');
      });

      const args = vi.mocked(llm.complete).mock.calls[0]?.[0];
      // node undefined → title 走 fallback 到 'ghost-node', type 走 '未知'
      expect(args?.messages[0]?.content).toContain('ghost-node');
      expect(args?.messages[0]?.content).toContain('未知');
    });

    it('多节点 + sendChat 一个节点 → 其他节点保留', async () => {
      // 覆盖 updateGraph 内 `n.id === nodeId ? ... : n` 的 false 分支
      const n1 = makeNode({ id: 'n1', type: 'text', params: { content: 'n1 content' } });
      const n2 = makeNode({ id: 'n2', type: 'text', params: { content: 'n2 content' } });
      const graphRef = { current: makeGraph([n1, n2]) } as MutableRefObject<WorkflowGraph>;
      const updateGraph = vi.fn((updater) => {
        if (typeof updater === 'function') {
          graphRef.current = updater(graphRef.current);
        }
      });
      vi.mocked(llm.complete).mockResolvedValue({ content: 'reply' });

      const { result } = renderHook(() => useNodeChat({ graphRef, updateGraph }));

      await act(async () => {
        await result.current.sendChat('n1', 'q');
      });

      // n2 应保留原状
      expect(graphRef.current.nodes[1]?.params.content).toBe('n2 content');
      // n1 应被更新
      expect(graphRef.current.nodes[0]?.params.content).toBe('reply');
    });
  });
});
