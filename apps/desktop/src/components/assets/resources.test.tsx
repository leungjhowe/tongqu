import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import AssetCard from './AssetCard';
import AssetPicker from './AssetPicker';
import UploadModal from './UploadModal';
import type { UploadedAsset } from './UploadModal';
import AssetsPage from '@/pages/AssetsPage';
import TemplatesPage from '@/pages/TemplatesPage';
import TemplateCard from '@/components/templates/TemplateCard';
import { TEMPLATES } from '@/data/templates';
import type { Asset } from '@/types/asset';
import type { WorkflowTemplate } from '@/types/template';
import type { WorkflowGraph } from '@tongqu/workflow-core';

const store = vi.hoisted(() => ({ listAll: vi.fn(), put: vi.fn(), remove: vi.fn() }));
const project = vi.hoisted(() => ({ create: vi.fn(), setActiveNav: vi.fn() }));
vi.mock('@tongqu/asset-core', () => ({ uiAssetStore: store }));
vi.mock('@tongqu/data-core', () => ({ createProject: project.create }));
vi.mock('@/stores/authStore', () => ({ useAuthStore: (selector: (state: unknown) => unknown) => selector({ user: { id: 'owner' } }) }));
vi.mock('@/stores/uiStore', () => ({ useUIStore: (selector: (state: unknown) => unknown) => selector({ setActiveNav: project.setActiveNav }) }));

const asset: Asset = { id: 'asset-1', name: '路网.geojson', type: 'dataset', size: 420, url: 'data:application/json;base64,e30=', tags: ['东莞'], createdAt: new Date('2026-12-18') };

beforeEach(() => {
  store.listAll.mockReset().mockResolvedValue([]);
  store.put.mockReset();
  store.remove.mockReset().mockResolvedValue(undefined);
  project.create.mockReset().mockResolvedValue({ id: 'new-project' });
});

describe('resource asset interactions', () => {
  it('lets attachment pickers select read-only cards and exposes a separate delete action', () => {
    const select = vi.fn(), remove = vi.fn();
    const { rerender } = render(<AssetCard asset={asset} readOnly onSelect={select} />);
    fireEvent.click(screen.getByRole('button', { name: `选择资产：${asset.name}` }));
    expect(select).toHaveBeenCalledWith(asset.id);
    expect(screen.queryByRole('button', { name: `删除资产：${asset.name}` })).toBeNull();
    rerender(<AssetCard asset={asset} onSelect={select} onDelete={remove} />);
    fireEvent.click(screen.getByRole('button', { name: `删除资产：${asset.name}` }));
    expect(remove).toHaveBeenCalledWith(asset.id);
    expect(select).toHaveBeenCalledTimes(1);
  });

  it('searches tags and returns the actual selected asset', () => {
    const select = vi.fn();
    render(<AssetPicker assets={[asset]} onSelect={select} onClose={vi.fn()} />);
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索素材' }), { target: { value: '东莞' } });
    fireEvent.click(screen.getByRole('button', { name: `选择资产：${asset.name}` }));
    expect(select).toHaveBeenCalledWith(asset);
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索素材' }), { target: { value: 'missing' } });
    expect(screen.getByText('没有匹配的素材')).toBeTruthy();
  });

  it('keeps an empty database empty rather than seeding demo assets', async () => {
    render(<AssetsPage />);
    expect(await screen.findByText('为下一次分析准备素材')).toBeTruthy();
    expect(store.put).not.toHaveBeenCalled();
  });

  it('filters, sorts and preserves rows if deletion fails', async () => {
    const image = { ...asset, id: 'image-1', name: '现场.png', type: 'image' as const, size: 4096, tags: [] };
    store.listAll.mockResolvedValue([asset, image]);
    store.remove.mockRejectedValue(new Error('storage unavailable'));
    render(<AssetsPage />);
    await screen.findByRole('row', { name: new RegExp(asset.name) });
    fireEvent.change(screen.getByRole('combobox', { name: '资产排序' }), { target: { value: 'size' } });
    const rows = screen.getAllByRole('row');
    expect(rows[1].textContent).toContain(image.name);
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索资产名称或标签' }), { target: { value: '东莞' } });
    expect(screen.queryByText(image.name)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: `删除资产：${asset.name}` }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: asset.name })).toBeTruthy();
  });

  it('reads file content and waits for persistence before closing', async () => {
    let finishSave: () => void = () => {};
    const save = vi.fn((_files: UploadedAsset[]) => new Promise<void>(resolve => { finishSave = resolve; }));
    const close = vi.fn();
    render(<UploadModal open onClose={close} onUploaded={save} />);
    fireEvent.change(screen.getByLabelText('选择上传文件'), { target: { files: [new File(['路段,流量\n东城路,12'], 'traffic.csv', { type: 'text/csv' })] } });
    const button = await screen.findByRole('button', { name: '添加到资产库 (1)' });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0]?.[0]).toEqual([{ name: 'traffic.csv', size: expect.any(Number), type: 'dataset', url: expect.stringMatching(/^data:text\/csv;base64,/), thumbnailUrl: undefined }]);
    expect(close).not.toHaveBeenCalled();
    finishSave();
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
  });

  it('keeps a failed file in the queue so it can be retried', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('quota')).mockResolvedValue(undefined);
    const close = vi.fn();
    render(<UploadModal open onClose={close} onUploaded={save} />);
    fireEvent.change(screen.getByLabelText('选择上传文件'), { target: { files: [new File(['example'], 'notes.txt', { type: 'text/plain' })] } });
    const button = await screen.findByRole('button', { name: '添加到资产库 (1)' });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    expect(await screen.findByText('保存失败，请检查设备存储空间后重试。')).toBeTruthy();
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '添加到资产库 (1)' }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
  });
});

