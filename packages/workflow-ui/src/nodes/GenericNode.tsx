import NodeHeading from '../NodeHeading';
import { memo, useCallback } from 'react';
import { Handle, Position, NodeResizeControl } from '@xyflow/react';
import type { NodeExecutionStatus, WorkflowNode, NodeDataVersion } from '@tongqu/workflow-core';
import { NodeStatusBadge, getNodeBorderClass } from '../NodeStatusBadge';
import NodeParamsInline from '../NodeParamsInline';
import type { InlineHints } from '../nodeFieldHints';

interface GenericNodeProps {
  title: string;
  type?: WorkflowNode["type"];
  params: Record<string, unknown>;
  active: boolean;
  pending?: boolean;
  status?: NodeExecutionStatus;
  onWidthChange: (w: number) => void;
  onContentChange: (v: string) => void;
  icon: string;
  /** Legacy metadata props remain accepted for existing callers; heading icons use type. */
  color?: string;
  label: string;
  /** 节点内联参数编辑（ComfyUI 风格）— 参数常驻显示在节点内容区 */
  onParamsChange: (params: Record<string, unknown>) => void;
  fieldHints?: InlineHints | null;
  crsWarning?: string | null;
  versions?: NodeDataVersion[];
  onRestoreVersion?: (version: NodeDataVersion) => void;
}

const MIN_SIZE = 200;
const MAX_SIZE = 800;

function GenericNodeImpl(props: GenericNodeProps) {
  const {
    params,
    active,
    pending,
    status,
    onWidthChange,
    title,
    type,
    label,
    onParamsChange,
    fieldHints,
    crsWarning,
    versions,
    onRestoreVersion,
  } = props;
  const nodeWidth = (params.width as number) ?? 325;

  const handleResize = useCallback((_e: any, p: { width: number; height: number }) => {
    const size = Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.max(p.width, p.height))));
    onWidthChange?.(size);
  }, [onWidthChange]);

  return (
    <div className={`workflow-node group relative aspect-square bg-card text-card-foreground rounded-xl border transition-all duration-base ${getNodeBorderClass(status, active, pending)}`} style={{ width: `${nodeWidth}px` }}>
      {pending && <div className="workflow-node__pending" role="status" aria-label="正在处理节点" />}
      <NodeHeading title={title} type={type} detail={label} versions={versions} onRestoreVersion={onRestoreVersion} />
      <NodeStatusBadge status={status} />
      <NodeResizeControl position="top-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tl" /></NodeResizeControl>
      <NodeResizeControl position="top-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tr" /></NodeResizeControl>
      <NodeResizeControl position="bottom-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="bl" /></NodeResizeControl>
      <NodeResizeControl position="bottom-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="br" /></NodeResizeControl>
      <Handle type="source" position={Position.Right} id="r" className="node-handle-area node-handle-area-right"><div className="node-handle-plus node-handle-plus-right"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="M5 12h14" /></svg></div></Handle>
      <Handle type="target" position={Position.Left} id="l" className="!w-0 !h-0 !min-w-0 !min-h-0 !bg-transparent !border-0 !opacity-0 !pointer-events-none" />
      {/* 内容区 —— 参数**常驻显示**（不需要点击切换）
          ComfyUI 风格：节点本体就是「图标 + 参数行」，一眼看清这个节点配了什么。
          顶部留一行小图标做类型辨识，下方是参数列表。 */}
      <div
        className="workflow-node__params flex overflow-hidden relative z-10"
        style={{ padding: `${nodeWidth * 0.06}px` }}
      >
        <div className="w-full flex flex-col min-h-0">
          {/* 参数区 —— 常驻 */}
          <div className="flex-1 min-h-0 overflow-y-auto" data-testid="generic-node-params">
            <NodeParamsInline
              node={{ id: '', type: 'text', title: '', params }}
              onChange={onParamsChange}
              hints={fieldHints}
              crsWarning={crsWarning}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export default memo(GenericNodeImpl);
