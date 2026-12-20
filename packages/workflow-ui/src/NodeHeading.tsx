import {
  Activity, ArrowRightLeft, BarChart3, Box, Braces, Compass, FileDown,
  FileOutput, FileText, Filter, GitMerge, Image, LayoutTemplate, Map,
  Presentation, Replace, ScanSearch, Settings2, Sigma, Sparkles, Table,
  TrendingUp, Type,
} from 'lucide-react';
import type { WorkflowNode } from '@tongqu/workflow-core';

const NODE_ICONS = {
  data: Type, text: Type, image: Image, file: FileText, 'map-data': Map,
  sensor: Activity, template: LayoutTemplate, convert: ArrowRightLeft,
  transform: Replace, filter: Filter, aggregate: BarChart3, statistics: Sigma,
  spatial: Compass, merge: GitMerge, 'text-gen': Sparkles, 'image-ai': ScanSearch,
  'spatial-ai': Compass, predict: TrendingUp, output: FileOutput, report: FileText,
  'export-file': FileDown, 'export-ppt': Presentation, 'export-json': Braces,
  map: Map, chart: BarChart3, table: Table, '3d-viewer': Box,
};

/** Type, not the editable title, determines a node's structural icon. */
export function NodeTypeIcon({ type, className }: { type?: WorkflowNode['type']; className?: string }) {
  const Icon = type ? NODE_ICONS[type] ?? Settings2 : Settings2;
  return <Icon className={className} size={15} strokeWidth={1.75} aria-hidden />;
}

export default function NodeHeading({ title, type, detail }: {
  title: string; type?: WorkflowNode['type']; detail?: string;
}) {
  return (
    <div className="workflow-node__heading" title={title}>
      <span className="workflow-node__glyph"><NodeTypeIcon type={type} /></span>
      <span className="workflow-node__heading-copy">
        <span className="workflow-node__eyebrow">工作节点</span>
        <span className="workflow-node__title">{title}</span>
      </span>
      {detail && <span className="workflow-node__kind">{detail}</span>}
    </div>
  );
}
