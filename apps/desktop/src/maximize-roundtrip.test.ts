/**
 * 「点全屏 → 返回」链路修复的测试。
 *
 * ## 背景
 *
 * 用户实测报：运行工作流 → 点地图节点的全屏 → 返回 → 地图节点变回默认，
 * 没看到渲染。问是不是没缓存。
 *
 * 根因是三个独立缺陷（真浏览器复现过）：
 * 1. 执行产出只存 React state，跳转页面组件卸载即丢
 * 2. 全屏页拿不到飞线图层（飞线图层是运行时派生的，不在 params.layers 里）
 * 3. 「同步到画布」回传空 layers 会静默清空用户原有图层
 *
 * 这里覆盖前两者的纯逻辑部分 + 产出持久化。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { WorkflowNode } from '@tongqu/workflow-core';
import {
  buildMapMaximizeState,
  shouldDisableSync,
} from '@/lib/mapMaximizeState';
import {
  loadNodeOutputs,
  saveNodeOutputs,
  clearNodeOutputs,
  pruneNodeOutputs,
  outputsKey,
} from '@/lib/nodeOutputsStore';

function makeNode(overrides: Partial<WorkflowNode> = {}): WorkflowNode {
  return {
    id: 'map1',
    type: 'map',
    title: '地图视图',
    params: { layers: [], width: 520, height: 520 },
    position: { x: 0, y: 0 },
    ...overrides,
  } as unknown as WorkflowNode;
}

/** 一条飞线的图层 spec */
const flowLayer = {
  id: 'flow-map1',
  kind: 'line',
  name: '车辆出入飞线',
  visible: true,
  source: 'inline',
  options: { lines: [{ fromName: '广州', toName: '深圳', from: [113.26, 23.12], to: [114.05, 22.54], value: 82000 }] },
};

describe('buildMapMaximizeState — 全屏跳转 state', () => {
  it('执行产出优先：飞线图层和视野来自产出，不是 params', () => {
    const node = makeNode();
    const output = {
      layers: [flowLayer],
      center: [113.44, 23.54] as [number, number],
      zoom: 8,
    };
    const state = buildMapMaximizeState(node, output, 'proj-1');
    expect(state.layers).toHaveLength(1);
    expect(state.layers[0]).toBe(flowLayer);
    expect(state.center).toEqual([113.44, 23.54]);
    expect(state.zoom).toBe(8);
  });

  it('没有产出时回落到 params.layers', () => {
    const node = makeNode({
      params: {
        layers: [{ id: 'geo-1', kind: 'flow', name: 'GeoJSON', visible: true, source: 'geojson', options: {} }],
        center: [113.74, 22.81],
        zoom: 12,
      },
    });
    const state = buildMapMaximizeState(node, undefined, 'proj-1');
    expect(state.layers).toHaveLength(1);
    expect(state.center).toEqual([113.74, 22.81]);
    expect(state.zoom).toBe(12);
  });

  it('产出与 params 都没有 → layers 为空数组，center/zoom 为 undefined', () => {
    const node = makeNode();
    const state = buildMapMaximizeState(node, undefined, 'proj-1');
    expect(state.layers).toEqual([]);
    expect(state.center).toBeUndefined();
    expect(state.zoom).toBeUndefined();
  });

  it('产出存在但 layers 为空数组 → 不用 params 的图层覆盖（产出更权威）', () => {
    const node = makeNode({
      params: { layers: [{ id: 'old', kind: 'flow', name: '旧图层', visible: true, source: 'geojson', options: {} }] },
    });
    const state = buildMapMaximizeState(node, { layers: [] }, 'proj-1');
    expect(state.layers).toEqual([]);
  });

  it('产出里的非法 center 被忽略，回落到 params', () => {
    const node = makeNode({ params: { center: [113.74, 22.81], zoom: 12 } });
    const state = buildMapMaximizeState(node, { center: [999, 999], zoom: Number.NaN }, 'p');
    expect(state.center).toEqual([113.74, 22.81]);
    expect(state.zoom).toBe(12);
  });

  it('产出里的 center 格式不对（不是数组）→ 忽略', () => {
    const node = makeNode({ params: { center: [113.74, 22.81] } });
    const state = buildMapMaximizeState(node, { center: '不是坐标' }, 'p');
    expect(state.center).toEqual([113.74, 22.81]);
  });

  it('带上节点元信息（id / title / type / projectId）', () => {
    const node = makeNode({ id: 'n7', title: '飞线地图', type: 'map' });
    const state = buildMapMaximizeState(node, undefined, 'proj-9');
    expect(state.source).toBe('workspace');
    expect(state.nodeId).toBe('n7');
    expect(state.nodeTitle).toBe('飞线地图');
    expect(state.nodeType).toBe('map');
    expect(state.projectId).toBe('proj-9');
  });
});

