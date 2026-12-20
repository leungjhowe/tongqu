import { useState, useCallback, useRef, useEffect } from 'react';
import { MessageSquare, Loader2, Send, AlertCircle, Check } from 'lucide-react';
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
  /**
   * 把 AI 编译结果落盘。
   *
   * `previousGraph` 传入时，接收方应把 AI 漏掉的原有节点补回来 ——
   * 增量修改场景下 LLM 可能只回传了部分节点。
   */
  onCompile: (
    graph: WorkflowGraph,
    explanation: string,
    previousGraph?: WorkflowGraph,
  ) => void;
  /** 默认经纬度（地图节点用），未传则用东莞 */
  mapCenter?: [number, number];
  /** 当前图不为空时，问是否追加还是替换 */
  hasExistingNodes: boolean;
  /**
   * 画布上现有的图 —— 传给编译器做**增量修改**。
   *
   * 不传的话编译器看不到画布上有什么，用户说「把飞线调粗一点」
   * 会被当成新建请求，原有的数据节点直接丢。
   */
  currentGraph?: WorkflowGraph;
  /** 从首页带过来的任务描述，在工作区首次打开时恢复到输入框。 */
  initialPrompt?: unknown;
  /** 隐藏（编辑器展开时让位） */
  hidden?: boolean;
}

export default function GlobalChatBar({
  onCompile,
  mapCenter = [113.74, 22.81],
  hasExistingNodes,
  currentGraph,
  initialPrompt,
  hidden = false,
}: GlobalChatBarProps) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<CompileResult | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (typeof initialPrompt === 'string' && initialPrompt.trim()) {
      setText(initialPrompt.trim());
    }
  }, [initialPrompt]);

  // 快捷键：聚焦
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Cmd/Ctrl + K → 聚焦
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        if (!inputRef.current || inputRef.current.closest('[aria-hidden="true"]')) return;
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
        // 画布上已有图 → 走增量修改模式（保留用户原有节点）
        existingGraph: currentGraph,
      });
      setLastResult(result);
      onCompile(result.graph, result.explanation, currentGraph);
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
  }, [text, busy, onCompile, mapCenter, currentGraph]);

  if (hidden) return null;

  const failed = lastResult?.graph.id === 'err';
  return (
    <div className="workflow-composer" data-testid="global-chat-bar">
      <div className="workflow-composer__surface">
        <div className="workflow-composer__meta">
          <span><MessageSquare size={14} aria-hidden />{hasExistingNodes ? '调整工作流' : '描述分析任务'}</span>
          <span className="workflow-composer__shortcut"><kbd>⌘ / Ctrl K</kbd> 聚焦</span>
        </div>
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }}
          className="workflow-composer__form" aria-busy={busy}>
          <input ref={inputRef} type="text" value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={hasExistingNodes ? '描述要调整的节点或分析步骤…' : '例如：导入 GPS 数据，分析并绘制热力图…'}
            disabled={busy} aria-label="描述或修改工作流" data-testid="global-chat-input" />
          <button type="submit" disabled={busy || !text.trim()}
            className="ui-button ui-button--primary ui-button--sm"
            aria-label={busy ? '正在生成工作流草案' : '生成工作流草案'} data-testid="global-chat-submit">
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
            <span>{busy ? '生成中' : '生成草案'}</span>
          </button>
        </form>
        {lastResult && (
          <div className="workflow-composer__result" role={failed ? 'alert' : 'status'}>
            {failed ? <AlertCircle size={14} className="text-destructive" aria-hidden /> : <Check size={14} className="text-success" aria-hidden />}
            <span className={failed ? 'text-destructive' : ''}>
              {lastResult.explanation}
              {lastResult.graph.nodes.length > 0 && <span className="workflow-composer__counts"> · {lastResult.graph.nodes.length} 节点 · {lastResult.graph.edges.length} 连线</span>}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
