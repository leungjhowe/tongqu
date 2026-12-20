import { describe, expect, it, vi } from 'vitest';
import type { WorkflowGraph } from '@tongqu/workflow-core';
import {
  LITEGRAPH_THEME,
  buildLiteGraphSpec,
  createNode,
  decorateTpsNode,
  detailOf,
  registerTpsNodeTypes,
  summarizeParams,
  type LiteGraphLike,
  type LiteNodeBaseCtor,
  type LiteNodeLike,
} from '@tongqu/workflow-ui';

/** 一个包含 3 个节点 2 条连线的最小图（与「广州车辆出入飞线」同构）。 */
function flylineGraph(): WorkflowGraph {
  return {
    id: 'g1',
    name: '广州车辆出入飞线',
    nodes: [
      {
        id: 'n-text',
        type: 'text',
        title: '车辆出入数据',
        params: {
          content: 'from_city,to_city,from_lon,from_lat,to_lon,to_lat,daily_vehicles\n广州,深圳,113.2644,23.1291,114.0579,22.5431,82000',
          width: 325,
          height: 325,
        },
        position: { x: 80, y: 120 },
      },
      {
        id: 'n-convert',
        type: 'convert',
        title: '格式转换',
        params: { sourceCrs: 'wgs84', targetCrs: 'wgs84' },
        position: { x: 531.6, y: 113.58 },
      },
      {
        id: 'n-map',
        type: 'map',
        title: '地图视图',
        params: { layers: [], width: 520, height: 520, sourceCrs: 'wgs84' },
        position: { x: 930, y: 20 },
      },
    ],
    edges: [
      { id: 'e1', source: 'n-text', target: 'n-convert' },
      { id: 'e2', source: 'n-convert', target: 'n-map' },
    ],
  };
}

