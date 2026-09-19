import { useState, useCallback, useRef, useEffect } from 'react';
import { Sparkles, Loader2, Send } from 'lucide-react';
import { createLLMCompiler, llm, type CompileResult } from '@tongqu/ai-core';
import type { WorkflowGraph } from '@tongqu/workflow-core';

/**
 * GlobalChatBar — WorkspaceProject 底部浮动的"AI 对话 → 工作流"输入条。
 *
 * 把用户的自然语言需求通过 workflow-compiler 转成 WorkflowGraph，
 * 替换（或追加到）画布上。未配置 LLM 时自动走 fallback 模板，
 * 让 demo 用户也能直接看到效果。
 */
export interface GlobalChatBarProps {
  /** 替换当前画布图（含初始加载完成前为空图也安全） */
  onCompile: (graph: WorkflowGraph, explanation: string) => void;
  /** 默认经纬度（地图节点用），未传则用东莞 */
  mapCenter?: [number, number];
  /** 当前图不为空时，问是否追加还是替换 */
  hasExistingNodes: boolean;
  /** 隐藏（编辑器展开时让位） */
  hidden?: boolean;
}

export default function GlobalChatBar({
  onCompile,
  mapCenter = [113.74, 22.81],
  hasExistingNodes,
  hidden = false,
}: GlobalChatBarProps) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<CompileResult | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // 快捷键：聚焦
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Cmd/Ctrl + K → 聚焦
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submit = useCallback(async () => {
    const prompt = text.trim();
    if (!prompt || busy) return;
    setBusy(true);
    setLastResult(null);
    try {
      const compiler = createLLMCompiler(llm);
      const result = await compiler.compile({
        naturalLanguage: prompt,
        context: { mapCenter },
      });
      setLastResult(result);
      onCompile(result.graph, result.explanation);
      setText('');
    } catch (err) {
      setLastResult({
        graph: { id: 'err', name: '错误', nodes: [], edges: [] },
        explanation: `编译失败：${err instanceof Error ? err.message : '未知错误'}`,
        fromLLM: false,
      });
    } finally {
      setBusy(false);
    }
  }, [text, busy, onCompile, mapCenter]);

  if (hidden) return null;

  return (
    <div
      className="absolute bottom-6 left-1/2 -translate-x-1/2 z-floating w-[min(640px,calc(100vw-32px))]"
      data-testid="global-chat-bar"
    >
      <div className="rounded-2xl border border-border bg-card/95 backdrop-blur-md shadow-elevation-3 overflow-hidden">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="flex items-center gap-2 px-4 py-3"
        >
          <Sparkles className="w-4 h-4 text-primary shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={hasExistingNodes
              ? '告诉我怎么改这个工作流（回车生成新图）'
              : '描述你想做的工作流，例如：分析东莞出租车 GPS 数据并画热力图（⌘K 聚焦）'}
            disabled={busy}
            className="flex-1 bg-transparent text-body text-foreground placeholder:text-muted-foreground outline-none disabled:opacity-50"
            data-testid="global-chat-input"
          />
          {busy ? (
            <Loader2 className="w-4 h-4 text-muted-foreground animate-spin shrink-0" />
          ) : (
            <button
              type="submit"
              disabled={!text.trim()}
              className="p-1.5 rounded-md bg-primary text-primary-foreground disabled:opacity-30 hover:bg-primary/90 transition-colors shrink-0"
              aria-label="提交"
              data-testid="global-chat-submit"
            >
              <Send className="w-4 h-4" />
            </button>
          )}
        </form>
        {lastResult && (
          <div className="px-4 py-2 border-t border-border bg-secondary/40 text-caption text-muted-foreground flex items-center gap-2">
            <span className={`inline-block w-1.5 h-1.5 rounded-full ${lastResult.fromLLM ? 'bg-success' : 'bg-warning'}`} />
            <span className="flex-1 truncate">{lastResult.explanation}</span>
            {lastResult.graph.nodes.length > 0 && (
              <span className="text-micro text-foreground shrink-0">
                {lastResult.graph.nodes.length} 节点 · {lastResult.graph.edges.length} 连线
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
