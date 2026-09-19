import type { ExecutionResult } from '@tongqu/workflow-core';

interface RunStatusToolbarProps {
  executing: boolean;
  executionResult: ExecutionResult | null;
  hasNodeStatuses: boolean;
  onRun: () => void;
  onClearStatuses: () => void;
}

/**
 * 顶部胶囊工具栏 — 运行按钮 + 完成统计 + 清除状态按钮
 *
 * 出现条件：始终显示运行按钮；executionResult 非 null 时显示耗时统计；
 * hasNodeStatuses 时显示"清除状态"。
 */
export default function RunStatusToolbar({
  executing,
  executionResult,
  hasNodeStatuses,
  onRun,
  onClearStatuses,
}: RunStatusToolbarProps) {
  return (
    <div className="absolute top-4 left-1/2 -translate-x-1/2 z-floating flex items-center gap-2 px-3 py-1.5 rounded-full bg-card/90 backdrop-blur-md border border-border shadow-elevation-2">
      <button
        type="button"
        onClick={onRun}
        disabled={executing}
        className="flex items-center gap-1.5 px-3 py-1 rounded-full text-caption font-medium text-primary-foreground bg-primary hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors duration-base"
      >
        {executing ? (
          <>
            <span className="inline-block w-2 h-2 rounded-full bg-primary-foreground animate-pulse" />
            执行中…
          </>
        ) : (
          <>
            <span className="text-xs">▶</span>
            运行
          </>
        )}
      </button>
      {executionResult && (
        <span className="text-micro text-muted-foreground">
          完成 {executionResult.durationMs.toFixed(0)}ms ·
          {executionResult.logs.filter((l) => l.level === 'error').length} 错误 ·
          {executionResult.logs.filter((l) => l.level === 'info').length} 节点
        </span>
      )}
      {hasNodeStatuses && (
        <button
          type="button"
          onClick={onClearStatuses}
          className="text-micro text-muted-foreground hover:text-foreground px-2 py-0.5 rounded-full hover:bg-secondary transition-colors"
          title="清除节点状态高亮"
          data-testid="clear-node-statuses"
        >
          清除状态
        </button>
      )}
    </div>
  );
}