import { memo, useCallback, useRef } from 'react';
import { Handle, Position, NodeResizeControl } from '@xyflow/react';
import type { NodeExecutionStatus } from '@tongqu/workflow-core';
import { NodeStatusBadge, getNodeBorderClass } from '../NodeStatusBadge';

interface FileNodeProps {
  title: string;
  params: Record<string, unknown>;
  hover: boolean;
  active: boolean;
  pending?: boolean;
  status?: NodeExecutionStatus;
  onWidthChange: (w: number) => void;
  onContentChange: (v: string) => void;
}

const MIN_SIZE = 200;
const MAX_SIZE = 800;

const FILE_ICONS: Record<string, string> = {
  csv: '📊', xlsx: '📊', xls: '📊',
  pptx: '📑', ppt: '📑',
  pdf: '📄',
  dwg: '📐', dxf: '📐',
  geojson: '🗺️', shp: '🗺️', kml: '🗺️',
  json: '📋', txt: '📝', md: '📝',
};

function getFileIcon(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return FILE_ICONS[ext] ?? '📁';
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function FileNodeImpl(props: FileNodeProps) {
  const { title, params, active, pending, status, onWidthChange, onContentChange } = props;
  const nodeWidth = (params.width as number) ?? 325;
  const fileName = (params.name as string) ?? '';
  const fileSize = (params.size as number) ?? 0;
  const fileMime = (params.mimeType as string) ?? '';
  const fileRef = useRef<HTMLInputElement>(null);

  const handleResize = useCallback((_e: any, p: { width: number; height: number }) => {
    const size = Math.round(Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.max(p.width, p.height))));
    onWidthChange?.(size);
  }, [onWidthChange]);

  const handleFile = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onContentChange?.(JSON.stringify({ name: file.name, size: file.size, mimeType: file.type }));
  }, [onContentChange]);

  const handleClick = useCallback(() => {
    if (!fileName) fileRef.current?.click();
  }, [fileName]);

  return (
    <div className={`group relative aspect-square bg-card text-card-foreground rounded-xl border transition-all duration-base ${getNodeBorderClass(status, active, pending)}`} style={{ width: `${nodeWidth}px` }}>
      {pending && (
        <div className="absolute inset-0 rounded-xl pointer-events-none overflow-hidden z-20">
          <div className="absolute inset-[-2px] rounded-xl" style={{ background: 'conic-gradient(from 0deg, transparent, hsl(var(--primary)) 20%, transparent 40%)', animation: 'spin 3s linear infinite' }} />
          <div className="absolute inset-[1px] rounded-[11px] bg-card" />
        </div>
      )}
      <NodeStatusBadge status={status} />
      <NodeResizeControl position="top-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tl" /></NodeResizeControl>
      <NodeResizeControl position="top-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="tr" /></NodeResizeControl>
      <NodeResizeControl position="bottom-left" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="bl" /></NodeResizeControl>
      <NodeResizeControl position="bottom-right" minWidth={MIN_SIZE} minHeight={MIN_SIZE} maxWidth={MAX_SIZE} maxHeight={MAX_SIZE} keepAspectRatio onResize={handleResize} className="!bg-transparent !border-0"><div className="node-resize-handle" data-corner="br" /></NodeResizeControl>
      <Handle type="source" position={Position.Right} id="r" className="node-handle-area node-handle-area-right"><div className="node-handle-plus node-handle-plus-right"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14" /><path d="M5 12h14" /></svg></div></Handle>
      <Handle type="target" position={Position.Left} id="l" className="!w-0 !h-0 !min-w-0 !min-h-0 !bg-transparent !border-0 !opacity-0 !pointer-events-none" />
      <div className={`flex items-center justify-center h-full overflow-hidden relative z-10 ${!fileName && !pending ? 'cursor-pointer' : ''}`} style={{ padding: `${nodeWidth * 0.1}px` }} onClick={handleClick}>
        {fileName ? (
          <div className="flex flex-col items-center gap-2 text-center">
            <span style={{ fontSize: `${nodeWidth * 0.15}px` }}>{getFileIcon(fileName)}</span>
            <span className="text-xs text-foreground truncate max-w-[80%]">{fileName}</span>
            <span className="text-[10px] text-muted-foreground">{formatSize(fileSize)}</span>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center text-muted-foreground/50 gap-2">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></svg>
            <span className="text-xs">点击上传文件</span>
          </div>
        )}
        <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls,.pptx,.ppt,.pdf,.dwg,.dxf,.geojson,.shp,.kml,.json,.txt" className="hidden" onChange={handleFile} />
      </div>
    </div>
  );
}

export default memo(FileNodeImpl);
