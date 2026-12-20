import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { MapLayerSpec } from '@tongqu/gis-core';
import MapPage from './MapPage';

const gis = vi.hoisted(() => {
  const layers = new Map<string, MapLayerSpec>();
  const view = {
    center: [0, 0] as number[], zoom: 12,
    getZoom: () => view.zoom,
    setZoom: (zoom: number) => { view.zoom = zoom; },
    setCenter: (center: number[]) => { view.center = center; },
    getCenter: () => view.center,
  };
  const managed = {
    raw: { updateSize: vi.fn(), on: vi.fn(), getView: () => view },
    addLayer: vi.fn((layer: MapLayerSpec) => { layers.set(layer.id, layer); }),
    removeLayer: vi.fn((id: string) => { layers.delete(id); }),
    setVisibility: vi.fn((id: string, visible: boolean) => { const layer = layers.get(id); if (layer) layers.set(id, { ...layer, visible }); }),
    fitToLayers: vi.fn(), destroy: vi.fn(), baseSourceId: vi.fn(() => 'gaode' as const),
    setBaseSource: vi.fn(), getLayers: () => [...layers.values()],
  };
  return { layers, view, managed, createMap: vi.fn(() => managed) };
});

vi.mock('@tongqu/gis-core', () => ({
  createMap: gis.createMap,
  DEFAULT_CENTER: [113.74, 22.81],
  fromLonLat: (point: number[]) => point,
  toLonLat: (point: number[]) => point,
}));
vi.mock('@tongqu/ui', () => ({ MapPanel: ({ onMapContainer, className }: { onMapContainer?: (el: HTMLDivElement | null) => void; className?: string }) => <div className={className} data-testid="map-panel"><div ref={onMapContainer} data-testid="map-container" /></div> }));

function Destination() {
  const location = useLocation();
  return <output data-testid="map-destination">{JSON.stringify({ pathname: location.pathname, state: location.state })}</output>;
}

function renderMap(state?: object) {
  const initialEntries = state ? [{ pathname: '/app/map', state }] : ['/app/map'];
  return render(<MemoryRouter initialEntries={initialEntries}><Routes><Route path="/app/map" element={<MapPage />} /><Route path="/app/workspace/:id" element={<Destination />} /></Routes></MemoryRouter>);
}

beforeEach(() => {
  gis.layers.clear();
  gis.view.zoom = 12;
  gis.view.center = [0, 0];
  gis.managed.addLayer.mockClear();
  gis.managed.removeLayer.mockClear();
  gis.managed.setVisibility.mockClear();
  gis.managed.fitToLayers.mockClear();
  gis.managed.setBaseSource.mockClear();
  gis.managed.destroy.mockClear();
  gis.managed.raw.on.mockClear();
  gis.managed.raw.updateSize.mockClear();
  gis.createMap.mockClear();
  if (!globalThis.ResizeObserver) globalThis.ResizeObserver = class { observe() {} disconnect() {} } as unknown as typeof ResizeObserver;
});

describe('GIS resource workspace', () => {
  it('keeps a real empty workspace and provides a keyboard-resizable layer panel', async () => {
    renderMap();
    expect(await screen.findByText('图层目录为空')).toBeTruthy();
    expect(screen.getByRole('button', { name: '导入 GeoJSON' })).toBeTruthy();
    expect(gis.createMap).toHaveBeenCalledOnce();
    Object.defineProperty(screen.getByRole('main').querySelector('.resource-map__workspace'), 'clientWidth', { configurable: true, value: 1000 });
    const separator = screen.getByRole('separator', { name: '调整图层面板宽度' });
    expect(separator.getAttribute('aria-valuenow')).toBe('300');
    fireEvent.keyDown(separator, { key: 'ArrowRight' });
    expect(separator.getAttribute('aria-valuenow')).toBe('316');
  });

  it('imports valid GeoJSON and preserves layer visibility, fit and removal controls', async () => {
    renderMap();
    await waitFor(() => expect(gis.createMap).toHaveBeenCalledOnce());
    fireEvent.change(screen.getByLabelText('选择 GeoJSON 文件'), { target: { files: [new File([JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [113, 23] }, properties: {} }] })], 'roads.geojson', { type: 'application/geo+json' })] } });
    await waitFor(() => expect(gis.managed.addLayer).toHaveBeenCalledOnce());
    const layer = gis.managed.addLayer.mock.calls[0]?.[0];
    expect(layer).toMatchObject({ name: 'roads', visible: true, source: 'geojson', options: { featureCount: 1 } });
    const visibility = screen.getByRole('button', { name: '隐藏图层：roads' });
    fireEvent.click(visibility);
    expect(gis.managed.setVisibility).toHaveBeenCalledWith(layer.id, false);
    fireEvent.click(screen.getByTestId('map-fit-layers'));
    expect(gis.managed.fitToLayers).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '删除图层：roads' }));
    expect(gis.managed.removeLayer).toHaveBeenCalledWith(layer.id);
  });

  it('reports invalid files without adding a layer', async () => {
    renderMap();
    await waitFor(() => expect(gis.createMap).toHaveBeenCalledOnce());
    fireEvent.change(screen.getByLabelText('选择 GeoJSON 文件'), { target: { files: [new File(['{oops'], 'broken.json', { type: 'application/json' })] } });
    expect((await screen.findByTestId('map-upload-error')).textContent).toContain('文件不是合法 JSON');
    expect(gis.managed.addLayer).not.toHaveBeenCalled();
  });

  it('sends the exact edited layer payload back to its originating workspace node', async () => {
    const initial: MapLayerSpec = { id: 'layer-1', kind: 'flow', name: '通勤流线', visible: true, source: 'inline', options: { geojson: { type: 'FeatureCollection', features: [] } } };
    renderMap({ source: 'workspace', projectId: 'project-7', nodeId: 'node-map', nodeTitle: '出行地图', nodeType: 'map', layers: [initial], center: [113.8, 22.9], zoom: 9 });
    expect(await screen.findByText('出行地图')).toBeTruthy();
    expect(gis.managed.addLayer).toHaveBeenCalledWith(initial);
    fireEvent.click(screen.getByRole('button', { name: /同步到画布/ }));
    const destination = await screen.findByTestId('map-destination');
    const result = JSON.parse(destination.textContent ?? '') as { pathname: string; state: Record<string, unknown> };
    expect(result.pathname).toBe('/app/workspace/project-7');
    expect(result.state).toMatchObject({ fromMap: true, projectId: 'project-7', nodeId: 'node-map', layers: [initial] });
  });
});