describe('LITEGRAPH_THEME 覆盖全部 27 种 NodeType', () => {
  it('恰好 27 个键，且每个都有中文标签/配色/尺寸', () => {
    const entries = Object.entries(LITEGRAPH_THEME);
    expect(entries).toHaveLength(27);
    for (const [type, theme] of entries) {
      expect(type).toBeTruthy();
      expect(theme.label).toBeTruthy();
      expect(theme.icon).toBeTruthy();
      expect(theme.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(theme.size[0]).toBeGreaterThan(0);
      expect(theme.size[1]).toBeGreaterThan(0);
      expect(['source', 'process', 'ai', 'output', 'view']).toContain(theme.group);
    }
  });

  it('含全部 5 个分组', () => {
    const groups = new Set(Object.values(LITEGRAPH_THEME).map((t) => t.group));
    expect(groups).toEqual(new Set(['source', 'process', 'ai', 'output', 'view']));
  });

  it('需要 DOM 的节点恰好是地图/图表/表格/3D/图片/文件/AI图像', () => {
    const needsDom = Object.entries(LITEGRAPH_THEME)
      .filter(([, t]) => t.needsDom)
      .map(([type]) => type)
      .sort();
    expect(needsDom).toEqual(
      ['3d-viewer', 'chart', 'file', 'image', 'image-ai', 'map', 'table'].sort(),
    );
  });
});

describe('buildLiteGraphSpec', () => {
  it('节点/连线数量与输入一致，position 直接沿用', () => {
    const spec = buildLiteGraphSpec(flylineGraph());
    expect(spec.nodes).toHaveLength(3);
    expect(spec.links).toHaveLength(2);
    expect(spec.droppedLinks).toHaveLength(0);
    expect(spec.nodes.map((n) => n.pos)).toEqual([
      [80, 120],
      [531.6, 113.58],
      [930, 20],
    ]);
  });

  it('type/title 正确映射，空 title 回落到主题标签', () => {
    const graph = flylineGraph();
    graph.nodes[1].title = '';
    const spec = buildLiteGraphSpec(graph);
    expect(spec.nodes[0].type).toBe('text');
    expect(spec.nodes[0].title).toBe('车辆出入数据');
    expect(spec.nodes[1].title).toBe('格式转换'); // 空 title → 主题 label
  });

  it('缺 position 的节点按网格自动排布，不全部堆在原点', () => {
    const graph = flylineGraph();
    delete graph.nodes[0].position;
    delete graph.nodes[1].position;
    delete graph.nodes[2].position;
    const spec = buildLiteGraphSpec(graph);
    const uniq = new Set(spec.nodes.map((n) => `${n.pos[0]},${n.pos[1]}`));
    expect(uniq.size).toBe(3);
  });

  it('端点不存在的连线被记入 droppedLinks 而不是静默吞掉', () => {
    const graph = flylineGraph();
    graph.edges.push({ id: 'e-ghost', source: 'n-text', target: 'not-exist' });
    graph.edges.push({ id: 'e-self', source: 'n-map', target: 'n-map' });
    const spec = buildLiteGraphSpec(graph);
    expect(spec.links).toHaveLength(2);
    expect(spec.droppedLinks.map((l) => l.id)).toEqual(['e-ghost', 'e-self']);
  });

  it('未知 type 的节点被跳过（脏数据兜底）', () => {
    const graph = flylineGraph();
    (graph.nodes as unknown as Array<Record<string, unknown>>).push({
      id: 'n-weird',
      type: 'not-a-real-type',
      title: '脏数据',
      params: {},
    });
    const spec = buildLiteGraphSpec(graph);
    expect(spec.nodes.map((n) => n.id)).toEqual(['n-text', 'n-convert', 'n-map']);
  });
});

describe('summarizeParams', () => {
  it('优先用 content，并压成一行', () => {
    const summary = summarizeParams('text', {
      content: '第一行\n第二行  多余空格',
      width: 325,
    });
    expect(summary).toBe('第一行 第二行 多余空格');
  });

  it('content 超长时截断并加省略号', () => {
    const summary = summarizeParams('data', { content: 'x'.repeat(200) });
    expect(summary.endsWith('…')).toBe(true);
    expect(summary.length).toBeLessThan(60);
  });

  it('没有 content 时依次回落到 template / fileName / title', () => {
    expect(summarizeParams('template', { template: '{{input}}' })).toBe('{{input}}');
    expect(summarizeParams('export-file', { fileName: 'export' })).toBe('export');
    expect(summarizeParams('report', { title: '分析报告' })).toBe('分析报告');
  });

  it('有 layers 时显示图层数量', () => {
    expect(summarizeParams('map', { layers: [{}, {}, {}] })).toBe('3 个图层');
  });

  it('没有任何可展示字段时给出参数项数', () => {
    expect(summarizeParams('filter', { logic: 'and', maxWidth: 14 })).toBe('参数 2 项');
  });
});

describe('detailOf', () => {
  it('坐标系相同时只显示一次', () => {
    expect(detailOf('convert', { sourceCrs: 'wgs84', targetCrs: 'wgs84' })).toBe('坐标 WGS84');
  });

  it('坐标系不同时显示转换方向', () => {
    expect(detailOf('convert', { sourceCrs: 'wgs84', targetCrs: 'gcj02' })).toBe(
      '坐标 WGS84 · → GCJ02',
    );
  });

  it('需要 DOM 的节点标注出来，并带上尺寸', () => {
    const detail = detailOf('map', { width: 520, height: 520 });
    expect(detail).toContain('canvas 无法内嵌真实内容');
    expect(detail).toContain('520×520');
  });
});

// ---------------------------------------------------------------------------
// createNode：用结构化假 LiteGraph 验证映射逻辑（不需要真 litegraph / canvas）
// ---------------------------------------------------------------------------

interface FakeNode extends LiteNodeLike {
  __inputs: string[];
  __outputs: string[];
  __summary?: string;
  __detail?: string;
}

/** 造一个最小可用的假 LiteGraph，记录注册与创建行为。 */
function fakeLiteGraph(): {
  api: LiteGraphLike;
  base: LiteNodeBaseCtor;
  registered: string[];
  created: FakeNode[];
} {
  const registered: string[] = [];
  const created: FakeNode[] = [];

  class FakeNodeImpl implements FakeNode {
    pos: number[] = [0, 0];
    size: number[] = [0, 0];
    title = '';
    type?: string;
    __inputs: string[] = [];
    __outputs: string[] = [];
    __summary?: string;
    __detail?: string;
    constructor(title?: string) {
      this.title = title ?? '';
    }
    addInput(name: string): unknown {
      this.__inputs.push(name);
      return undefined;
    }
    addOutput(name: string): unknown {
      this.__outputs.push(name);
      return undefined;
    }
    connect(): unknown {
      return undefined;
    }
    setSize(s: [number, number]): void {
      this.size = s;
    }
  }

  const api: LiteGraphLike = {
    registerNodeType(type: string): void {
      registered.push(type);
    },
    createNode(type: string): LiteNodeLike {
      const node = new FakeNodeImpl();
      node.type = type;
      created.push(node);
      return node;
    },
  };

  return { api, base: FakeNodeImpl as unknown as LiteNodeBaseCtor, registered, created };
}

describe('registerTpsNodeTypes', () => {
  it('为 27 种 type 全部注册', () => {
    const { api, base, registered } = fakeLiteGraph();
    registerTpsNodeTypes(api, base);
    expect(registered).toHaveLength(27);
    expect(new Set(registered).size).toBe(27);
  });

  it('注册出的类继承传入的基类，并在构造时套上主题外观', () => {
    const captured: Array<new (t?: string, ty?: string) => LiteNodeLike> = [];
    const api: LiteGraphLike = {
      registerNodeType: (_type, ctor) => {
        captured.push(ctor);
      },
      createNode: () => null,
    };
    class Base {
      size: number[] = [0, 0];
      title?: string;
      color?: string;
      bgcolor?: string;
      boxcolor?: string;
      shape?: string;
      onDrawForeground?(ctx: CanvasRenderingContext2D): void;
      constructor(title?: string) {
        this.title = title;
      }
    }
    registerTpsNodeTypes(api, Base as unknown as LiteNodeBaseCtor);
    expect(captured).toHaveLength(27);

    // 第 0 个注册的是 data
    const Instance = new captured[0]('自定义标题', 'data') as LiteNodeLike & {
      onDrawForeground?: unknown;
    };
    expect(Instance).toBeInstanceOf(Base);
    expect(Instance.title).toBe('自定义标题');
    expect(Instance.size).toEqual(LITEGRAPH_THEME.data.size);
    expect(typeof Instance.onDrawForeground).toBe('function');
  });
});

describe('decorateTpsNode', () => {
  it('写入主题配色与尺寸', () => {
    const node: {
      size: number[];
      color?: string;
      bgcolor?: string;
      boxcolor?: string;
      shape?: string;
      onDrawForeground?(ctx: CanvasRenderingContext2D): void;
    } = { size: [0, 0] };
    decorateTpsNode(node, LITEGRAPH_THEME.chart);
    expect(node.color).toBe(LITEGRAPH_THEME.chart.color);
    expect(node.size).toEqual([300, 240]);
    expect(node.shape).toBe('round');
    expect(typeof node.onDrawForeground).toBe('function');
  });

  it('绘制函数在尺寸为 0 时安全返回，不抛错（不依赖任何 ctx 方法）', () => {
    const node: {
      size: number[];
      onDrawForeground?(ctx: CanvasRenderingContext2D): void;
    } = { size: [0, 0] };
    decorateTpsNode(node, LITEGRAPH_THEME.map);
    // size 被 decorateTpsNode 改成了主题尺寸，这里手动压回 0 以命中早退分支
    node.size = [0, 0];
    // ctx 故意只给空对象：尺寸 0 时必须在任何 ctx 调用之前就返回
    const ctx = {} as unknown as CanvasRenderingContext2D;
    expect(() => node.onDrawForeground?.(ctx)).not.toThrow();
  });
});

describe('createNode', () => {
  it('写入 position / title / 尺寸 / 摘要，并按主题加端口', () => {
    const { api, created } = fakeLiteGraph();
    const spec = buildLiteGraphSpec(flylineGraph());
    const node = createNode(api, spec.nodes[2]) as FakeNode;

    expect(node).not.toBeNull();
    expect(created).toHaveLength(1);
    expect(node.pos).toEqual([930, 20]);
    expect(node.title).toBe('地图视图');
    // map 主题尺寸 300×240
    expect(node.size).toEqual([300, 240]);
    // map 是 1 进 0 出
    expect(node.__inputs).toEqual(['输入']);
    expect(node.__outputs).toEqual([]);
    expect(node.__summary).toBe('0 个图层');
    expect(node.__detail).toContain('520×520');
  });

  it('merge 有两个输入端口，编号为 输入1/输入2', () => {
    const { api } = fakeLiteGraph();
    const node = createNode(api, {
      id: 'n-merge',
      type: 'merge',
      title: '数据合并',
      theme: LITEGRAPH_THEME.merge,
      pos: [0, 0],
      summary: '参数 0 项',
      detail: '',
      params: {},
    }) as FakeNode;
    expect(node.__inputs).toEqual(['输入1', '输入2']);
    expect(node.__outputs).toEqual(['输出']);
  });

  it('createNode 返回 null 时调用方跳过（未知 type）', () => {
    const api: LiteGraphLike = {
      registerNodeType: vi.fn(),
      createNode: () => null,
    };
    const spec = buildLiteGraphSpec(flylineGraph());
    expect(createNode(api, spec.nodes[0])).toBeNull();
  });
});
