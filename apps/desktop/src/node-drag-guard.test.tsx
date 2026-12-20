/**
 * 节点内交互控件不得抢走「拖节点」的手势 —— 回归测试。
 *
 * ## 用户报告的 bug
 *
 * 「格式转换这里有bug，我点击里面的 select 然后松开。然后我不选，移动鼠标，
 * 节点位置会变，交互很不好」
 *
 * ## 根因
 *
 * React Flow 的节点拖拽走 d3-drag。它在 `mousedown` 时跑一遍 filter：
 *
 * ```js
 * .filter((event) => !event.button &&
 *   (!noDragClassName || !hasSelector(event.target, `.${noDragClassName}`, domNode)) && ...)
 * ```
 *
 * `hasSelector` 从 `event.target` 一路往上走到节点根 DOM，祖先链上有 `nodrag`
 * 就返回 false（不启动拖拽）。项目里 `nodrag` 用量为零，于是：
 *
 * 1. 在 `<select>` 上 mousedown → filter 通过 → d3 往 window 挂
 *    `mousemove.drag` / `mouseup.drag`
 * 2. macOS 原生 select 的下拉菜单是**独立系统窗口**，松开鼠标时 `mouseup`
 *    被 OS 弹窗吃掉 → window 上的 `mouseup.drag` 永远不来
 * 3. 手势一直挂着 → 之后移动鼠标超过 `nodeDragThreshold`（默认 1px）
 *    就立刻 `startDrag()`，节点跟着鼠标走
 *
 * 同类问题还有更严重的两处：
 * - **map 节点**：在地图上拖动平移，节点被拖走（实测位移 120.7px，
 *   OpenLayers 视图完全不动）
 * - **text 节点编辑态**：拖选文字会拖走节点
 *
 * ## 为什么 `onMouseDown` stopPropagation 不管用
 *
 * d3-drag 的监听器挂在**节点根 div** 上（原生），React 合成事件挂在 root
 * container 上。事件先到 d3，React 收到时拖拽已经开始了。只有 `nodrag`
 * class 能让 d3 的 filter 一开始就返回 false。
 *
 * ## 这些断言防什么
 *
 * 防「以后加控件时忘了带 nodrag」，以及「修过头把整个容器禁掉，导致节点
 * 几乎挪不动」。
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import {
  NodeEditor,
  TableNode,
  ChartNode,
  MapNode,
  GenericNode,
} from '@tongqu/workflow-ui';

/**
 * 与 React Flow 的 `hasSelector` 同逻辑：从 target 往上找带 `nodrag` 的祖先。
 *
 * 照抄自 `@xyflow/system` —— 拖拽 filter 就是用它判定的，测试必须同构，
 * 否则「祖先带」这种实现方式会被误判为失败。
 */
function hasNoDragAncestor(el: Element | null): boolean {
  let cur: Element | null = el;
  while (cur) {
    if (cur.classList.contains('nodrag')) return true;
    cur = cur.parentElement;
  }
  return false;
}

/** 容器里所有会吃鼠标手势的交互控件 */
function interactiveControls(root: ParentNode): Element[] {
  return Array.from(
    root.querySelectorAll('select, input, textarea, button, [contenteditable]'),
  );
}

function renderNode(ui: React.ReactElement) {
  return render(<ReactFlowProvider>{ui}</ReactFlowProvider>);
}

/** GenericNode 的最小 props */
const genericBase = {
  title: '格式转换',
  params: { width: 325 },
  active: false,
  onWidthChange: () => {},
  onContentChange: () => {},
  icon: '🔄',
  label: '格式转换',
  onParamsChange: () => {},
};

describe('GenericNode — 参数控件不抢节点拖拽', () => {
  const CONVERT_HINTS = {
    summary: '数据格式自动识别。这里只需声明坐标系。',
    fields: [
      {
        key: 'sourceCrs',
        title: '源坐标系',
        description: '输入坐标是什么坐标系。',
        options: [
          { value: 'wgs84', label: 'WGS84' },
          { value: 'gcj02', label: 'GCJ-02' },
        ],
      },
    ],
  };

  it('★ 节点内每个交互控件都有 nodrag 祖先', () => {
    const { container } = renderNode(
      <GenericNode
        {...genericBase}
        params={{ width: 325, sourceCrs: 'wgs84', maxWidth: 9, color: '蓝', showDots: true }}
        fieldHints={CONVERT_HINTS}
      />,
    );
    const controls = interactiveControls(container);
    expect(controls.length).toBeGreaterThan(0);
    for (const el of controls) {
      expect(hasNoDragAncestor(el)).toBe(true);
    }
  });

  it('★ 参数区容器自身不带 nodrag —— 否则节点几乎挪不动', () => {
    renderNode(<GenericNode {...genericBase} fieldHints={CONVERT_HINTS} />);
    const panel = screen.getByTestId('node-params-inline');
    expect(panel.classList.contains('nodrag')).toBe(false);
  });

  it('★ 参数区带 nowheel —— 列表自己能滚，滚轮不该缩放画布', () => {
    renderNode(<GenericNode {...genericBase} fieldHints={CONVERT_HINTS} />);
    expect(screen.getByTestId('node-params-inline').classList.contains('nowheel')).toBe(true);
  });
});

