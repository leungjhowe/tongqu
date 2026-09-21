import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, type RenderHookResult } from '@testing-library/react';
import type { MutableRefObject, DragEvent as ReactDragEvent } from 'react';
import type { WorkflowGraph, WorkflowNode as WorkflowNodeType } from '@tongqu/workflow-core';
import { useCanvasDrop } from './useCanvasDrop';

interface MockGraphState {
  nodes: WorkflowNodeType[];
}

// 模拟 FileReader：手动触发 onload + 设置 result
class MockFileReader {
  result: string | ArrayBuffer | null = null;
  onload: ((this: FileReader, ev: ProgressEvent<FileReader>) => unknown) | null = null;
  onerror: ((this: FileReader, ev: ProgressEvent<FileReader>) => unknown) | null = null;
  readAsDataURL(_file: Blob) {
    // 默认行为：异步设 result + 触发 onload
    queueMicrotask(() => {
      this.result = 'data:image/png;base64,MOCKDATA';
      this.onload?.call(this as unknown as FileReader, new ProgressEvent('load') as ProgressEvent<FileReader>);
    });
  }
}

interface SetupOptions {
  screenToFlow?: (pos: { x: number; y: number }) => { x: number; y: number } | null;
  nodeSize?: number;
}

interface SetupResult {
  result: RenderHookResult<ReturnType<typeof useCanvasDrop>, unknown>['result'];
  updateGraph: ReturnType<typeof vi.fn>;
  setActiveNodeId: ReturnType<typeof vi.fn>;
  handleUpdateNode: ReturnType<typeof vi.fn>;
  ref: MutableRefObject<((pos: { x: number; y: number }) => { x: number; y: number }) | null>;
  /** 模拟 updateGraph 调 updater 并返回新 graph（用于断言） */
  applyUpdate: (next: WorkflowGraph) => void;
}

function setup(opts: SetupOptions = {}): SetupResult {
  let state: MockGraphState = { nodes: [] };
  const updateGraph = vi.fn((updater: (prev: MockGraphState) => MockGraphState) => {
    state = updater(state);
  });
  const setActiveNodeId = vi.fn();
  const handleUpdateNode = vi.fn();
  const ref: MutableRefObject<((pos: { x: number; y: number }) => { x: number; y: number }) | null> = {
    current: opts.screenToFlow
      ? (p) => opts.screenToFlow!(p) ?? { x: p.x, y: p.y }
      : null,
  };

  const { result } = renderHook(() =>
    useCanvasDrop({
      updateGraph,
      setActiveNodeId,
      handleUpdateNode,
      screenToFlowPosRef: ref,
      nodeSize: opts.nodeSize,
    }),
  );

  const applyUpdate = (next: WorkflowGraph) => {
    state = { nodes: next.nodes };
  };

  return { result, updateGraph, setActiveNodeId, handleUpdateNode, ref, applyUpdate };
}

function makeDropEvent(file: File | null, clientX = 100, clientY = 200): ReactDragEvent<HTMLElement> {
  return {
    dataTransfer: { files: file ? [file] : [] },
    clientX,
    clientY,
    preventDefault: vi.fn(),
  } as unknown as ReactDragEvent<HTMLElement>;
}

