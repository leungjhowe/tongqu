import { useEffect, useState, useRef } from 'react';

interface EdgeScissorsProps {
  onDeleteEdge: (edgeId: string) => void;
  containerRef: React.RefObject<HTMLElement | null>;
}

interface ScissorsState {
  x: number;
  y: number;
  edgeId: string;
}

export default function EdgeScissors({ onDeleteEdge, containerRef }: EdgeScissorsProps) {
  const [scissors, setScissors] = useState<ScissorsState | null>(null);
  const scissorsRef = useRef(scissors);
  scissorsRef.current = scissors;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onMouseMove = (e: MouseEvent) => {
      const target = e.target as Element;
      const edgeGroup = target.closest('.react-flow__edge');
      if (!edgeGroup) {
        if (scissorsRef.current) setScissors(null);
        return;
      }

      const isInteraction = target.classList.contains('react-flow__edge-interaction');
      const isPath = target.classList.contains('react-flow__edge-path');
      if (!isInteraction && !isPath) {
        if (scissorsRef.current) setScissors(null);
        return;
      }

      // 靠近 handle 区域时不显示剪刀
      const els = document.elementsFromPoint(e.clientX, e.clientY);
      if (els.some((el) => el.classList.contains('node-handle-area'))) {
        if (scissorsRef.current) setScissors(null);
        return;
      }

      const edgeId = edgeGroup.getAttribute('data-id');
      if (!edgeId) return;

      setScissors({ x: e.clientX, y: e.clientY, edgeId });
    };

    const onClick = (e: MouseEvent) => {
      const cur = scissorsRef.current;
      if (!cur) return;

      const target = e.target as Element;
      const edgeGroup = target.closest('.react-flow__edge');
      if (!edgeGroup) return;

      const isInteraction = target.classList.contains('react-flow__edge-interaction');
      const isPath = target.classList.contains('react-flow__edge-path');
      if (!isInteraction && !isPath) return;

      e.stopPropagation();
      e.preventDefault();
      onDeleteEdge(cur.edgeId);
      setScissors(null);
    };

    container.addEventListener('mousemove', onMouseMove);
    container.addEventListener('click', onClick, { capture: true });

    return () => {
      container.removeEventListener('mousemove', onMouseMove);
      container.removeEventListener('click', onClick, { capture: true });
    };
  }, [containerRef, onDeleteEdge]);

  if (!scissors) return null;

  return (
    <div
      className="pointer-events-none fixed z-50"
      style={{
        left: scissors.x,
        top: scissors.y,
        transform: 'translate(-50%, -50%)',
      }}
    >
      <div className="w-8 h-8 rounded-full bg-zinc-900/90 border border-zinc-600 flex items-center justify-center shadow-lg">
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="text-zinc-300"
          style={{ transform: 'rotate(-135deg)' }}
        >
          <circle cx="6" cy="6" r="3" />
          <circle cx="6" cy="18" r="3" />
          <line x1="20" y1="4" x2="8.12" y2="15.88" />
          <line x1="14.47" y1="14.48" x2="20" y2="20" />
          <line x1="8.12" y1="8.12" x2="12" y2="12" />
        </svg>
      </div>
    </div>
  );
}