describe('shouldDisableSync — 「同步到画布」禁用判定', () => {
  it('空图层 → 禁用（同步空数组会静默清空用户图层）', () => {
    expect(shouldDisableSync([])).toBe(true);
    expect(shouldDisableSync(undefined)).toBe(true);
    expect(shouldDisableSync(null as never)).toBe(true);
  });

  it('有图层 → 不禁用', () => {
    expect(shouldDisableSync([flowLayer])).toBe(false);
  });
});

describe('nodeOutputsStore — 执行产出持久化', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('写入后能读回', () => {
    const outputs = { map1: { layers: [flowLayer], center: [113.44, 23.54], zoom: 8 } };
    expect(saveNodeOutputs('proj-1', outputs)).toBe(true);
    expect(loadNodeOutputs('proj-1')).toEqual(outputs);
  });

  it('不同 projectId 互不干扰', () => {
    saveNodeOutputs('proj-a', { n1: 'A' });
    saveNodeOutputs('proj-b', { n1: 'B' });
    expect(loadNodeOutputs('proj-a')).toEqual({ n1: 'A' });
    expect(loadNodeOutputs('proj-b')).toEqual({ n1: 'B' });
  });

  it('没写过 → 返回空对象', () => {
    expect(loadNodeOutputs('never-written')).toEqual({});
  });

  it('projectId 为空 → 不读写', () => {
    expect(saveNodeOutputs('', { a: 1 })).toBe(false);
    expect(loadNodeOutputs('')).toEqual({});
  });

  it('存储内容损坏 → 返回空对象，不抛错', () => {
    localStorage.setItem(outputsKey('bad'), '{不是合法 JSON');
    expect(loadNodeOutputs('bad')).toEqual({});
  });

  it('存储内容不是对象 → 返回空对象', () => {
    localStorage.setItem(outputsKey('arr'), '[1,2,3]');
    expect(loadNodeOutputs('arr')).toEqual({});
  });

  it('清除后读回空', () => {
    saveNodeOutputs('proj-x', { a: 1 });
    clearNodeOutputs('proj-x');
    expect(loadNodeOutputs('proj-x')).toEqual({});
  });

  it('超大产出 → 保存失败但不抛错（配额保护）', () => {
    const huge = { big: 'x'.repeat(3 * 1024 * 1024) };
    expect(() => saveNodeOutputs('huge', huge)).not.toThrow();
    expect(saveNodeOutputs('huge', huge)).toBe(false);
  });
});

describe('pruneNodeOutputs — 清理孤儿产出', () => {
  it('删除不存在的节点产出', () => {
    const outputs = { n1: 'A', n2: 'B', n3: 'C' };
    const pruned = pruneNodeOutputs(outputs, ['n1', 'n3']);
    expect(pruned).toEqual({ n1: 'A', n3: 'C' });
  });

  it('全部节点还在 → 原样返回', () => {
    const outputs = { n1: 'A', n2: 'B' };
    expect(pruneNodeOutputs(outputs, ['n1', 'n2'])).toEqual(outputs);
  });

  it('节点全被删 → 返回空对象', () => {
    expect(pruneNodeOutputs({ n1: 'A' }, [])).toEqual({});
  });

  it('产出为空 → 返回空对象', () => {
    expect(pruneNodeOutputs({}, ['n1'])).toEqual({});
  });
});