function Destination() {
  const location = useLocation();
  return <output data-testid="destination">{JSON.stringify({ pathname: location.pathname, state: location.state })}</output>;
}

function renderTemplates() {
  return render(<MemoryRouter initialEntries={['/templates']}><Routes><Route path="/templates" element={<TemplatesPage />} /><Route path="/app/workspace/:id" element={<Destination />} /></Routes></MemoryRouter>);
}

describe('template graph library', () => {
  it('safely previews missing positions and derives counts from the actual graph', () => {
    const template: WorkflowTemplate = { ...TEMPLATES[0]!, graphData: JSON.stringify({ nodes: [{ id: 'a', type: 'data', title: '路网数据' }, { id: 'b', type: 'report', title: '报告' }], edges: [{ id: 'ab', source: 'a', target: 'b' }] }) };
    const { container } = render(<TemplateCard template={template} onUse={vi.fn()} />);
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
    expect(container.querySelectorAll('.resource-template__node')).toHaveLength(2);
    expect(container.querySelectorAll('.resource-template__edge')).toHaveLength(1);
    expect(screen.getByText('2 个节点')).toBeTruthy();
    expect(screen.queryByText(/次使用/)).toBeNull();
  });

  it('filters templates by search and shows errors without navigating away', async () => {
    project.create.mockRejectedValue(new Error('database unavailable'));
    renderTemplates();
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索模板' }), { target: { value: '数据清洗' } });
    expect(screen.getAllByRole('button', { name: /^使用模板：/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '使用模板：数据清洗工作流' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByTestId('destination')).toBeNull();
  });

  it('creates an independent graph with regenerated node and edge references', async () => {
    renderTemplates();
    fireEvent.click(screen.getByRole('button', { name: `使用模板：${TEMPLATES[0]!.name}` }));
    const destination = await screen.findByTestId('destination');
    const result = JSON.parse(destination.textContent ?? '') as { pathname: string; state: { initialGraph: WorkflowGraph } };
    expect(result.pathname).toBe('/app/workspace/new-project');
    expect(project.create).toHaveBeenCalledWith({ ownerId: 'owner', name: TEMPLATES[0]!.name });
    const graph = result.state.initialGraph;
    expect(graph.nodes).toHaveLength(5);
    const ids = graph.nodes.map(node => node.id);
    expect(ids).not.toContain('node-1');
    expect(graph.edges.every(edge => ids.includes(edge.source) && ids.includes(edge.target))).toBe(true);
  });
});
