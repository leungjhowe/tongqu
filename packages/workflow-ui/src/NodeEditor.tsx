import NodeHeading from './NodeHeading';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Handle, Position, NodeResizeControl } from '@xyflow/react';
import type { NodeEditorData } from './WorkflowCanvas';
import { NodeStatusBadge, getNodeBorderClass } from './NodeStatusBadge';
import { resolveNodeText, fitFontRatio, fitNodeTextPadding, BASE_FONT_RATIO } from './nodeText';
import { markdownToHtml } from './markdownHtml';

interface NodeEditorProps extends NodeEditorData {
  nodeType?: string;
}

/** 把 contentEditable 的 DOM 内容序列化回 Markdown 文本（WYSIWYG 编辑后保存） */
function serializeEditable(root: HTMLElement): string {
  const blocks: string[] = [];
  let buf = '';

  const flushBuf = () => {
    if (buf.trim()) blocks.push(buf.trimEnd());
    buf = '';
  };

  // 内联序列化：strong → **，em → *，code → `，br → 换行
  const inline = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const kids = Array.from(el.childNodes).map(inline).join('');
    switch (tag) {
      case 'strong': case 'b': return `**${kids}**`;
      case 'em': case 'i': return `*${kids}*`;
      case 'code': return `\`${kids}\``;
      case 'br': return '\n';
      default: return kids;
    }
  };

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) { buf += node.textContent ?? ''; return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === 'ul' || tag === 'ol') {
      flushBuf();
      const ordered = tag === 'ol';
      Array.from(el.children).forEach((li, i) => {
        blocks.push(`${ordered ? `${i + 1}.` : '-'} ${inline(li)}`);
      });
      return;
    }
    if (/^h[1-6]$/.test(tag)) {
      flushBuf();
      blocks.push(`${'#'.repeat(Math.min(Number(tag[1]), 3))} ${inline(el)}`);
      return;
    }
    if (tag === 'p' || tag === 'div') {
      const txt = inline(el);
      if (txt.trim()) { flushBuf(); blocks.push(txt); }
      return;
    }
    Array.from(el.childNodes).forEach(walk);
  };

  Array.from(root.childNodes).forEach(walk);
  flushBuf();
  return blocks.join('\n').trim();
}

function TextSkeleton({ nodeWidth }: { nodeWidth: number }) {
  const h = nodeWidth * 0.05;
  return (
    <div className="flex flex-col gap-2.5" style={{ padding: `${nodeWidth * 0.14}px` }}>
      <div className="animate-pulse rounded-md bg-muted-foreground/30" style={{ height: `${h}px`, width: '70%' }} />
      <div className="animate-pulse rounded-md bg-muted-foreground/30" style={{ height: `${h}px`, width: '95%', animationDelay: '120ms' }} />
      <div className="animate-pulse rounded-md bg-muted-foreground/30" style={{ height: `${h}px`, width: '80%', animationDelay: '240ms' }} />
      <div className="animate-pulse rounded-md bg-muted-foreground/30" style={{ height: `${h}px`, width: '88%', animationDelay: '360ms' }} />
      <div className="animate-pulse rounded-md bg-muted-foreground/30" style={{ height: `${h}px`, width: '60%', animationDelay: '480ms' }} />
      <div className="animate-pulse rounded-md bg-muted-foreground/30" style={{ height: `${h}px`, width: '75%', animationDelay: '600ms' }} />
    </div>
  );
}

const MIN_SIZE = 200;
const MAX_SIZE = 800;

