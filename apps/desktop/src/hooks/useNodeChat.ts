import { useCallback, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { LLMMessage } from '@tongqu/ai-core';
import { llm } from '@tongqu/ai-core';
import type { WorkflowGraph } from '@tongqu/workflow-core';
import {
  collectUpstreamContext,
  contextToPrompt,
  type NodeChatMessage,
  type AIInputPayload,
} from '@tongqu/workflow-ui';

interface UseNodeChatReturn {
  /** 每个节点的对话历史（key = nodeId）。 */
  nodeMessages: Map<string, NodeChatMessage[]>;
  /** 每个节点的草稿（输入框实时绑定）。 */
  nodeDrafts: Map<string, string>;
  /** AI 正在响应的节点（用于显示"AI 思考中"）。 */
  pendingNodeIds: Set<string>;
  /** 更新某节点的草稿。 */
  setDraft: (nodeId: string, text: string) => void;
  /** 发送节点对话 — 调 LLM / 图片生成 + 入栈。 */
  sendChat: (nodeId: string, text: string, payload?: AIInputPayload) => Promise<void>;
  /** 中断当前 AI 调用（chat 流专用，与 workflow execution 独立）。 */
  abortChat: (activeNodeId?: string | null) => void;
}

/**
 * 节点对话状态管理。
 *
 * 职责：
 * - 维护 nodeMessages / nodeDrafts / pendingNodeIds 三个 Map/Set state
 * - sendChat 调 LLM（区分文本节点 vs 图片节点） + 把用户/AI 消息入栈
 * - 图片节点：调 llm.generateImage，把生成的 dataURL 写回 params.src
 * - 文本节点：调 llm.complete，把 AI 回复写回 params.content
 * - abortChat 中断 in-flight LLM 请求
 *
 * 为什么抽 hook：sendChat 是 ~130 行大函数，含 LLM 调用 / 上游上下文采集 / 错误处理 /
 * 图片 vs 文本分支，独立成 hook 让 WorkspaceProject 只关心 UI 编排。
 */
export function useNodeChat({
  graphRef,
  updateGraph,
}: {
  graphRef: MutableRefObject<WorkflowGraph>;
  updateGraph: (
    updater: WorkflowGraph | ((prev: WorkflowGraph) => WorkflowGraph),
  ) => void;
}): UseNodeChatReturn {
  const [nodeMessages, setNodeMessages] = useState<Map<string, NodeChatMessage[]>>(
    () => new Map(),
  );
  const [nodeDrafts, setNodeDrafts] = useState<Map<string, string>>(
    () => new Map(),
  );
  const [pendingNodeIds, setPendingNodeIds] = useState<Set<string>>(
    () => new Set(),
  );
  const msgCounter = useRef(0);
  const chatAbortControllerRef = useRef<AbortController | null>(null);

  const setDraft = useCallback((nodeId: string, text: string) => {
    setNodeDrafts((prev) => {
      const next = new Map(prev);
      next.set(nodeId, text);
      return next;
    });
  }, []);

  const abortChat = useCallback((activeNodeId?: string | null) => {
    chatAbortControllerRef.current?.abort();
    chatAbortControllerRef.current = null;
    if (activeNodeId) {
      setPendingNodeIds((prev) => {
        const next = new Set(prev);
        next.delete(activeNodeId);
        return next;
      });
    }
  }, []);

  const sendChat = useCallback(
    async (nodeId: string, text: string, payload?: AIInputPayload) => {
      // 1) 用户消息入栈
      msgCounter.current += 1;
      const userMsg: NodeChatMessage = {
        id: `msg-${Date.now()}-${msgCounter.current}`,
        role: 'user',
        content: text,
      };
      setNodeMessages((prev) => {
        const next = new Map(prev);
        next.set(nodeId, [...(next.get(nodeId) ?? []), userMsg]);
        return next;
      });
      // 2) 清空草稿
      setNodeDrafts((prev) => {
        const next = new Map(prev);
        next.set(nodeId, '');
        return next;
      });
      // 3) 标记 pending
      setPendingNodeIds((prev) => {
        const next = new Set(prev);
        next.add(nodeId);
        return next;
      });

      // 4) 创建 AbortController
      const controller = new AbortController();
      chatAbortControllerRef.current = controller;

      // 5) 取节点上下文
      const node = graphRef.current.nodes.find((n) => n.id === nodeId);

      // 6) 组装 system 上下文 — 把 mentions/attachments 注入提示
      const mentionLine =
        payload && payload.mentions.length
          ? `\n@提及：${payload.mentions.map((m) => `${m.display}(${m.id})`).join('、')}`
          : '';
      const attachLine =
        payload && payload.attachments.length
          ? `\n附件：${payload.attachments.map((a) => `${a.file.name}(${a.type})`).join('、')}`
          : '';

      // 7) 调 LLM — 区分图片节点（文生图/图生图）和文本节点（对话）
      let aiContent: string = '';
      let generatedImageDataUrl: string | null = null;
      const currentModel = llm.getCurrentModel();
      const isImageNode = node?.type === 'image';

      if (!currentModel) {
        aiContent = '请先选择 AI 模型';
      } else {
        try {
          if (isImageNode) {
            const upstreamCtx = collectUpstreamContext(graphRef.current, nodeId);
            const upstreamTexts = upstreamCtx.texts.map((t) => t.content).join('\n');
            const prompt = [text.trim(), upstreamTexts].filter(Boolean).join('\n');
            const imgRes = await llm.generateImage({
              model: currentModel.model.id,
              prompt: prompt || '生成一张图片',
              size: '1024x1024',
              image: upstreamCtx.images[0]?.src,
              signal: controller.signal,
            });
            generatedImageDataUrl = imgRes.imageDataUrl ?? imgRes.imageUrl;
            aiContent = generatedImageDataUrl ? '图片已生成' : '图片生成失败';
          } else {
            const upstreamCtx = collectUpstreamContext(graphRef.current, nodeId);
            const upstreamPrompt = contextToPrompt(upstreamCtx);
            const nodeInstruction =
              node?.type === 'text' || node?.type === 'text-gen'
                ? '你是文本生成节点。请直接输出用户需要的内容本身，不要添加任何解释、称呼或客套语（如"好的""以下是""我来为您"等），不要复述或转述用户问题；可使用 Markdown（标题/加粗/列表）排版。'
                : '你是 TPS 交通规划 AI 工作流系统的助手。';
            const messages: LLMMessage[] = [
              {
                role: 'system',
                content: `${nodeInstruction}\n节点：${node?.title ?? nodeId} (${node?.type ?? '未知'})\n参数：${JSON.stringify(node?.params ?? {})}${mentionLine}${attachLine}${upstreamPrompt ? `\n${upstreamPrompt}` : ''}\n用中文简洁回答，内容精炼。`,
              },
              { role: 'user', content: text },
            ];
            const res = await llm.complete({
              model: currentModel.model.id,
              messages,
              maxTokens: 512,
              signal: controller.signal,
            });
            aiContent = res.content;
          }
        } catch (err) {
          if ((err as Error)?.name === 'AbortError') {
            aiContent = '已停止生成';
          } else {
            aiContent = `AI 回复失败：${err instanceof Error ? err.message : '未知错误'}`;
          }
        }
      }

      // 8) AI 消息入栈
      msgCounter.current += 1;
      const aiMsg: NodeChatMessage = {
        id: `msg-${Date.now()}-${msgCounter.current}`,
        role: 'ai',
        content: aiContent,
      };
      setNodeMessages((prev) => {
        const next = new Map(prev);
        next.set(nodeId, [...(next.get(nodeId) ?? []), aiMsg]);
        return next;
      });
      // 9) 取消 pending
      setPendingNodeIds((prev) => {
        const next = new Set(prev);
        next.delete(nodeId);
        return next;
      });
      // 10) 更新节点内容为 AI 回复（图片节点显示生成图片）
      updateGraph((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                params:
                  isImageNode && generatedImageDataUrl
                    ? { ...n.params, src: generatedImageDataUrl, content: aiContent }
                    : { ...n.params, content: aiContent },
              }
            : n,
        ),
      }));
    },
    [graphRef, updateGraph],
  );

  return {
    nodeMessages,
    nodeDrafts,
    pendingNodeIds,
    setDraft,
    sendChat,
    abortChat,
  };
}