describe('MapNode — 地图手势不抢节点拖拽', () => {
  beforeEach(() => {
    // MapNode 用 ResizeObserver —— happy-dom 里可能没有
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
  });

  const mapBase = {
    title: '地图',
    params: { width: 325 },
    active: false,
    onWidthChange: () => {},
  };

  /**
   * ★ 这是影响最大的一处：地图要能拖动平移，节点不能跟着跑。
   *
   * 实测（真实浏览器 + 像素取证）：容器不带 nodrag 时，在地图上拖 120px →
   * 节点位移 120.7px、OpenLayers 视图纹丝不动；带上之后节点位移 0px、
   * 地图真的平移了、滚轮缩放的是地图而不是画布。
   */
  it('★ 地图容器带 nodrag —— 在地图上拖动是平移地图，不是拖节点', () => {
    const { container } = renderNode(
      <MapNode {...mapBase} output={undefined} onParamsChange={() => {}} />,
    );
    // 地图容器是 OpenLayers 的挂载点（空态时也在 DOM 里）
    const nodes = container.querySelectorAll('.absolute.inset-0');
    const mapContainer = Array.from(nodes).find((el) =>
      el.classList.contains('nodrag'),
    );
    expect(mapContainer).toBeTruthy();
  });

  it('★ 地图容器带 nowheel —— 滚轮缩放地图，不缩放画布', () => {
    const { container } = renderNode(
      <MapNode {...mapBase} output={undefined} onParamsChange={() => {}} />,
    );
    const mapContainer = Array.from(
      container.querySelectorAll('.absolute.inset-0'),
    ).find((el) => el.classList.contains('nowheel'));
    expect(mapContainer).toBeTruthy();
  });

  it('★ 地图容器带 nopan —— 拖动地图不触发画布平移', () => {
    const { container } = renderNode(
      <MapNode {...mapBase} output={undefined} onParamsChange={() => {}} />,
    );
    const mapContainer = Array.from(
      container.querySelectorAll('.absolute.inset-0'),
    ).find((el) => el.classList.contains('nopan'));
    expect(mapContainer).toBeTruthy();
  });

  it('★ 放大按钮带 nodrag —— 它的 onMouseDown stopPropagation 拦不住 d3', () => {
    renderNode(
      <MapNode {...mapBase} output={undefined} onMaximize={() => {}} onParamsChange={() => {}} />,
    );
    const btn = screen.getByTestId('map-node-maximize');
    expect(btn.classList.contains('nodrag')).toBe(true);
  });

  it('★ 地图参数面板里的控件都有 nodrag 祖先', () => {
    const { container } = renderNode(
      <MapNode
        {...mapBase}
        output={undefined}
        onParamsChange={() => {}}
        fieldHints={{
          fields: [
            {
              key: 'autoFit',
              title: '自动适配',
              description: '是否自动缩放到数据范围。',
              options: [
                { value: 'true', label: '开' },
                { value: 'false', label: '关' },
              ],
            },
          ],
        }}
      />,
    );
    const panel = container.querySelector('[data-testid="map-node-params"]');
    expect(panel).toBeTruthy();
    const controls = interactiveControls(panel!);
    expect(controls.length).toBeGreaterThan(0);
    for (const el of controls) {
      expect(hasNoDragAncestor(el)).toBe(true);
    }
  });
});

describe('NodeEditor — 编辑态不抢节点拖拽', () => {
  const editorBase = {
    type: 'text' as const,
    active: false,
    params: { width: 325, content: '一段文本' },
    messages: [],
    draft: '',
    pending: false,
    onTitleChange: () => {},
    onDraftChange: () => {},
    onSend: () => {},
    onWidthChange: () => {},
  };

  it('★ 编辑态 contentEditable 带 nodrag —— 拖选文字不拖走节点', () => {
    const { container } = renderNode(
      <NodeEditor {...editorBase} title="文本" onContentChange={() => {}} />,
    );
    fireEvent.doubleClick(screen.getByText('一段文本'));
    const editable = container.querySelector('[contenteditable="true"]');
    expect(editable).toBeTruthy();
    expect(editable!.classList.contains('nodrag')).toBe(true);
  });

  it('★ 编辑态 contentEditable 带 nowheel —— 滚轮滚正文，不缩放画布', () => {
    const { container } = renderNode(
      <NodeEditor {...editorBase} title="文本" onContentChange={() => {}} />,
    );
    fireEvent.doubleClick(screen.getByText('一段文本'));
    const editable = container.querySelector('[contenteditable="true"]');
    expect(editable!.classList.contains('nowheel')).toBe(true);
  });

  it('非编辑态不渲染 contentEditable（正文 pointer-events-none，不吃手势）', () => {
    const { container } = renderNode(
      <NodeEditor {...editorBase} title="文本" onContentChange={() => {}} />,
    );
    expect(container.querySelector('[contenteditable="true"]')).toBeNull();
  });
});

