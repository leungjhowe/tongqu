import { useMemo } from 'react';
import { ArrowUpRight, GitBranch, Workflow, Plus, Loader2 } from 'lucide-react';
import { CATEGORY_LABELS, parseTemplateGraph, type WorkflowTemplate } from '@/types/template';
import '@/styles/resources.scss';

interface TemplateCardProps {
  template: WorkflowTemplate;
  onUse: (template: WorkflowTemplate) => void;
  busy?: boolean;
  disabled?: boolean;
}

export default function TemplateCard({ template, onUse, busy = false, disabled = false }: TemplateCardProps) {
  const graph = useMemo(() => parseTemplateGraph(template), [template]);
  // The preview is a projection of the stored graph, not an illustrative workflow.
  const positions = useMemo(() => {
    const nodes = graph.nodes.map((node, index) => ({
      id: node.id,
      x: node.position?.x ?? index * 360,
      y: node.position?.y ?? 200,
    }));
    if (nodes.length === 0) return new Map<string, { x: number; y: number }>();
    const xs = nodes.map(node => node.x);
    const ys = nodes.map(node => node.y);
    const minX = Math.min(...xs), minY = Math.min(...ys);
    const rangeX = Math.max(...xs) - minX || 1, rangeY = Math.max(...ys) - minY || 1;
    return new Map(nodes.map(node => [node.id, {
      x: nodes.length === 1 ? 260 : 62 + (node.x - minX) / rangeX * 396,
      y: rangeY === 1 ? 94 : 53 + (node.y - minY) / rangeY * 82,
    }]));
  }, [graph]);

  return (
    <article className="resource-template">
      <div className="resource-template__preview">
        <div className="resource-template__preview-label"><Workflow size={14} aria-hidden /><span>{graph.nodes.length ? '工作流预览' : '空白工作流'}</span></div>
        {graph.nodes.length ? <svg viewBox="0 0 520 190" className="resource-template__diagram" aria-hidden>
          {graph.edges.map(edge => {
            const source = positions.get(edge.source), target = positions.get(edge.target);
            if (!source || !target) return null;
            const startX = source.x + 49, endX = target.x - 49, mid = (startX + endX) / 2;
            return <path key={edge.id} className="resource-template__edge" d={`M ${startX} ${source.y} C ${mid} ${source.y}, ${mid} ${target.y}, ${endX} ${target.y}`} />;
          })}
          {graph.nodes.map(node => {
            const p = positions.get(node.id)!;
            return <g key={node.id} transform={`translate(${p.x - 49} ${p.y - 19})`} className="resource-template__node" data-type={node.type}><title>{node.title}</title><rect width="98" height="38" rx="6" /><circle cx="0" cy="19" r="3" className="resource-template__port" /><circle cx="98" cy="19" r="3" className="resource-template__port" /><rect x="9" y="9" width="4" height="20" rx="2" className="resource-template__node-mark" /><text x="21" y="23">{node.title.length > 6 ? `${node.title.slice(0, 6)}…` : node.title}</text></g>;
          })}
        </svg> : <div className="resource-template__blank"><span><Plus size={25} strokeWidth={1.2} aria-hidden /></span><p>从第一个节点开始</p></div>}
      </div>
      <div className="resource-template__body">
        <p className="resource-template__eyebrow">{CATEGORY_LABELS[template.category]}</p>
        <h2>{template.name}</h2>
        <p className="resource-template__description">{template.description}</p>
        <div className="resource-template__tags">{template.tags.map(tag => <span key={tag}>{tag}</span>)}</div>
      </div>
      <footer className="resource-template__footer"><span><GitBranch size={14} aria-hidden />{graph.nodes.length} 个节点<span className="resource-template__edge-count"> · {graph.edges.length} 条连接</span></span><button type="button" onClick={() => onUse(template)} disabled={disabled} className="ui-button ui-button--secondary ui-button--sm" aria-label={`使用模板：${template.name}`}>{busy ? <Loader2 size={14} className="resource-spin" aria-hidden /> : null}{busy ? '创建中…' : '使用模板'}{!busy && <ArrowUpRight size={14} aria-hidden />}</button></footer>
    </article>
  );
}
