import * as React from 'react';
import { cn } from '../lib/utils';

export interface MapPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  title?: string;
  overlay?: React.ReactNode;
  /**
   * 当内部 div 挂载完成时触发 — 父组件拿到 DOM ref 后实例化 OL Map。
   * 之所以不直接接 OL：避免 ui 包依赖 OpenLayers（约 600KB），把引擎留给 gis-core / desktop。
   */
  onMapContainer?: (el: HTMLDivElement | null) => void;
}

/**
 * 地图面板外壳：标题栏 + 留白 canvas。
 * 真正的地图（OL / Mapbox / Leaflet）由父组件通过 onMapContainer 拿到 ref 后挂载。
 */
export const MapPanel = React.forwardRef<HTMLDivElement, MapPanelProps>(
  ({ className, title, overlay, onMapContainer, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'relative flex h-full w-full flex-col overflow-hidden bg-secondary text-secondary-foreground',
        className,
      )}
      {...props}
    >
      {title && (
        <div className="z-10 flex items-center justify-between border-b border-border bg-card/80 px-4 py-2 backdrop-blur">
          <div className="text-h3">{title}</div>
          {overlay}
        </div>
      )}
      <div
        ref={onMapContainer}
        className="relative flex flex-1 items-stretch justify-stretch bg-[linear-gradient(hsl(var(--border))_1px,transparent_1px),linear-gradient(90deg,hsl(var(--border))_1px,transparent_1px)] bg-[size:32px_32px]"
        data-testid="map-container"
      >
        {/* 占位文字 — OL 挂载后会替换内部 DOM，父组件负责隐藏 */}
        <div className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center">
          <div className="text-center text-muted-foreground">
            <div className="text-display-md">Map / GIS</div>
            <div className="mt-1 text-caption">Waiting for map engine…</div>
          </div>
        </div>
      </div>
    </div>
  ),
);
MapPanel.displayName = 'MapPanel';