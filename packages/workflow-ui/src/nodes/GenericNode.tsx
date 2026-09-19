import { memo, useCallback } from 'react';
import { Handle, Position, NodeResizeControl } from '@xyflow/react';
import type { NodeExecutionStatus } from '@tongqu/workflow-core';
import { NodeStatusBadge, getNodeBorderClass } from '../NodeStatusBadge';

interface GenericNodeProps {
  title: string;
  params: Record<string, unknown>;
  hover: boolean;
  active: boolean;
  pending?: boolean;
  status?: NodeExecutionStatus;
  onWidthChange: (w: number) => void;
  onContentChange: (v: string) => void;
  icon: string;
  color: string;
  label: string;
}

const MIN_SIZE = 200;
const MAX_SIZE = 800;

function GenericNodeImpl(props: GenericNodeProps) {
  const { title, params, active, pending, status, onWidthChange, icon, color, label } = props;
  const nodeWidth = (params.width as number) ?? 325;

  const handleResize = useCallback((_e: any, p: { width: number; height: number }) => {
    const size = Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.max(p.width, p.height))));
    onWidthChange?.(size);
  }, [onWidthChange]);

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
      <Handle type="source" position={Position.Right} id="r" className="node-handle-area node-handle-area-right"><div className="node-handle-plus node-handle-plus-right"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="M5 12h14" /></svg></div></Handle>
      <Handle type="target" position={Position.Left} id="l" className="!w-0 !h-0 !min-w-0 !min-h-0 !bg-transparent !border-0 !opacity-0 !pointer-events-none" />
      <div className="flex items-center justify-center h-full overflow-hidden relative z-10" style={{ padding: `${nodeWidth * 0.1}px` }}>
        <div className="flex flex-col items-center gap-2">
          <span style={{ fontSize: `${nodeWidth * 0.12}px` }}>{icon}</span>
          <span className="text-xs text-muted-foreground">{label}</span>
        </div>
      </div>
    </div>
  );
}

export default memo(GenericNodeImpl);