function NodeEditorImpl(props: NodeEditorProps) {
  const { title, params, active, onWidthChange, onContentChange, pending, status, output, type } = props;
  const nodeWidth = (params.width as number | undefined) ?? 325;
  const [editing, setEditing] = useState(false);
  /** 编辑态冻结的正文 HTML —— 编辑期间不随后续产出刷新 */
  const [editHtml, setEditHtml] = useState('');
  const editableRef = useRef<HTMLDivElement>(null);
  const cancelEditRef = useRef(false);

  /**
   * 用户手动编辑过卡片后，本次产出不再覆盖编辑结果；
   * 等下一次运行（output 变化）再恢复「显示产出」。
   */
  const [dismissedOutput, setDismissedOutput] = useState<unknown>(undefined);
  const outputDismissed = output !== undefined && dismissedOutput === output;
  const { text: content, source: textSource } = resolveNodeText({
    output,
    paramsContent: params.content,
    title,
    type,
    outputDismissed,
  });

  // 新一次运行的产出到了 → 撤销上次的「忽略产出」
  useEffect(() => {
    if (dismissedOutput !== undefined && dismissedOutput !== output) {
      setDismissedOutput(undefined);
    }
  }, [output, dismissedOutput]);

  // 长产出自动缩字号，尽量完整落在方形卡片里
  const fontRatio = fitFontRatio(content.length);
  const fontSize = nodeWidth * fontRatio;
  const textPadding = fitNodeTextPadding(nodeWidth, content.length);
  /** 字号已被压缩 → 说明文本超出居中可视区，改为顶对齐避免上下都被裁 */
  const isLongText = fontRatio < BASE_FONT_RATIO;

  /**
   * 卡片正文 HTML。
   *
   * 必须走 dangerouslySetInnerHTML 而不是 React children：contentEditable
   * 由 React 托管子节点时，用户一敲键盘 DOM 就和虚拟树脱节，失焦卸载时
   * React 调 removeChild 会抛「node to be removed is not a child of this node」。
   * markdownToHtml 内部已做 HTML 转义，AI 产出里的标签不会被执行。
   */
  const contentHtml = useMemo(() => markdownToHtml(content, fontSize), [content, fontSize]);

  const handleResize = useCallback((_event: any, resizeParams: { width: number; height: number }) => {
    const size = Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.max(resizeParams.width, resizeParams.height))));
    onWidthChange?.(size);
  }, [onWidthChange]);

  const startEditing = useCallback(() => {
    cancelEditRef.current = false;
    // 进入编辑时冻结正文 HTML：编辑期间若上游又推来新产出，
    // 不能把用户正在改的 DOM 冲掉。
    setEditHtml(markdownToHtml(content, fontSize));
    setEditing(true);
    requestAnimationFrame(() => {
      const el = editableRef.current;
      if (!el) return;
      el.focus();
      // 全选，方便直接覆盖
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    });
  }, [content, fontSize]);

  const commitEdit = useCallback(() => {
    setEditing(false);
    if (cancelEditRef.current) { cancelEditRef.current = false; return; }
    const el = editableRef.current;
    if (!el) return;
    const next = serializeEditable(el);
    // 产出模式下用户没改内容 → 不写回，避免把 output 固化成 params.content
    if (next === content) return;
    if (textSource === 'output') {
      // 用户在产出上直接改：固化进 params.content，本次产出不再覆盖
      setDismissedOutput(output);
    }
    onContentChange?.(next);
  }, [content, onContentChange, output, textSource]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cancelEditRef.current = true;
      setEditing(false);
    } else if (e.key === 'Enter' && !e.shiftKey) {
      // WYSIWYG：自然换行，避免浏览器插入 div 块级
      e.preventDefault();
      document.execCommand('insertLineBreak');
    } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      commitEdit();
    }
  }, [commitEdit]);

  return (
    <div
      className={`workflow-node group relative aspect-square bg-card text-card-foreground rounded-xl border transition-all duration-base ${getNodeBorderClass(status, active, pending)}`}
      style={{ width: `${nodeWidth}px` }}
    >
      {pending && <div className="workflow-node__pending" role="status" aria-label="正在处理节点" />}
      <NodeHeading title={title} type={type} />
      <NodeStatusBadge status={status} />
      <NodeResizeControl position="top-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tl" /></NodeResizeControl>
      <NodeResizeControl position="top-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tr" /></NodeResizeControl>
      <NodeResizeControl position="bottom-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="bl" /></NodeResizeControl>
      <NodeResizeControl position="bottom-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="br" /></NodeResizeControl>
      <Handle type="source" position={Position.Left} id="l" className="node-handle-area node-handle-area-left"><div className="node-handle-plus node-handle-plus-left"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="M5 12h14" /></svg></div></Handle>
      <Handle type="source" position={Position.Right} id="r" className="node-handle-area node-handle-area-right"><div className="node-handle-plus node-handle-plus-right"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="M5 12h14" /></svg></div></Handle>
      <Handle type="target" position={Position.Left} id="l" className="!w-0 !h-0 !min-w-0 !min-h-0 !bg-transparent !border-0 !opacity-0 !pointer-events-none" />
      <Handle type="target" position={Position.Right} id="r" className="!w-0 !h-0 !min-w-0 !min-h-0 !bg-transparent !border-0 !opacity-0 !pointer-events-none" />
      <div className="workflow-node__text flex items-center justify-center cursor-text overflow-hidden relative z-10" style={{ padding: `${textPadding}px` }} onDoubleClick={startEditing}>
        {editing ? (
          <div
            ref={editableRef}
            contentEditable
            suppressContentEditableWarning
            onBlur={commitEdit}
            onKeyDown={handleKeyDown}
            // nodrag / nowheel：编辑态下拖选文字不能拖走节点，滚轮要滚正文而不是缩放画布。
            // React Flow 的拖拽 filter 用 hasSelector 从 target 往上找 .nodrag，
            // 所以挂在可编辑元素自己身上就够了。
            className="nodrag nowheel w-full h-full overflow-y-auto outline-none text-left"
            style={{ fontSize: `${fontSize}px`, lineHeight: '1.6', color: 'hsl(var(--foreground))' }}
            dangerouslySetInnerHTML={{ __html: editHtml }}
          />
        ) : pending ? (
          <TextSkeleton nodeWidth={nodeWidth} />
        ) : content.trim() ? (
          <div
            className={`pointer-events-none overflow-hidden text-left ${isLongText ? 'self-start' : ''}`}
            data-text-source={textSource}
            style={{ fontSize: `${fontSize}px`, color: 'hsl(var(--foreground))', width: '100%', maxHeight: '100%' }}
            dangerouslySetInnerHTML={{ __html: contentHtml }}
          />
        ) : (
          <p className="pointer-events-none" style={{ fontSize: `${nodeWidth * BASE_FONT_RATIO}px`, lineHeight: '1.5', color: 'hsl(var(--muted-foreground) / 0.5)', fontStyle: 'italic' }}>空</p>
        )}
      </div>
    </div>
  );
}

export default memo(NodeEditorImpl);
