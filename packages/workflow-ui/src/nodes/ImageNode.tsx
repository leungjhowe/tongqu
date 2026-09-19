import { memo, useCallback, useRef } from 'react';
import { Handle, Position, NodeResizeControl } from '@xyflow/react';
import type { NodeExecutionStatus } from '@tongqu/workflow-core';
import { NodeStatusBadge, getNodeBorderClass } from '../NodeStatusBadge';

interface ImageNodeProps {
  title: string;
  params: Record<string, unknown>;
  hover: boolean;
  active: boolean;
  pending?: boolean;
  status?: NodeExecutionStatus;
  onWidthChange: (w: number) => void;
  onContentChange: (v: string) => void;
}

const MIN_SIZE = 200;
const MAX_SIZE = 800;

function ImageNodeImpl(props: ImageNodeProps) {
  const { title, params, active, pending, status, onWidthChange, onContentChange } = props;
  const nodeWidth = (params.width as number) ?? 325;
  const src = (params.src as string) ?? '';
  const fileRef = useRef<HTMLInputElement>(null);

  const handleResize = useCallback((_e: any, p: { width: number; height: number }) => {
    const size = Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.max(p.width, p.height))));
    onWidthChange?.(size);
  }, [onWidthChange]);

  const handleFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      onContentChange?.(JSON.stringify({ src: dataUrl, name: file.name, size: file.size, mimeType: file.type }));
    };
    reader.readAsDataURL(file);
  }, [onContentChange]);

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  }, [handleFile]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) handleFile(file);
  }, [handleFile]);

  return (
    <div className={`group relative aspect-square bg-card text-card-foreground rounded-xl border transition-all duration-base ${getNodeBorderClass(status, active, pending)}`} style={{ width: `${nodeWidth}px` }}>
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
      {/* 左侧输入 handle — 接收上游节点 */}
      <Handle type="target" position={Position.Left} id="l" className="node-handle-area node-handle-area-left">
        <div className="node-handle-plus node-handle-plus-left">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="M5 12h14" /></svg>
        </div>
      </Handle>
      {/* 右侧输出 handle */}
      <Handle type="source" position={Position.Right} id="r" className="node-handle-area node-handle-area-right">
        <div className="node-handle-plus node-handle-plus-right">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="M5 12h14" /></svg>
        </div>
      </Handle>
      {/* 图片内容 — 占满节点 */}
      <div className="absolute inset-0 overflow-hidden rounded-[11px] z-10" onDrop={handleDrop} onDragOver={(e) => e.preventDefault()}>
        {src ? (
          <img src={src} alt={title} className="w-full h-full object-cover" />
        ) : (
          <div className="flex flex-col items-center justify-center h-full text-muted-foreground/50 gap-2 bg-secondary/30">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" /></svg>
            <span className="text-xs">拖拽图片到此处</span>
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleInputChange} />
      </div>
    </div>
  );
}

export default memo(ImageNodeImpl);
