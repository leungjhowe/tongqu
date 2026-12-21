import {
  Activity, ArrowRightLeft, BarChart3, Box, Braces, Compass, FileDown,
  FileOutput, FileText, Filter, GitMerge, Image, LayoutTemplate, Map,
  Presentation, Replace, ScanSearch, Settings2, Sigma, Sparkles, Table,
  TrendingUp, Type, History, ChevronDown,
} from 'lucide-react';
import { useState } from 'react';
import type { NodeDataVersion, WorkflowNode } from '@tongqu/workflow-core';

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

export default function NodeHeading({ title, type, detail, versions = [], onRestoreVersion }: {
  title: string; type?: WorkflowNode['type']; detail?: string;
  versions?: NodeDataVersion[];
  onRestoreVersion?: (version: NodeDataVersion) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="workflow-node__heading" title={title}>
      <span className="workflow-node__glyph"><NodeTypeIcon type={type} /></span>
      <span className="workflow-node__heading-copy">
        <span className="workflow-node__eyebrow">工作节点</span>
        <span className="workflow-node__title">{title}</span>
      </span>
      {detail && <span className="workflow-node__kind">{detail}</span>}
      {versions.length > 0 && onRestoreVersion && (
        <div className="workflow-node__versions nodrag" onPointerDown={(event) => event.stopPropagation()}>
          <button type="button" className="workflow-node__versions-trigger" aria-label={`节点版本，${versions.length} 个`} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
            <History size={13} aria-hidden /> <span>v{versions.length}</span><ChevronDown size={12} aria-hidden />
          </button>
          {open && <div className="workflow-node__versions-menu" role="menu" aria-label="节点历史版本">
            <div className="workflow-node__versions-title">节点版本 <span>{versions.length}</span></div>
            {[...versions].reverse().map((version, index) => (
              <button type="button" role="menuitem" key={version.id} className="workflow-node__versions-item" onClick={() => { onRestoreVersion(version); setOpen(false); }}>
                <span className="workflow-node__versions-name">{version.prompt.trim() || `版本 ${versions.length - index}`}</span>
                <time dateTime={new Date(version.createdAt).toISOString()}>{new Date(version.createdAt).toLocaleString()}</time>
              </button>
            ))}
          </div>}
        </div>
      )}
    </div>
  );
}
