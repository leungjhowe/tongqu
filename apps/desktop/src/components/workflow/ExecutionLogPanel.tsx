import { useState } from 'react';
import type { ExecutionResult, WorkflowGraph } from '@tongqu/workflow-core';
import { AlertCircle, AlertTriangle, Check, ChevronDown, ChevronUp, Info, ListChecks, X, Crosshair, Copy, CheckCheck } from 'lucide-react';

interface ExecutionLogPanelProps {
  result: ExecutionResult;
  graph?: WorkflowGraph;
  onSelectNode?: (nodeId: string) => void;
  onClose: () => void;
}

export default function ExecutionLogPanel({ result, graph, onSelectNode, onClose }: ExecutionLogPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [copiedNodeId, setCopiedNodeId] = useState<string | null>(null);
  const errors = result.logs.filter((log) => log.level === 'error').length;
  const warnings = result.logs.filter((log) => log.level === 'warn').length;
  const failedNodes = new Map<string, { title: string; type: string; messages: string[] }>();
  for (const log of result.logs) {
    if (log.level !== 'error') continue;
    const node = graph?.nodes.find((item) => item.id === log.nodeId);
    const previous = failedNodes.get(log.nodeId);
    failedNodes.set(log.nodeId, {
      title: node?.title ?? (log.nodeId === graph?.id ? '工作流' : log.nodeId),
      type: node?.type ?? (log.nodeId === graph?.id ? '工作流错误' : '节点错误'),
      messages: [...(previous?.messages ?? []), log.message.replace(/^[^:]+::[^:]+ 失败:\s*/, '')],
    });
  }
  const copyFailure = async (nodeId: string, failure: { title: string; type: string; messages: string[] }) => {
    const text = [
      `${failure.title}（${failure.type} · ${nodeId}）`,
      ...failure.messages,
    ].join('\n');
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        textarea.remove();
      }
      setCopiedNodeId(nodeId);
      window.setTimeout(() => setCopiedNodeId((current) => current === nodeId ? null : current), 1600);
    } catch {
      setCopiedNodeId(null);
    }
  };
  return (
    <aside className={`workflow-logs ${failedNodes.size ? 'workflow-logs--errors' : ''}`} aria-label={failedNodes.size ? '工作流异常' : '执行结果'} aria-live="polite">
      <div className="workflow-logs__header">
        <h2>{errors ? <AlertCircle size={15} className="text-destructive" aria-hidden /> : <ListChecks size={15} className="text-muted-foreground" aria-hidden />}{errors ? '工作流异常' : '执行结果'}
          <span className={errors ? 'text-destructive font-normal' : 'text-muted-foreground font-normal'}>{errors ? `${failedNodes.size} 个失败节点` : warnings ? `${warnings} 条警告` : '运行完成'}</span>
        </h2>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setCollapsed((value) => !value)}
            className="ui-icon-button" aria-label={collapsed ? '展开执行日志' : '折叠执行日志'} aria-expanded={!collapsed}>
            {collapsed ? <ChevronDown aria-hidden /> : <ChevronUp aria-hidden />}
          </button>
          <button type="button" onClick={onClose} className="ui-icon-button" aria-label="关闭执行日志" title="关闭执行日志"><X aria-hidden /></button>
        </div>
      </div>
      {!collapsed && <div className="workflow-logs__body">
        {failedNodes.size > 0 ? [...failedNodes.entries()].map(([nodeId, failure]) => (
          <article key={nodeId} className="workflow-logs__failure">
            <div className="workflow-logs__failure-heading">
              <span className="workflow-logs__failure-mark"><AlertCircle size={14} aria-hidden /></span>
              <span className="workflow-logs__failure-node">
                <strong>{failure.title}</strong>
                <small>{failure.type} · {nodeId}</small>
              </span>
              {graph?.nodes.some((node) => node.id === nodeId) && onSelectNode && (
                <button type="button" className="ui-icon-button workflow-logs__focus" aria-label={`定位到节点 ${failure.title}`} title="定位节点" onClick={() => onSelectNode(nodeId)}>
                  <Crosshair aria-hidden />
                </button>
              )}
              <button
                type="button"
                className="ui-icon-button workflow-logs__copy"
                aria-label={copiedNodeId === nodeId ? `已复制错误信息：${failure.title}` : `复制错误信息：${failure.title}`}
                title={copiedNodeId === nodeId ? '已复制' : '复制错误信息'}
                onClick={() => void copyFailure(nodeId, failure)}
              >
                {copiedNodeId === nodeId ? <CheckCheck aria-hidden /> : <Copy aria-hidden />}
              </button>
            </div>
            {failure.messages.map((message, index) => <p key={`${nodeId}-${index}`} className="workflow-logs__failure-message">{message}</p>)}
          </article>
        )) : result.logs.length === 0 ? (
          <div className="flex items-center gap-2 px-3 py-5 text-caption text-muted-foreground"><Check size={15} aria-hidden />本次运行未产生执行日志</div>
        ) : result.logs.map((log, index) => {
          if (log.level === 'error') return null;
          const Icon = log.level === 'warn' ? AlertTriangle : Info;
          return <div key={`${log.nodeId}-${index}`}
            className={`workflow-logs__row ${log.level === 'warn' ? 'bg-warning/5 text-warning' : 'text-muted-foreground'}`}>
            <Icon size={14} className="mt-0.5" aria-label={log.level === 'warn' ? '警告' : '信息'} />
            <span className="break-words min-w-0">{log.message}</span>
          </div>;
        })}
      </div>}
    </aside>
  );
}
