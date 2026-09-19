import type { NodeExecutionStatus } from '@tongqu/workflow-core';
import { Check, AlertTriangle, Loader2 } from 'lucide-react';

interface BadgeProps {
  status?: NodeExecutionStatus;
  /** 自定义位置（用于节点上有其他右上角控件时，如 MapNode 的 maximize 按钮）。默认 'top-right' */
  position?: 'top-right' | 'top-left';
}

const positionClass: Record<NonNullable<BadgeProps['position']>, string> = {
  'top-right': 'top-1.5 right-1.5',
  'top-left': 'top-1.5 left-1.5',
};

/**
 * 节点右上角的状态徽章：success / error / running。
 * idle 状态不渲染（避免视觉噪音）。
 */
export function NodeStatusBadge({ status, position = 'top-right' }: BadgeProps) {
  if (!status || status === 'idle') return null;
  const pos = positionClass[position];
  if (status === 'success') {
    return (
      <div
        className={`absolute ${pos} z-30 flex items-center justify-center w-6 h-6 rounded-full bg-success shadow-elevation-2 pointer-events-none`}
        style={{ color: 'hsl(var(--success-fg))' }}
        title="执行成功"
        data-testid="node-status-badge"
        data-status="success"
      >
        <Check size={14} strokeWidth={3} />
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div
        className={`absolute ${pos} z-30 flex items-center justify-center w-6 h-6 rounded-full bg-destructive shadow-elevation-2 pointer-events-none`}
        style={{ color: 'hsl(var(--destructive-foreground))' }}
        title="执行失败"
        data-testid="node-status-badge"
        data-status="error"
      >
        <AlertTriangle size={14} strokeWidth={3} />
      </div>
    );
  }
  // running
  return (
    <div
      className={`absolute ${pos} z-30 flex items-center justify-center w-6 h-6 rounded-full bg-primary shadow-elevation-2 pointer-events-none`}
      style={{ color: 'hsl(var(--primary-foreground))' }}
      title="执行中"
      data-testid="node-status-badge"
      data-status="running"
    >
      <Loader2 size={14} strokeWidth={3} className="animate-spin" />
    </div>
  );
}

/**
 * 根据节点状态返回对应的边框 className。
 * 优先级：error > running > success > active > pending > default
 */
export function getNodeBorderClass(
  status: NodeExecutionStatus | undefined,
  active: boolean | undefined,
  pending: boolean | undefined,
): string {
  if (status === 'error') {
    return 'border-2 border-destructive shadow-[0_0_0_3px_hsl(var(--destructive)/0.15)]';
  }
  if (status === 'success') {
    return 'border-2 border-success shadow-[0_0_0_3px_hsl(var(--success)/0.15)]';
  }
  if (status === 'running') {
    return 'border-2 border-primary shadow-[0_0_0_3px_hsl(var(--primary)/0.20)]';
  }
  if (pending) return 'border-primary/60';
  if (active) return 'node-active border-primary shadow-glow-primary';
  return 'border-border/60 hover:border-border-strong';
}

/**
 * 返回节点框外圈阴影颜色（用于 running 状态的脉动效果）。
 */
export function getNodeStatusRingStyle(
  status: NodeExecutionStatus | undefined,
): React.CSSProperties | undefined {
  if (status === 'running') {
    return {
      animation: 'node-status-pulse 1.2s ease-in-out infinite',
    };
  }
  return undefined;
}