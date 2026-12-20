import type { ExecutionResult } from '@tongqu/workflow-core';
import { AlertTriangle, Check, Loader2, Play, RotateCcw } from 'lucide-react';

interface RunStatusToolbarProps {
  executing: boolean;
  executionResult: ExecutionResult | null;
  hasNodeStatuses: boolean;
  onRun: () => void;
  onClearStatuses: () => void;
}

export default function RunStatusToolbar({
  executing, executionResult, hasNodeStatuses, onRun, onClearStatuses,
}: RunStatusToolbarProps) {
  const hasErrors = executionResult?.logs.some((log) => log.level === 'error');
  return (
    <div className="workflow-run" role="group" aria-label="工作流执行">
      {executionResult && !executing && (
        <span className="workflow-run__result" role="status" aria-live="polite"
          title={`${hasErrors ? '运行完成，含错误' : '运行完成'} · ${executionResult.durationMs.toFixed(0)} ms`}>
          {hasErrors ? <AlertTriangle className="h-3.5 w-3.5 text-destructive" aria-hidden /> : <Check className="h-3.5 w-3.5 text-success" aria-hidden />}
          {hasErrors ? '含错误' : '已完成'} · {executionResult.durationMs.toFixed(0)} ms
        </span>
      )}
      {hasNodeStatuses && (
        <button type="button" onClick={onClearStatuses}
          className="ui-icon-button" title="清除运行状态" aria-label="清除运行状态"
          data-testid="clear-node-statuses">
          <RotateCcw aria-hidden />
        </button>
      )}
      <button type="button" onClick={onRun} disabled={executing}
        className="ui-button ui-button--primary" aria-busy={executing}>
        {executing ? <Loader2 className="animate-spin" aria-hidden /> : <Play className="h-3.5 w-3.5" aria-hidden />}
        {executing ? '正在运行' : '运行工作流'}
      </button>
    </div>
  );
}