describe('TableNode — 分页按钮不抢节点拖拽', () => {
  /** 造一份超过一页的数据，逼出分页栏 */
  const rows = Array.from({ length: 200 }, (_, i) => ({ id: i, name: `第 ${i} 行` }));

  it('★ 分页按钮带 nodrag', () => {
    const { container } = renderNode(
      <TableNode
        title="表格"
        params={{ width: 325 }}
        active={false}
        onWidthChange={() => {}}
        output={{ type: 'view', viewType: 'table', data: rows }}
      />,
    );
    const prev = screen.getByLabelText('上一页');
    const next = screen.getByLabelText('下一页');
    expect(prev.classList.contains('nodrag')).toBe(true);
    expect(next.classList.contains('nodrag')).toBe(true);
    // 控件集合里也不该有漏网的
    for (const el of interactiveControls(container)) {
      expect(hasNoDragAncestor(el)).toBe(true);
    }
  });

  it('★ 表体带 nowheel —— 表格自己能滚，滚轮不该缩放画布', () => {
    const { container } = renderNode(
      <TableNode
        title="表格"
        params={{ width: 325 }}
        active={false}
        onWidthChange={() => {}}
        output={{ type: 'view', viewType: 'table', data: rows }}
      />,
    );
    const scroller = Array.from(container.querySelectorAll('.overflow-auto')).find((el) =>
      el.classList.contains('nowheel'),
    );
    expect(scroller).toBeTruthy();
  });
});

describe('ChartNode — 图表容器不抢节点拖拽', () => {
  it('★ 图表容器带 nodrag / nowheel / nopan —— 拖图表不拖节点，滚轮缩放图表不缩放画布', () => {
    const { container } = renderNode(
      <ChartNode
        title="图表"
        params={{ width: 325 }}
        active={false}
        onWidthChange={() => {}}
        output={undefined}
      />,
    );
    // 图表容器没有 testid，按 ECharts 挂载点找（ChartNode 用 ref 挂到 .absolute.inset-0）
    const chartContainer = Array.from(
      container.querySelectorAll('.absolute.inset-0'),
    ).find((el) => el.classList.contains('nodrag'));
    expect(chartContainer, '图表容器必须带 nodrag').toBeTruthy();
    expect(chartContainer!.classList.contains('nowheel')).toBe(true);
    expect(chartContainer!.classList.contains('nopan')).toBe(true);
  });
});

/**
 * 兜底：整个节点组件树里，任何会吃手势的控件都不允许「裸奔」。
 *
 * 以后新增节点类型或新控件忘了带 nodrag，这条会红。
 */
describe('兜底 — 节点组件里不允许出现没有 nodrag 祖先的交互控件', () => {
  beforeEach(() => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
  });

  it('GenericNode / MapNode / TableNode / NodeEditor 全量扫一遍', () => {
    const cases: Array<{ name: string; ui: React.ReactElement }> = [
      {
        name: 'GenericNode',
        ui: (
          <GenericNode
            {...genericBase}
            params={{ width: 325, maxWidth: 9, color: '蓝', showDots: true }}
          />
        ),
      },
      {
        name: 'MapNode',
        ui: (
          <MapNode
            title="地图"
            params={{ width: 325 }}
            active={false}
            onWidthChange={() => {}}
            output={undefined}
            onMaximize={() => {}}
            onParamsChange={() => {}}
          />
        ),
      },
      {
        name: 'TableNode',
        ui: (
          <TableNode
            title="表格"
            params={{ width: 325 }}
            active={false}
            onWidthChange={() => {}}
            output={{
              type: 'view',
              viewType: 'table',
              data: Array.from({ length: 200 }, (_, i) => ({ id: i })),
            }}
          />
        ),
      },
    ];

    for (const c of cases) {
      const { container, unmount } = renderNode(c.ui);
      const controls = interactiveControls(container);
      const naked = controls.filter((el) => !hasNoDragAncestor(el));
      expect(
        naked.length,
        `${c.name} 有 ${naked.length} 个控件没有 nodrag 祖先: ${naked
          .map(
            (e) =>
              `${e.tagName.toLowerCase()}${e.getAttribute('data-testid') ? `[${e.getAttribute('data-testid')}]` : ''}`,
          )
          .join(', ')}`,
      ).toBe(0);
      unmount();
    }
  });
});
