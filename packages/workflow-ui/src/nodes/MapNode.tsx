import { memo, useCallback } from 'react';
import { Handle, Position, NodeResizeControl } from '@xyflow/react';
import { Maximize2 } from 'lucide-react';
import type { NodeExecutionStatus } from '@tongqu/workflow-core';
import { NodeStatusBadge, getNodeBorderClass } from '../NodeStatusBadge';

interface MapNodeProps {
  title: string;
  params: Record<string, unknown>;
  hover: boolean;
  active: boolean;
  pending?: boolean;
  status?: NodeExecutionStatus;
  onWidthChange: (w: number) => void;
  onContentChange: (v: string) => void;
  /** 双击节点触发（跳转到全屏地图） */
  onMaximize?: () => void;
}

const MIN_SIZE = 200;
const MAX_SIZE = 800;

function MapNodeImpl(props: MapNodeProps) {
  const { title, params, active, pending, status, onWidthChange, onMaximize } = props;
  const nodeWidth = (params.width as number) ?? 325;
  const layers = (params.layers as unknown[]) ?? [];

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
      <NodeStatusBadge status={status} position="top-left" />
      <NodeResizeControl position="top-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tl" /></NodeResizeControl>
      <NodeResizeControl position="top-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tr" /></NodeResizeControl>
      <NodeResizeControl position="bottom-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="bl" /></NodeResizeControl>
      <NodeResizeControl position="bottom-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="br" /></NodeResizeControl>
      <Handle type="source" position={Position.Right} id="r" className="node-handle-area node-handle-area-right"><div className="node-handle-plus node-handle-plus-right"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="M5 12h14" /></svg></div></Handle>
      <Handle type="target" position={Position.Left} id="l" className="!w-0 !h-0 !min-w-0 !min-h-0 !bg-transparent !border-0 !opacity-0 !pointer-events-none" />
      {/* 放大按钮 — hover/active 时浮现，点击触发 onMaximize */}
      {onMaximize && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onMaximize();
          }}
          onMouseDown={(e) => e.stopPropagation()}
          aria-label="放大到全屏地图"
          title="放大到全屏地图"
          data-testid="map-node-maximize"
          className={`absolute top-2 right-2 z-30 p-1.5 rounded-md bg-background/90 hover:bg-background text-foreground border border-border shadow-elevation-1 transition-opacity duration-base ${active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      )}
      <div
        className="flex items-center justify-center h-full overflow-hidden relative z-10 rounded-[11px] cursor-pointer"
        style={{ background: 'linear-gradient(135deg, #1a365d 0%, #2d3748 100%)' }}
        onDoubleClick={(e) => {
          if (onMaximize) {
            e.stopPropagation();
            onMaximize();
          }
        }}
      >
        {/* 简化的地图占位 */}
        <div className="absolute inset-0 opacity-20" style={{ backgroundImage: 'url("data:image/svg+xml,%3Csvg width=\'40\' height=\'40\' viewBox=\'0 0 40 40\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cpath d=\'M0 20h40M20 0v40\' stroke=\'%23fff\' stroke-width=\'0.5\' opacity=\'0.3\'/%3E%3C/svg%3E")' }} />
        <div className="flex flex-col items-center gap-1 text-white/70 z-10">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /><path d="M12 2a15.3 15.3 0 0 0-4 10 15.3 15.3 0 0 0 4 10 15.3 15.3 0 0 0 4-10 15.3 15.3 0 0 0-4-10z" /></svg>
          <span className="text-[10px]">{layers.length} 个图层</span>
        </div>
      </div>
    </div>
  );
}

export default memo(MapNodeImpl);
