import { useMemo } from "react";
import { History, Trash2, RotateCcw, Clock } from "lucide-react";
import type { WorkflowGraph } from "@tongqu/workflow-core";

/** 操作类型 — 用于历史条目分类 + 描述文案 */
export type HistoryType =
  | "add-node"
  | "update-node"
  | "delete-node"
  | "add-edge"
  | "delete-edge"
  | "compile"
  | "other";

/** 历史条目 */
export interface HistoryEntry {
  id: string;
  ts: number;
  type: HistoryType;
  description: string;
  /** 可选 — 该操作发生时的 graph 快照，用于恢复 */
  snapshot?: WorkflowGraph;
}

export interface HistoryPanelProps {
  history: HistoryEntry[];
  onRestore: (entry: HistoryEntry) => void;
  onClear: () => void;
}

const TYPE_LABEL: Record<HistoryType, string> = {
  "add-node": "新增节点",
  "update-node": "编辑节点",
  "delete-node": "删除节点",
  "add-edge": "新增连线",
  "delete-edge": "删除连线",
  compile: "AI 编译",
  other: "其他",
};

/** 时间戳 → 本地友好显示（HH:MM:SS） */
function formatTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 历史面板 — 操作记录列表（最新在前），可恢复、可清空 */
export default function HistoryPanel({
  history,
  onRestore,
  onClear,
}: HistoryPanelProps) {
  // 最新在前
  const ordered = useMemo(
    () => [...history].sort((a, b) => b.ts - a.ts),
    [history]
  );

  return (
    <div className="workflow-flyout ui-panel w-[min(360px,calc(100vw-5rem))]">
      {/* 标题栏 */}
      <div className="workflow-flyout__header">
        <div className="workflow-flyout__heading">
          <History className="w-3.5 h-3.5 text-muted-foreground" />
          <span>操作历史</span>
          <span className="workflow-flyout__meta tabular-nums">
            ({history.length}/50)
          </span>
        </div>
        {history.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="flex items-center gap-1 text-micro text-muted-foreground hover:text-destructive transition-colors duration-fast"
            aria-label="清空历史"
            title="清空历史"
          >
            <Trash2 className="w-3 h-3" />
            清空
          </button>
        )}
      </div>

      {/* 列表 */}
      <div className="workflow-flyout__list">
        {ordered.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <Clock className="w-5 h-5 text-muted-foreground mx-auto mb-1.5" />
            <p className="text-micro text-muted-foreground">暂无操作记录</p>
          </div>
        ) : (
          ordered.map((entry, i) => {
            const isFirst = i === 0;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => onRestore(entry)}
                className={
                  "workflow-flyout__row " +
                  (isFirst ? "bg-secondary/30" : "")
                }
                title={entry.snapshot ? "点击恢复到该状态" : "该条记录没有可恢复的快照"}
                disabled={!entry.snapshot}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-caption font-medium text-foreground truncate">
                      {TYPE_LABEL[entry.type]}
                    </span>
                  </div>
                  <div className="workflow-flyout__meta truncate mt-0.5" title={entry.description}>
                    {entry.description}
                  </div>
                </div>
                <div className="shrink-0 flex items-center gap-1.5">
                  {entry.snapshot && (
                    <RotateCcw className="w-3 h-3 text-muted-foreground" />
                  )}
                  <span className="workflow-flyout__meta tabular-nums">
                    {formatTime(entry.ts)}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* 底部提示 */}
      <div className="workflow-flyout__footer">
        {ordered.length > 0
          ? "点击历史条目恢复到该状态"
          : "执行操作后这里会显示记录"}
      </div>
    </div>
  );
}
