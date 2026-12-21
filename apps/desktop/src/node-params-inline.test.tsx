/**
 * ComfyUI 式节点内联参数编辑的组件测试。
 *
 * ## 为什么这个交互值得单独测
 *
 * 用户明确要求「参数放在节点里面，像 ComfyUI 那样」，
 * 不是节点外的浮层。所以关键断言是：
 * **参数面板渲染在节点 DOM 内部**，而不是 body 上的浮层。
 *
 * 这类「渲染位置」的问题单靠代码 review 看不出来 —— 必须真的渲染出来看。
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { NodeParamsInline } from '@tongqu/workflow-ui';
import type { WorkflowNode } from '@tongqu/workflow-core';

function makeNode(params: Record<string, unknown>): WorkflowNode {
  return {
    id: 'n1',
    type: 'convert',
    title: '格式转换',
    params,
    position: { x: 0, y: 0 },
  } as unknown as WorkflowNode;
}

type TestHints = {
  summary?: string;
  fields: Array<{
    key: string;
    title: string;
    description: string;
    options?: Array<{ value: string; label: string }>;
  }>;
};

function setup(params: Record<string, unknown> = {}, hints: TestHints | null = null) {
  const onChange = vi.fn();
  const { container } = render(
    <NodeParamsInline
      node={makeNode(params)}
      onChange={onChange}
      hints={hints}
      crsWarning={null}
    />,
  );
  return { onChange, container };
}

const HINTS = {
  summary: '格式转换节点同时定义了这批数据的坐标格式。',
  fields: [
    {
      key: 'from',
      title: '源格式',
      description: '输入数据的格式。',
      options: [
        { value: 'csv', label: 'CSV' },
        { value: 'json', label: 'JSON' },
      ],
    },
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

describe('NodeParamsInline — 渲染位置与结构', () => {
  it('渲染出容器', () => {
    setup();
    expect(screen.getByTestId('node-params-inline')).toBeTruthy();
  });

  it('★ 面板在传入的容器内（不是 portal 到 body）', () => {
    const { container } = setup();
    const panel = screen.getByTestId('node-params-inline');
    expect(container.contains(panel)).toBe(true);
  });
});

describe('NodeParamsInline — 只显示有值的参数', () => {
  it('没有值的参数不显示（避免一排空行）', () => {
    setup({ from: 'csv' });
    // from 有值 → 显示
    expect(screen.getByTestId('node-param-row-from')).toBeTruthy();
    // color 没值 → 不显示
    expect(screen.queryByTestId('node-param-row-color')).toBeNull();
  });

  it('有值的普通参数显示', () => {
    setup({ maxWidth: 25 });
    expect(screen.getByTestId('node-param-row-maxWidth')).toBeTruthy();
  });

  it('内部参数（width/height/content 等）不显示', () => {
    setup({ width: 325, height: 325, content: 'CSV原文', maxWidth: 9 });
    expect(screen.queryByTestId('node-param-row-width')).toBeNull();
    expect(screen.queryByTestId('node-param-row-height')).toBeNull();
    expect(screen.queryByTestId('node-param-row-content')).toBeNull();
    expect(screen.getByTestId('node-param-row-maxWidth')).toBeTruthy();
  });
});

describe('NodeParamsInline — 枚举字段', () => {
  it('带 options 的字段总是显示（即使没值）', () => {
    setup({}, HINTS);
    // sourceCrs 没值也要显示，用户才能设置
    expect(screen.getByTestId('node-param-sourceCrs')).toBeTruthy();
  });

  it('下拉选值 → 回调', () => {
    const { onChange } = setup({ sourceCrs: 'wgs84' }, HINTS);
    fireEvent.change(screen.getByTestId('node-param-sourceCrs'), {
      target: { value: 'gcj02' },
    });
    expect(onChange).toHaveBeenCalledWith({ sourceCrs: 'gcj02' });
  });

  it('选「未设置」→ 删除该键', () => {
    const { onChange } = setup({ sourceCrs: 'wgs84' }, HINTS);
    fireEvent.change(screen.getByTestId('node-param-sourceCrs'), { target: { value: '' } });
    const arg = onChange.mock.calls[0][0] as Record<string, unknown>;
    expect('sourceCrs' in arg).toBe(false);
  });
});

describe('NodeParamsInline — 数值编辑', () => {
  it('★ 数值参数编辑后仍是 number', () => {
    const { onChange } = setup({ maxWidth: 9 });
    const input = screen.getByTestId('node-param-maxWidth') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '25' } });
    fireEvent.blur(input);
    const arg = onChange.mock.calls[0][0] as Record<string, unknown>;
    expect(typeof arg.maxWidth).toBe('number');
    expect(arg.maxWidth).toBe(25);
  });

  it('编辑失败（非法数字）→ 不回调，给中文提示', () => {
    const { onChange } = setup({ maxWidth: 9 });
    const input = screen.getByTestId('node-param-maxWidth') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('node-param-error').textContent).toContain('maxWidth');
  });
});

describe('NodeParamsInline — 布尔开关', () => {
  it('点击开关切换值', () => {
    const { onChange } = setup({ showDots: true });
    fireEvent.click(screen.getByTestId('node-param-showDots'));
    const arg = onChange.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.showDots).toBe(false);
  });

  it('开关的 aria-checked 反映当前值', () => {
    setup({ showDots: true });
    expect(screen.getByTestId('node-param-showDots').getAttribute('aria-checked')).toBe('true');
  });
});

describe('NodeParamsInline — 文本编辑', () => {
  it('编辑文本参数', () => {
    const { onChange } = setup({ color: '蓝' });
    const input = screen.getByTestId('node-param-color') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '绿' } });
    fireEvent.blur(input);
    const arg = onChange.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.color).toBe('绿');
  });
});

describe('NodeParamsInline — 增删参数', () => {
  it('删除参数', () => {
    const { onChange } = setup({ maxWidth: 9, color: '蓝' });
    fireEvent.click(screen.getByLabelText('删除 maxWidth'));
    const arg = onChange.mock.calls[0][0] as Record<string, unknown>;
    expect('maxWidth' in arg).toBe(false);
    expect(arg.color).toBe('蓝');
  });

  it('新增参数（纯数字自动转 number）', () => {
    const { onChange } = setup({});
    fireEvent.click(screen.getByTestId('node-param-add'));
    fireEvent.change(screen.getByTestId('node-param-new-key'), { target: { value: 'maxWidth' } });
    fireEvent.change(screen.getByTestId('node-param-new-value'), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: '添加', exact: true } as never));
    const arg = onChange.mock.calls[0][0] as Record<string, unknown>;
    expect(typeof arg.maxWidth).toBe('number');
    expect(arg.maxWidth).toBe(25);
  });

  it('重名 → 报错不写入', () => {
    const { onChange } = setup({ maxWidth: 9 });
    fireEvent.click(screen.getByTestId('node-param-add'));
    fireEvent.change(screen.getByTestId('node-param-new-key'), { target: { value: 'maxWidth' } });
    fireEvent.change(screen.getByTestId('node-param-new-value'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: '添加', exact: true } as never));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByTestId('node-param-error').textContent).toContain('已存在');
  });
});

describe('NodeParamsInline — 说明与警告', () => {
  it('说明只显示一行（点击展开全文）', () => {
    setup({}, HINTS);
    const hint = screen.getByTestId('node-params-hint');
    expect(hint.className).toContain('truncate');
    fireEvent.click(hint);
    // 展开后全文可见（按钮里是截断的 title，展开后有一段完整文本）
    expect(screen.getAllByText(HINTS.summary).length).toBeGreaterThan(0);
  });
});

/**
 * 标签显示规则：提示表里定义了 title 的字段必须显示中文标题。
 *
 * ## 为什么这组用例
 *
 * `lonFields` / `latFields` 这类字段在提示表里只有 `title` 没有 `options`
 * （自由文本，用户填了才显示）。它们走的是通用编辑分支，
 * 曾经直接渲染原始键名 —— 用户看到一排 `lonFields` / `latFields`，
 * 不知道那是什么，得去猜。
 *
 * 提示表里已经写好了「经度列」/「纬度列」，白不用。
 */
