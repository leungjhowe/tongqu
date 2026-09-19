import {
  Position,
  getBezierPath,
  useStore,
  type EdgeProps,
} from '@xyflow/react';

/**
 * Edge 颜色配置 — 支持主题/自定义
 */
export interface EdgeColors {
  active: string;
  inactive: string;
}

export const DEFAULT_EDGE_COLORS: EdgeColors = {
  active: 'hsl(var(--primary))',
  inactive: 'hsl(var(--muted-foreground) / 0.35)',
};

let _edgeColors: EdgeColors = DEFAULT_EDGE_COLORS;

export function setEdgeColors(colors: Partial<EdgeColors>) {
  _edgeColors = { ..._edgeColors, ...colors };
}

export function getEdgeColors(): EdgeColors {
  return _edgeColors;
}

/**
 * Floating edge — 完全绕过 XYFlow 默认 Handle 的视觉/位置。
 *
 * 端点位置由 edge 的 sourceHandle / targetHandle 决定方向（'l'/'r'/'t'/'b'），
 * 再从 store 读 source / target 节点的 positionAbsolute + measured 尺寸算出 bbox，
 * 把"方向 + bbox"映射到具体的 (x, y) 端点。
 */

type Side = 'l' | 'r' | 't' | 'b';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function useNodeBox(nodeId: string | null | undefined): Box | null {
  return useStore((s) => {
    if (!nodeId) return null;
    const n = s.nodeLookup.get(nodeId);
    if (!n) return null;
    const pos = (n as any).internals?.positionAbsolute ?? n.position ?? { x: 0, y: 0 };
    const w = (n as any).measured?.width ?? n.width ?? 325;
    const h = (n as any).measured?.height ?? n.height ?? w;
    return { x: pos.x, y: pos.y, width: w, height: h };
  });
}

function sideToPosition(side: Side): Position {
  switch (side) {
    case 'l':
      return Position.Left;
    case 'r':
      return Position.Right;
    case 't':
      return Position.Top;
    case 'b':
      return Position.Bottom;
  }
}

function getPointOnSide(box: Box, side: Side): { x: number; y: number } {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  switch (side) {
    case 'l':
      return { x: box.x, y: cy };
    case 'r':
      return { x: box.x + box.width, y: cy };
    case 't':
      return { x: cx, y: box.y };
    case 'b':
      return { x: cx, y: box.y + box.height };
  }
}

function autoSide(self: Box, other: Box): Side {
  const dx = other.x + other.width / 2 - (self.x + self.width / 2);
  const dy = other.y + other.height / 2 - (self.y + self.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 'r' : 'l';
  }
  return dy >= 0 ? 'b' : 't';
}

function sideFromHandle(id: string | null | undefined): Side | null {
  if (!id) return null;
  const m = id.match(/[lrtb]/);
  return m ? (m[0] as Side) : null;
}

export default function FloatingEdge({
  id,
  source,
  target,
  sourceHandleId,
  targetHandleId,
  style,
  markerEnd,
  selected,
}: EdgeProps) {
  const sourceBox = useNodeBox(source);
  const targetBox = useNodeBox(target);

  const isHighlighted = useStore((s) => {
    if (selected) return true;
    const srcNode = s.nodeLookup.get(source);
    const tgtNode = s.nodeLookup.get(target);
    const srcActive = srcNode?.selected || (srcNode as any)?.data?.active;
    const tgtActive = tgtNode?.selected || (tgtNode as any)?.data?.active;
    return !!(srcActive || tgtActive);
  });

  if (!sourceBox || !targetBox) return null;

  // 固定使用 handle 指定的方向，不做自动方向选择
  const sSide: Side = sideFromHandle(sourceHandleId) ?? 'r';
  const tSide: Side = sideFromHandle(targetHandleId) ?? 'l';

  const sourcePt = getPointOnSide(sourceBox, sSide);
  const targetPt = getPointOnSide(targetBox, tSide);

  const [edgePath] = getBezierPath({
    sourceX: sourcePt.x,
    sourceY: sourcePt.y,
    targetX: targetPt.x,
    targetY: targetPt.y,
    sourcePosition: sideToPosition(sSide),
    targetPosition: sideToPosition(tSide),
  });

  const colors = _edgeColors;
  const strokeColor = isHighlighted ? colors.active : colors.inactive;

  return (
    <g className="react-flow__edge-floating-group">
      {/* Invisible wider path for hover detection */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={20}
        className="react-flow__edge-interaction"
      />
      <path
        className="react-flow__edge-path"
        d={edgePath}
        style={{
          ...style,
          fill: 'none',
          stroke: strokeColor,
          strokeWidth: isHighlighted ? 3 : 2,
          strokeLinecap: 'round',
          transition: 'stroke 0.2s ease, stroke-width 0.2s ease',
        }}
      />
    </g>
  );
}