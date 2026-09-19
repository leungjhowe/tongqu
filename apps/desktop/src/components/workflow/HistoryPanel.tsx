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
    <div className="w-[320px] rounded-lg border border-border bg-card shadow-elevation-2 overflow-hidden">
      {/* 标题栏 */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border">
        <div className="flex items-center gap-2 text-body font-medium text-foreground">
          <History className="w-3.5 h-3.5 text-muted-foreground" />
          <span>历史</span>
          <span className="text-micro text-muted-foreground font-normal">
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
      <div className="max-h-[400px] overflow-y-auto">
        {ordered.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <Clock className="w-5 h-5 text-muted-foreground/40 mx-auto mb-1.5" />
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
                  "w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors duration-fast hover:bg-secondary/50 " +
                  (isFirst ? "bg-secondary/30" : "")
                }
                title={entry.snapshot ? "点击恢复到该状态" : "查看详情"}
              >
                <div
                  className={
                    "shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[10px] " +
                    (isFirst
                      ? "bg-primary/15 text-primary"
                      : "bg-secondary text-muted-foreground")
                  }
                >
                  {i + 1}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-body text-foreground truncate">
                      {TYPE_LABEL[entry.type]}
                    </span>
                  </div>
                  <div className="text-micro text-muted-foreground truncate mt-0.5">
                    {entry.description}
                  </div>
                </div>
                <div className="shrink-0 flex items-center gap-1.5">
                  {entry.snapshot && (
                    <RotateCcw className="w-3 h-3 text-muted-foreground/60" />
                  )}
                  <span className="text-micro text-muted-foreground/60 font-mono tabular-nums">
                    {formatTime(entry.ts)}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* 底部提示 */}
      <div className="px-3 py-1.5 border-t border-border text-micro text-muted-foreground/60">
        {ordered.length > 0
          ? "点击历史条目恢复到该状态"
          : "执行操作后这里会显示记录"}
      </div>
    </div>
  );
}
