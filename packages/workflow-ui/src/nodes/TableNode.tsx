import NodeHeading from '../NodeHeading';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Handle, Position, NodeResizeControl } from '@xyflow/react';
import type { NodeExecutionStatus } from '@tongqu/workflow-core';
import { NodeStatusBadge, getNodeBorderClass } from '../NodeStatusBadge';
import {
  extractRows,
  resolveColumns,
  resolvePageSize,
  calcPageCount,
  clampPage,
  slicePage,
  formatCell,
  isNumericCell,
  emptyText,
} from '../viewData';

interface TableNodeProps {
  title: string;
  params: Record<string, unknown>;
  active: boolean;
  /** 节点执行产出 — view.ts 的 `{type:'view', viewType, data}` */
  output?: unknown;
  pending?: boolean;
  status?: NodeExecutionStatus;
  onWidthChange: (w: number) => void;
}

const MIN_SIZE = 200;
const MAX_SIZE = 800;

function TableNodeImpl(props: TableNodeProps) {
  const { params, active, pending, status, onWidthChange, output } = props;
  const nodeWidth = (params.width as number) ?? 325;

  const handleResize = useCallback(
    (_e: unknown, p: { width: number; height: number }) => {
      const size = Math.round(
        Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.max(p.width, p.height))),
      );
      onWidthChange?.(size);
    },
    [onWidthChange],
  );

  const extracted = useMemo(() => extractRows(output), [output]);
  const columns = useMemo(
    () => (extracted.ok ? resolveColumns(extracted.rows, params) : []),
    [extracted, params],
  );
  const pageSize = useMemo(() => resolvePageSize(params), [params]);

  const totalRows = extracted.ok ? extracted.rows.length : 0;
  const pageCount = calcPageCount(totalRows, pageSize);

  const [page, setPage] = useState(1);

  // 数据量变化（重新 Run / 换上游）时回到第 1 页，避免停在不存在的页上
  useEffect(() => {
    setPage(1);
  }, [totalRows, pageSize]);

  const safePage = clampPage(page, pageCount);
  const pageRows = useMemo(
    () => (extracted.ok ? slicePage(extracted.rows, safePage, pageSize) : []),
    [extracted, safePage, pageSize],
  );

  const canRender = extracted.ok && columns.length > 0;

  return (
    <div
      className={`workflow-node group relative aspect-square bg-card text-card-foreground rounded-xl border transition-all duration-base ${getNodeBorderClass(status, active, pending)}`}
      style={{ width: `${nodeWidth}px` }}
    >
      {pending && <div className="workflow-node__pending" role="status" aria-label="正在处理节点" />}
      <NodeStatusBadge status={status} />
      <NodeResizeControl position="top-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tl" /></NodeResizeControl>
      <NodeResizeControl position="top-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tr" /></NodeResizeControl>
      <NodeResizeControl position="bottom-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="bl" /></NodeResizeControl>
      <NodeResizeControl position="bottom-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="br" /></NodeResizeControl>
      <Handle type="source" position={Position.Right} id="r" className="node-handle-area node-handle-area-right"><div className="node-handle-plus node-handle-plus-right"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="M5 12h14" /></svg></div></Handle>
      <Handle type="target" position={Position.Left} id="l" className="!w-0 !h-0 !min-w-0 !min-h-0 !bg-transparent !border-0 !opacity-0 !pointer-events-none" />

      {/* 表格内容区 */}
      <div className="absolute inset-0 flex flex-col overflow-hidden rounded-[11px] z-10">
        <NodeHeading title={props.title} type="table" detail={canRender ? `${totalRows} 行` : undefined} />

        {canRender ? (
          <>
            {/* 表体 — 横向可滚动，表头固定。nowheel：表体自己要能滚，滚轮不该缩放画布 */}
            <div className="flex-1 min-h-0 overflow-auto nowheel">
              <table className="w-full border-collapse text-micro">
                <thead className="sticky top-0 z-10 bg-card">
                  <tr className="border-b border-border">
                    {columns.map((col) => (
                      <th
                        key={col}
                        className="px-1.5 py-1 text-left font-medium text-muted-foreground whitespace-nowrap truncate max-w-[90px]"
                        title={col}
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((row, idx) => (
                    <tr
                      key={idx}
                      className="border-b border-border/40 last:border-b-0 hover:bg-secondary/40"
                    >
                      {columns.map((col) => {
                        const v = row[col];
                        const numeric = isNumericCell(v);
                        return (
                          <td
                            key={col}
                            className={`px-1.5 py-0.5 whitespace-nowrap truncate max-w-[90px] ${
                              numeric
                                ? 'text-right tabular-nums'
                                : 'text-left'
                            }`}
                            title={formatCell(v)}
                          >
                            {formatCell(v)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 分页栏 — 仅多页时显示 */}
            {pageCount > 1 && (
              <div className="shrink-0 flex items-center justify-between gap-1 px-2 py-1 border-t border-border text-micro text-muted-foreground">
                {/* nodrag：在按钮上按下再松开、不点击，之后移动鼠标不该拖走节点。
                    React Flow 的拖拽 filter 用 hasSelector 从 target 往上找 .nodrag。 */}
                <button
                  type="button"
                  onClick={() => setPage(clampPage(safePage - 1, pageCount))}
                  disabled={safePage <= 1}
                  className="nodrag px-1.5 py-0.5 rounded border border-border disabled:opacity-40 hover:bg-secondary transition-colors"
                  aria-label="上一页"
                >
                  上一页
                </button>
                <span className="tabular-nums">
                  {safePage} / {pageCount}
                </span>
                <button
                  type="button"
                  onClick={() => setPage(clampPage(safePage + 1, pageCount))}
                  disabled={safePage >= pageCount}
                  className="nodrag px-1.5 py-0.5 rounded border border-border disabled:opacity-40 hover:bg-secondary transition-colors"
                  aria-label="下一页"
                >
                  下一页
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-1 text-muted-foreground">
            <span className="text-xs">
              {extracted.ok ? '无列可显示' : emptyText(extracted.reason)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export default memo(TableNodeImpl);