describe('NodeParamsInline — 字段标签用提示表的中文标题', () => {
  /** 带 title 但没有 options 的自由文本字段 */
  const FREE_TEXT_HINTS: TestHints = {
    fields: [
      { key: 'lonFields', title: '经度列', description: '哪些列是经度。' },
      { key: 'latFields', title: '纬度列', description: '哪些列是纬度。' },
      { key: 'maxWidth', title: '最大线宽', description: '最高流量对应线的宽度。' },
    ],
  };

  it('★ 文本字段有值时显示中文标题而非原始键名', () => {
    setup({ lonFields: 'from_lon,to_lon' }, FREE_TEXT_HINTS);
    const row = screen.getByTestId('node-param-row-lonFields');
    expect(row.querySelector('label')?.textContent).toBe('经度列');
  });

  it('★ 数值字段有值时显示中文标题', () => {
    setup({ maxWidth: 25 }, FREE_TEXT_HINTS);
    const row = screen.getByTestId('node-param-row-maxWidth');
    expect(row.querySelector('label')?.textContent).toBe('最大线宽');
  });

  it('★ 布尔字段有值时显示中文标题', () => {
    setup({ showDots: true }, {
      fields: [{ key: 'showDots', title: '显示终点圆点', description: '是否用圆点标记终点。' }],
    });
    const row = screen.getByTestId('node-param-row-showDots');
    expect(row.querySelector('label')?.textContent).toBe('显示终点圆点');
  });

  it('提示表里没有的字段仍显示原始键名（不猜中文）', () => {
    setup({ someCustomKey: 'x' }, FREE_TEXT_HINTS);
    const row = screen.getByTestId('node-param-row-someCustomKey');
    expect(row.querySelector('label')?.textContent).toBe('someCustomKey');
  });

  it('没有提示表时显示原始键名', () => {
    setup({ lonFields: 'from_lon' }, null);
    const row = screen.getByTestId('node-param-row-lonFields');
    expect(row.querySelector('label')?.textContent).toBe('lonFields');
  });

  it('鼠标悬停仍能看到原始键名（title 提示）', () => {
    setup({ lonFields: 'from_lon' }, FREE_TEXT_HINTS);
    const label = screen.getByTestId('node-param-row-lonFields').querySelector('label');
    expect(label?.getAttribute('title')).toBe('lonFields');
  });
});

