import { useEffect, useRef, useState } from 'react';
import { useStore, getBezierPath, Position } from '@xyflow/react';

type Side = 'l' | 'r' | 't' | 'b';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

interface DrawState {
  sourceNodeId: string;
  sourceSide: Side;
  sourceHandleId: string;
  sourcePt: Point;
  cursor: Point;
  target?: {
    nodeId: string;
    side: Side;
    pt: Point;
    rect: Box;
  };
}

interface ConnectionOverlayProps {
  onConnect: (connection: {
    source: string;
    target: string;
    sourceHandle: string;
    targetHandle: string;
  }) => void;
  containerRef: React.RefObject<HTMLElement>;
}

const SNAP_DISTANCE = 60;

/** 从 handle id ('l'/'r'/'t'/'b') 提取方向 */
function sideFromHandleId(id: string | null | undefined): Side | null {
  if (!id) return null;
  if (id === 'l' || id === 'r' || id === 't' || id === 'b') return id;
  return null;
}

function getPointOnSide(box: Box, side: Side): Point {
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

/** 视口里找一个能接住 cursor 的非源节点（点到矩形距离） */
function findNearestNode(
  cursor: Point,
  excludeId: string,
  container: HTMLElement,
): { nodeId: string; rect: Box } | null {
  const els = container.querySelectorAll<HTMLElement>('.react-flow__node');
  let best: { nodeId: string; rect: Box; dist: number } | null = null;
  for (const el of els) {
    const id = el.dataset.id;
    if (!id || id === excludeId) continue;
    const r = el.getBoundingClientRect();
    const rect: Box = { x: r.x, y: r.y, width: r.width, height: r.height };
    const dx = Math.max(rect.x - cursor.x, 0, cursor.x - (rect.x + rect.width));
    const dy = Math.max(rect.y - cursor.y, 0, cursor.y - (rect.y + rect.height));
    const d = Math.hypot(dx, dy);
    if (!best || d < best.dist) best = { nodeId: id, rect, dist: d };
  }
  if (best && best.dist <= SNAP_DISTANCE) {
    return { nodeId: best.nodeId, rect: best.rect };
  }
  return null;
}

/** 从光标位置挑 target 节点最近边 */
function pickTargetSide(box: Box, cursor: Point): Side {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const dx = cursor.x - cx;
  const dy = cursor.y - cy;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'r' : 'l';
  return dy >= 0 ? 'b' : 't';
}

export default function ConnectionOverlay({
  onConnect,
  containerRef,
}: ConnectionOverlayProps) {
  const [draw, setDraw] = useState<DrawState | null>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const rafRef = useRef(0);
  // 用 ref 存 onConnect 避免 useEffect 因 parent 重渲染而重跑 → 拖拽中途断
  const onConnectRef = useRef(onConnect);
  onConnectRef.current = onConnect;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement;

      // **只**响应 hit-area handle 点击 — 不动节点本体（XYFlow 拖节点用）
      const handleEl = target.closest<HTMLElement>('.react-flow__handle');
      if (!handleEl) return;

      // handle id 必须是 'l'/'r'/'t'/'b'（hit-area handle），其他 invisible handle 忽略
      const handleId = handleEl.getAttribute('data-handleid');
      const sourceSide = sideFromHandleId(handleId);
      if (!sourceSide) return;

      const nodeEl = handleEl.closest<HTMLElement>('.react-flow__node');
      if (!nodeEl) return;
      const sourceNodeId = nodeEl.dataset.id;
      if (!sourceNodeId) return;

      const hr = handleEl.getBoundingClientRect();
      const nodeRect = nodeEl.getBoundingClientRect();
      const sourceBox: Box = {
        x: nodeRect.x,
        y: nodeRect.y,
        width: nodeRect.width,
        height: nodeRect.height,
      };
      const sourcePt = getPointOnSide(sourceBox, sourceSide);

      e.preventDefault();
      e.stopPropagation();
      setDraw({
        sourceNodeId,
        sourceSide,
        sourceHandleId: sourceSide,
        sourcePt,
        cursor: { x: e.clientX, y: e.clientY },
      });
    };

    container.addEventListener('pointerdown', onPointerDown, { capture: true });

    const onPointerMove = (e: PointerEvent) => {
      const cur = drawRef.current;
      if (!cur) return;
      const cursor = { x: e.clientX, y: e.clientY };
      const d = drawRef.current;
      if (!d) return;
      const nearest = findNearestNode(cursor, d.sourceNodeId, container);
      let target: DrawState['target'];
      if (nearest) {
        const side = pickTargetSide(nearest.rect, cursor);
        target = {
          nodeId: nearest.nodeId,
          side,
          pt: getPointOnSide(nearest.rect, side),
          rect: nearest.rect,
        };
      }
      const next = { ...d, cursor, target };
      drawRef.current = next;
      setDraw(next);
    };

    const onPointerUp = () => {
      const d = drawRef.current;
      if (!d) return;
      if (d.target && d.target.nodeId !== d.sourceNodeId) {
        onConnectRef.current({
          source: d.sourceNodeId,
          target: d.target.nodeId,
          sourceHandle: d.sourceHandleId,
          targetHandle: d.target.side,
        });
      }
      setDraw(null);
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    return () => {
      container.removeEventListener('pointerdown', onPointerDown, { capture: true });
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [containerRef]);

  if (!draw) return null;

  const targetPt = draw.target?.pt ?? draw.cursor;

  // 拖拽方向：source 和 target 都按相对位置动态算 → 曲线总是顺势绕
  const dx = targetPt.x - draw.sourcePt.x;
  const dy = targetPt.y - draw.sourcePt.y;
  const sourcePosition: Position =
    Math.abs(dx) >= Math.abs(dy)
      ? dx >= 0
        ? Position.Right
        : Position.Left
      : dy >= 0
        ? Position.Bottom
        : Position.Top;
  const targetPosition: Position =
    Math.abs(dx) >= Math.abs(dy)
      ? dx >= 0
        ? Position.Left
        : Position.Right
      : dy >= 0
        ? Position.Top
        : Position.Bottom;

  const [edgePath] = getBezierPath({
    sourceX: draw.sourcePt.x,
    sourceY: draw.sourcePt.y,
    targetX: targetPt.x,
    targetY: targetPt.y,
    sourcePosition,
    targetPosition,
  });

  return (
    <>
      {/* 拖拽中的连接线 — 曲线 */}
      <svg
        className="pointer-events-none fixed inset-0 z-floating"
        style={{ width: '100vw', height: '100vh' }}
      >
        <path
          d={edgePath}
          fill="none"
          stroke="hsl(var(--primary))"
          strokeWidth={2}
          strokeLinecap="round"
        />
      </svg>

      {draw.target && (
        <div
          className="pointer-events-none fixed z-floating"
          style={{
            left: draw.target.pt.x - 8,
            top: draw.target.pt.y - 8,
            transition: 'all 80ms cubic-bezier(0.2, 0, 0, 1)',
          }}
        >
          <div className="w-4 h-4 rounded-full border-2 border-primary animate-pulse" />
        </div>
      )}
    </>
  );
}