import { memo, useCallback, useRef, useState } from 'react';
import { Handle, Position, NodeResizeControl } from '@xyflow/react';
import type { NodeEditorData } from './WorkflowCanvas';
import { NodeStatusBadge, getNodeBorderClass } from './NodeStatusBadge';

interface NodeEditorProps extends NodeEditorData {
  nodeType?: string;
}

function renderMarkdown(text: string, fontSize: number): React.ReactNode {
  const lines = text.split('\n');
  const elements: React.ReactNode[] = [];
  let inList = false;
  const listItems: string[] = [];
  const flushList = () => {
    if (listItems.length > 0) {
      elements.push(
        <ul key={`list-${elements.length}`} style={{ fontSize, lineHeight: '1.6', paddingLeft: `${fontSize}px`, margin: `${fontSize * 0.2}px 0` }}>
          {listItems.map((item, i) => <li key={i} style={{ marginBottom: `${fontSize * 0.15}px` }}>{renderInline(item)}</li>)}
        </ul>
      );
      listItems.length = 0;
    }
    inList = false;
  };
  const renderInline = (t: string): React.ReactNode => {
    const parts: React.ReactNode[] = [];
    const regex = /(\*\*(.+?)\*\*|\*(.+?)\*|`(.+?)`)/g;
    let lastIdx = 0;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(t)) !== null) {
      if (match.index > lastIdx) parts.push(t.slice(lastIdx, match.index));
      if (match[2]) parts.push(<strong key={match.index}>{match[2]}</strong>);
      else if (match[3]) parts.push(<em key={match.index}>{match[3]}</em>);
      else if (match[4]) parts.push(<code key={match.index} style={{ background: 'hsl(var(--secondary))', padding: '0 4px', borderRadius: '4px', fontSize: `${fontSize * 0.85}px` }}>{match[4]}</code>);
      lastIdx = match.index + match[0].length;
    }
    if (lastIdx < t.length) parts.push(t.slice(lastIdx));
    return parts.length > 0 ? parts : t;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const hMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (hMatch) {
      flushList();
      const level = hMatch[1].length;
      const Tag = level === 1 ? 'h3' : level === 2 ? 'h4' : 'h5' as keyof JSX.IntrinsicElements;
      elements.push(<Tag key={`h-${i}`} style={{ fontSize: `${fontSize * (level === 1 ? 1.3 : level === 2 ? 1.15 : 1.05)}px`, fontWeight: 600, margin: `${fontSize * 0.3}px 0 ${fontSize * 0.15}px`, lineHeight: '1.4' }}>{renderInline(hMatch[2])}</Tag>);
      continue;
    }
    if (/^[-*]\s+/.test(line)) { if (!inList) { flushList(); inList = true; } listItems.push(line.replace(/^[-*]\s+/, '')); continue; }
    if (line.trim() === '') { flushList(); continue; }
    flushList();
    elements.push(<p key={`p-${i}`} style={{ fontSize, lineHeight: '1.6', margin: `${fontSize * 0.15}px 0` }}>{renderInline(line)}</p>);
  }
  flushList();
  return elements;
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
      Array.from(el.children).forEach((li) => blocks.push(`- ${inline(li)}`));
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
  const { title, params, hover, active, onWidthChange, onContentChange, pending, status } = props;
  const content = (params.content as string | undefined) ?? title ?? '';
  const nodeWidth = (params.width as number | undefined) ?? 325;
  const [editing, setEditing] = useState(false);
  const editableRef = useRef<HTMLDivElement>(null);
  const cancelEditRef = useRef(false);

  const handleResize = useCallback((_event: any, resizeParams: { width: number; height: number }) => {
    const size = Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.max(resizeParams.width, resizeParams.height))));
    onWidthChange?.(size);
  }, [onWidthChange]);

  const startEditing = useCallback(() => {
    cancelEditRef.current = false;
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
  }, []);

  const commitEdit = useCallback(() => {
    setEditing(false);
    if (cancelEditRef.current) { cancelEditRef.current = false; return; }
    const el = editableRef.current;
    if (!el) return;
    const next = serializeEditable(el);
    if (next !== content) onContentChange?.(next);
  }, [content, onContentChange]);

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
      className={`group relative aspect-square bg-card text-card-foreground rounded-xl border transition-all duration-base ${getNodeBorderClass(status, active, pending)}`}
      style={{ width: `${nodeWidth}px` }}
    >
      {pending && (
        <div className="absolute inset-0 rounded-xl pointer-events-none overflow-hidden z-20">
          <div className="absolute inset-[-2px] rounded-xl" style={{ background: 'conic-gradient(from 0deg, transparent, hsl(var(--primary)) 20%, transparent 40%)', animation: 'spin 3s linear infinite' }} />
          <div className="absolute inset-[1px] rounded-[11px] bg-card" />
        </div>
      )}
      <NodeStatusBadge status={status} />
      <NodeResizeControl position="top-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tl" /></NodeResizeControl>
      <NodeResizeControl position="top-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tr" /></NodeResizeControl>
      <NodeResizeControl position="bottom-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="bl" /></NodeResizeControl>
      <NodeResizeControl position="bottom-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="br" /></NodeResizeControl>
      <Handle type="source" position={Position.Left} id="l" className="node-handle-area node-handle-area-left"><div className="node-handle-plus node-handle-plus-left"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="M5 12h14" /></svg></div></Handle>
      <Handle type="source" position={Position.Right} id="r" className="node-handle-area node-handle-area-right"><div className="node-handle-plus node-handle-plus-right"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="M5 12h14" /></svg></div></Handle>
      <Handle type="target" position={Position.Left} id="l" className="!w-0 !h-0 !min-w-0 !min-h-0 !bg-transparent !border-0 !opacity-0 !pointer-events-none" />
      <Handle type="target" position={Position.Right} id="r" className="!w-0 !h-0 !min-w-0 !min-h-0 !bg-transparent !border-0 !opacity-0 !pointer-events-none" />
      <div className="flex items-center justify-center h-full cursor-text overflow-hidden relative z-10" style={{ padding: `${nodeWidth * 0.15}px` }} onDoubleClick={startEditing}>
        {editing ? (
          <div
            ref={editableRef}
            contentEditable
            suppressContentEditableWarning
            onBlur={commitEdit}
            onKeyDown={handleKeyDown}
            className="w-full h-full overflow-y-auto outline-none text-left"
            style={{ fontSize: `${nodeWidth * 0.07}px`, lineHeight: '1.6', color: 'hsl(var(--foreground))' }}
          >
            {renderMarkdown(content, nodeWidth * 0.07)}
          </div>
        ) : pending ? (
          <TextSkeleton nodeWidth={nodeWidth} />
        ) : content.trim() ? (
          <div className="pointer-events-none overflow-hidden" style={{ fontSize: `${nodeWidth * 0.07}px`, color: 'hsl(var(--foreground))', width: '100%', maxHeight: '100%' }}>{renderMarkdown(content, nodeWidth * 0.07)}</div>
        ) : (
          <p className="pointer-events-none" style={{ fontSize: `${nodeWidth * 0.07}px`, lineHeight: '1.5', color: 'hsl(var(--muted-foreground) / 0.5)', fontStyle: 'italic' }}>空</p>
        )}
      </div>
    </div>
  );
}

export default memo(NodeEditorImpl);