/**
 * convert 节点的精简面板。
 *
 * ## 为什么这组用例
 *
 * 用户明确要求：「格式转化这里，只需要源坐标系和目标坐标系就可以了，添加参数也不需要」。
 *
 * 存量数据里 convert 节点还留着 `from` / `to` / `lonFields` / `latFields`（旧版字段），
 * 执行器已经不读了 —— 面板如果还显示，用户会以为改了有用。必须藏起来。
 */
describe('NodeParamsInline — convert 节点只留坐标系', () => {
  /** 与 nodeFieldHints.CONVERT_HINTS 同构 */
  const CONVERT_HINTS: TestHints & {
    allowAddParam?: boolean;
    hiddenKeys?: readonly string[];
  } = {
    summary: '数据格式自动识别。这里只需声明坐标系。',
    fields: [
      {
        key: 'sourceCrs',
        title: '源坐标系',
        description: '输入数据里的坐标是什么坐标系。',
        options: [
          { value: 'wgs84', label: 'WGS84' },
          { value: 'gcj02', label: 'GCJ-02' },
        ],
      },
      {
        key: 'targetCrs',
        title: '目标坐标系',
        description: '转换后的坐标要是什么坐标系。',
        options: [
          { value: 'wgs84', label: 'WGS84' },
          { value: 'gcj02', label: 'GCJ-02' },
        ],
      },
    ],
    allowAddParam: false,
    hiddenKeys: ['from', 'to', 'lonFields', 'latFields', 'valueFields'],
  };

  /** 桌面端「广州车辆出入飞线」项目的真实存量 params */
  const LEGACY_PARAMS = {
    from: 'csv',
    to: 'json',
    sourceCrs: 'wgs84',
    targetCrs: 'wgs84',
    lonFields: 'from_lon,to_lon',
    latFields: 'from_lat,to_lat',
  };

  it('★ 只显示 sourceCrs / targetCrs 两行', () => {
    setup(LEGACY_PARAMS, CONVERT_HINTS);
    const keys = screen
      .getAllByTestId(/^node-param-row-/)
      .map((r) => r.getAttribute('data-testid')!.replace('node-param-row-', ''));
    expect(keys.sort()).toEqual(['sourceCrs', 'targetCrs']);
  });

  it('★ 不显示旧键 from / to / lonFields / latFields', () => {
    setup(LEGACY_PARAMS, CONVERT_HINTS);
    for (const k of ['from', 'to', 'lonFields', 'latFields', 'valueFields']) {
      expect(screen.queryByTestId(`node-param-row-${k}`)).toBeNull();
    }
  });

  it('★ 没有「添加参数」按钮', () => {
    setup(LEGACY_PARAMS, CONVERT_HINTS);
    expect(screen.queryByTestId('node-param-add')).toBeNull();
  });

  it('★ 隐藏旧键后不会出现「暂无参数」占位', () => {
    setup(LEGACY_PARAMS, CONVERT_HINTS);
    expect(screen.queryByText('暂无参数')).toBeNull();
  });

  it('下拉仍可改坐标系', () => {
    const { onChange } = setup(LEGACY_PARAMS, CONVERT_HINTS);
    fireEvent.change(screen.getByTestId('node-param-targetCrs'), {
      target: { value: 'gcj02' },
    });
    const arg = onChange.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.targetCrs).toBe('gcj02');
    // 旧键原样保留（不因面板不显示就删数据）
    expect(arg.from).toBe('csv');
    expect(arg.lonFields).toBe('from_lon,to_lon');
  });

  it('allowAddParam 未设（map 节点）→ 仍有「添加参数」', () => {
    setup({ color: '蓝' }, { fields: [{ key: 'color', title: '飞线颜色', description: '颜色。' }] });
    expect(screen.getByTestId('node-param-add')).toBeTruthy();
  });

  it('hints 为 null → 仍有「添加参数」（默认允许）', () => {
    setup({ color: '蓝' }, null);
    expect(screen.getByTestId('node-param-add')).toBeTruthy();
  });

  it('hiddenKeys 只影响该节点，不污染全局', () => {
    // 同样的键在没有 hiddenKeys 的节点上照常显示
    setup({ from: 'csv' }, { fields: [] });
    expect(screen.getByTestId('node-param-row-from')).toBeTruthy();
  });
});

