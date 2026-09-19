import type { ExecutionResult } from '@tongqu/workflow-core';

interface ExecutionLogPanelProps {
  result: ExecutionResult;
  onClose: () => void;
}

/**
 * 执行日志面板 — 右下角浮层
 *
 * 显示 executionResult.logs，按 level 着色（error 红 / warn 黄 / info 灰）。
 * 关闭时同时清空父组件的 nodeStatuses 高亮。
 */
export default function ExecutionLogPanel({ result, onClose }: ExecutionLogPanelProps) {
  return (
    <div className="absolute bottom-4 right-4 z-floating max-w-md w-80 rounded-lg border border-border bg-card/95 backdrop-blur-md shadow-elevation-2 overflow-hidden">
      <div className="px-3 py-2 flex items-center justify-between border-b border-border">
        <span className="text-caption font-medium text-foreground">执行日志</span>
        <button
          type="button"
          onClick={onClose}
          className="text-micro text-muted-foreground hover:text-foreground"
        >
          关闭
        </button>
      </div>
      <div className="max-h-52 overflow-y-auto p-2 space-y-1">
        {result.logs.length === 0 ? (
          <div className="text-micro text-muted-foreground italic">无日志</div>
        ) : (
          result.logs.map((log, idx) => (
            <div
              key={`${log.nodeId}-${idx}`}
              className={`text-micro px-2 py-0.5 rounded flex items-start gap-1.5 ${
                log.level === 'error'
                  ? 'bg-destructive/10 text-destructive'
                  : log.level === 'warn'
                    ? 'bg-warning/10 text-warning'
                    : 'text-muted-foreground'
              }`}
            >
              <span className="shrink-0">
                {log.level === 'error' ? '✗' : log.level === 'warn' ? '⚠' : '·'}
              </span>
              <span className="break-all">{log.message}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}