describe('useCanvasDrop', () => {
  beforeEach(() => {
    vi.stubGlobal('FileReader', MockFileReader as unknown as typeof FileReader);
  });

  it('拖放图片文件 → 创建 image 节点 + 选中', async () => {
    const file = new File(['mock content'], 'photo.png', { type: 'image/png' });
    const { result, setActiveNodeId } = setup({
      screenToFlow: ({ x, y }) => ({ x: x * 2, y: y * 2 }),
    });
    const e = makeDropEvent(file, 100, 200);

    result.current.handleDrop(e);

    // 同步部分：updateGraph + setActiveNodeId
    expect(setActiveNodeId).toHaveBeenCalledWith(expect.stringMatching(/^node-/));
    expect(e.preventDefault).toHaveBeenCalled();

    // 等待 FileReader 微任务
    await new Promise<void>((resolve) => queueMicrotask(resolve));
  });

  it('拖放非 image 文件 → 跳过（不创建节点 + 不 preventDefault）', () => {
    const file = new File(['data'], 'data.csv', { type: 'text/csv' });
    const { result, setActiveNodeId } = setup();
    const e = makeDropEvent(file);

    result.current.handleDrop(e);

    expect(setActiveNodeId).not.toHaveBeenCalled();
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it('拖放无文件 → 跳过', () => {
    const { result, setActiveNodeId } = setup();
    const e = makeDropEvent(null);

    result.current.handleDrop(e);

    expect(setActiveNodeId).not.toHaveBeenCalled();
  });

  it('screenToFlowPosRef 为 null → 使用 screen 坐标作为 fallback', () => {
    const file = new File(['x'], 'img.jpg', { type: 'image/jpeg' });
    const { result, setActiveNodeId } = setup({ screenToFlow: undefined });
    const e = makeDropEvent(file, 100, 200);

    result.current.handleDrop(e);

    expect(setActiveNodeId).toHaveBeenCalledWith(expect.stringMatching(/^node-/));
  });

  it('screenToFlowPosRef 返回 null → fallback 到 clientX/clientY', () => {
    const file = new File(['x'], 'img.jpg', { type: 'image/jpeg' });
    const { result, updateGraph } = setup({ screenToFlow: () => null });
    const e = makeDropEvent(file, 50, 75);

    result.current.handleDrop(e);

    // updateGraph 调 updater 时节点 position 应 = (50 - 325/2, 75 - 325/2) = (-112.5, -87.5)
    const updater = updateGraph.mock.calls[0]?.[0] as (s: MockGraphState) => MockGraphState;
    const next = updater({ nodes: [] });
    expect(next.nodes[0]?.position).toEqual({ x: -112.5, y: -87.5 });
  });

  it('节点 position 中心对齐鼠标', () => {
    const file = new File(['x'], 'img.png', { type: 'image/png' });
    const { result, updateGraph } = setup({
      screenToFlow: ({ x, y }) => ({ x: x + 10, y: y + 20 }),
    });
    const e = makeDropEvent(file, 100, 200);

    result.current.handleDrop(e);

    // flow position: (110, 220), 中心对齐 → position = (110 - 162.5, 220 - 162.5) = (-52.5, 57.5)
    const updater = updateGraph.mock.calls[0]?.[0] as (s: MockGraphState) => MockGraphState;
    const next = updater({ nodes: [] });
    expect(next.nodes[0]?.position).toEqual({ x: -52.5, y: 57.5 });
  });

  it('FileReader onload → handleUpdateNode 写回 src / name / mimeType', async () => {
    const file = new File(['content'], 'photo.png', { type: 'image/png' });
    const { result, handleUpdateNode } = setup();
    const e = makeDropEvent(file);

    result.current.handleDrop(e);
    // 等微任务
    await new Promise<void>((resolve) => queueMicrotask(resolve));

    expect(handleUpdateNode).toHaveBeenCalledWith(
      expect.stringMatching(/^node-/),
      expect.objectContaining({
        params: expect.objectContaining({
          src: 'data:image/png;base64,MOCKDATA',
          name: 'photo.png',
          mimeType: 'image/png',
        }),
      }),
    );
  });

  it('自定义 nodeSize → 创建的节点使用自定义尺寸', async () => {
    const file = new File(['x'], 'small.webp', { type: 'image/webp' });
    const { result, handleUpdateNode } = setup({ nodeSize: 200 });
    const e = makeDropEvent(file);

    result.current.handleDrop(e);
    await new Promise<void>((resolve) => queueMicrotask(resolve));

    // updateGraph 时节点的 params.width/height = 200
    // FileReader onload 后 params.width/height = 200
    expect(handleUpdateNode).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        params: expect.objectContaining({ width: 200, height: 200 }),
      }),
    );
  });
});