/**
 * 节点内控件不能抢走「拖节点」的手势。
 *
 * ## 为什么这组用例
 *
 * 用户实测报告：「我点击里面的 select 然后松开。然后我不选，移动鼠标，
 * 节点位置会变」。
 *
 * 根因在 React Flow 的拖拽实现：d3-drag 在 mousedown 时跑 filter
 * （`hasSelector(target, '.nodrag', nodeRoot)`，从 target 往上找祖先），
 * 通过就往 window 挂 `mousemove.drag` / `mouseup.drag`。原生 `<select>`
 * 的下拉菜单是独立系统窗口，松开鼠标时 mouseup 被 OS 吃掉 → 手势挂着
 * 不放 → 之后移动鼠标超过 nodeDragThreshold 就立刻拖走节点。
 *
 * `onMouseDown` stopPropagation 拦不住（d3 监听器挂在节点根 div 上，
 * 比 React 合成事件先跑），只有 `nodrag` class 能让 filter 一开始就返回 false。
 *
 * ## 这些断言防的是「加控件时忘了带 nodrag」
 *
 * 每个交互控件都要带 `nodrag`；容器**不能**带（否则节点几乎挪不动）。
 */
describe('NodeParamsInline — 控件不抢节点拖拽手势', () => {
  /** 从 target 往上找带 nodrag 的祖先 —— 与 React Flow 的 hasSelector 同逻辑 */
  function hasNoDragAncestor(el: Element | null): boolean {
    let cur: Element | null = el;
    while (cur) {
      if (cur.classList.contains('nodrag')) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  /** 当前渲染出的所有交互控件 */
  function interactiveControls(container: HTMLElement): Element[] {
    return Array.from(container.querySelectorAll('select, input, button'));
  }

  it('★ 下拉（select）带 nodrag —— 用户报的 bug 就出在这里', () => {
    setup({ sourceCrs: 'wgs84' }, HINTS);
    const select = screen.getByTestId('node-param-sourceCrs');
    expect(select.classList.contains('nodrag')).toBe(true);
    // select 自己也带、祖先也带，两条路都成立
    expect(hasNoDragAncestor(select)).toBe(true);
    // 容器不能带 nodrag（否则节点几乎挪不动）
    expect(screen.getByTestId('node-params-inline').classList.contains('nodrag')).toBe(false);
  });

  it('★ 数值输入框带 nodrag', () => {
    setup({ maxWidth: 9 });
    expect(screen.getByTestId('node-param-maxWidth').classList.contains('nodrag')).toBe(true);
  });

  it('★ 文本输入框带 nodrag', () => {
    setup({ color: '蓝' });
    expect(screen.getByTestId('node-param-color').classList.contains('nodrag')).toBe(true);
  });

  it('★ 布尔开关带 nodrag', () => {
    setup({ showDots: true });
    expect(screen.getByTestId('node-param-showDots').classList.contains('nodrag')).toBe(true);
  });

  it('★ 删除按钮带 nodrag', () => {
    setup({ maxWidth: 9 });
    expect(screen.getByLabelText('删除 maxWidth').classList.contains('nodrag')).toBe(true);
  });

  it('★ 说明按钮带 nodrag', () => {
    setup({}, HINTS);
    expect(screen.getByTestId('node-params-hint').classList.contains('nodrag')).toBe(true);
  });

  it('★ 新增参数表单的控件全带 nodrag', () => {
    const { container } = setup({});
    fireEvent.click(screen.getByTestId('node-param-add'));
    for (const el of interactiveControls(container)) {
      expect(hasNoDragAncestor(el)).toBe(true);
    }
  });

  it('★ 兜底：渲染出的每个交互控件都有 nodrag 祖先', () => {
    // 一次性铺满所有控件类型 —— 以后新增控件忘了带 nodrag，这条会红
    const { container } = setup(
      { sourceCrs: 'wgs84', maxWidth: 9, color: '蓝', showDots: true },
      HINTS,
    );
    const controls = interactiveControls(container);
    expect(controls.length).toBeGreaterThanOrEqual(5);
    for (const el of controls) {
      expect(hasNoDragAncestor(el)).toBe(true);
    }
  });

  it('参数区带 nowheel —— 列表自己能滚，滚轮不该缩放画布', () => {
    setup({ maxWidth: 9 });
    expect(screen.getByTestId('node-params-inline').classList.contains('nowheel')).toBe(true);
  });

  it('标签和行容器不带 nodrag —— 空白处仍能拖节点', () => {
    setup({ color: '蓝' });
    const row = screen.getByTestId('node-param-row-color');
    expect(row.classList.contains('nodrag')).toBe(false);
    expect(row.querySelector('label')?.classList.contains('nodrag')).toBe(false);
  });
});

describe('参数菜单浮层', () => {
  it('选项脱离参数容器，选择后更新参数并关闭', () => {
    const { container, onChange } = setup({ from: 'csv' }, HINTS);
    fireEvent.click(screen.getByRole('button', { name: '源格式' }));
    const menu = screen.getByRole('listbox', { name: '源格式' });
    expect(container.contains(menu)).toBe(false);
    expect(menu.style.position).toBe('fixed');
    fireEvent.click(within(menu).getByRole('option', { name: 'JSON' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ from: 'json' }));
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
