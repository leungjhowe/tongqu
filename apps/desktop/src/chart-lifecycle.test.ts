/**
 * ChartNode 生命周期决策回归测试。
 *
 * ## 针对的必现 bug「容器尺寸 0 时图表永久空白」
 *
 * 旧实现两处缺陷叠加：
 *   1. 挂载 effect `if (containerRef.current.clientWidth === 0) return;` → 放弃 init
 *   2. ResizeObserver 回调只做 `chartRef.current?.resize()` → 对 null 实例是 no-op
 *
 * 于是 `chartRef.current` 永远为 null，容器从 0 变为有尺寸后图表永久空白且不报错。
 *
 * 决策逻辑抽成了纯函数 `resolveLifecycleAction`（chartLifecycle.ts），
 * 这里脱离 ECharts / canvas 直接验证：**尺寸 0 时也必须返回 'init'**。
 */
import { describe, it, expect } from 'vitest';
import { resolveLifecycleAction, hasUsableSize } from '@tongqu/workflow-ui';
import type { ChartLifecycleInput } from '@tongqu/workflow-ui';

/** 构造输入的便捷工厂 — 默认是「有数据、有容器、实例缺失」的待初始化状态 */
function input(overrides: Partial<ChartLifecycleInput> = {}): ChartLifecycleInput {
  return {
    canRender: true,
    hasInstance: false,
    hasContainer: true,
    width: 300,
    height: 300,
    ...overrides,
  };
}

describe('resolveLifecycleAction — 尺寸 0 回归', () => {
  it('容器 0×0 且实例缺失 → 必须 init（核心回归点）', () => {
    // 旧实现在这里 return，导致图表永久空白
    expect(
      resolveLifecycleAction(input({ width: 0, height: 0 })),
    ).toBe('init');
  });

  it('宽度 0 高度非 0 → 仍必须 init', () => {
    expect(resolveLifecycleAction(input({ width: 0, height: 200 }))).toBe('init');
  });

  it('高度 0 宽度非 0 → 仍必须 init', () => {
    expect(resolveLifecycleAction(input({ width: 200, height: 0 }))).toBe('init');
  });

  it('负尺寸（异常布局）→ 仍必须 init', () => {
    expect(
      resolveLifecycleAction(input({ width: -1, height: -1 })),
    ).toBe('init');
  });

  it('尺寸 0 不改变任何其他分支的结论', () => {
    // 尺寸对决策完全无影响：同一组 (canRender/hasInstance/hasContainer)
    // 在 0×0 与 300×300 下结论必须一致
    const combos: Array<Partial<ChartLifecycleInput>> = [
      { canRender: true, hasInstance: false, hasContainer: true },
      { canRender: true, hasInstance: true, hasContainer: true },
      { canRender: false, hasInstance: false, hasContainer: true },
      { canRender: true, hasInstance: false, hasContainer: false },
    ];
    for (const combo of combos) {
      const zero = resolveLifecycleAction(input({ ...combo, width: 0, height: 0 }));
      const sized = resolveLifecycleAction(input({ ...combo, width: 300, height: 300 }));
      expect(zero).toBe(sized);
    }
  });
});

describe('resolveLifecycleAction — 常规分支', () => {
  it('实例已存在 → resize（不再重复 init）', () => {
    expect(resolveLifecycleAction(input({ hasInstance: true }))).toBe('resize');
  });

  it('实例已存在且尺寸 0 → 仍是 resize（交由 ECharts 自行处理）', () => {
    expect(
      resolveLifecycleAction(input({ hasInstance: true, width: 0, height: 0 })),
    ).toBe('resize');
  });

  it('实例缺失且有尺寸 → init', () => {
    expect(resolveLifecycleAction(input({ width: 300, height: 300 }))).toBe('init');
  });
});

describe('resolveLifecycleAction — 不该动的情况', () => {
  it('空态（canRender=false）→ none，不创建 canvas', () => {
    expect(resolveLifecycleAction(input({ canRender: false }))).toBe('none');
  });

  it('空态且已有实例 → 仍是 none（由清理逻辑 dispose）', () => {
    expect(
      resolveLifecycleAction(input({ canRender: false, hasInstance: true })),
    ).toBe('none');
  });

  it('容器未挂载 → none', () => {
    expect(resolveLifecycleAction(input({ hasContainer: false }))).toBe('none');
  });

  it('容器未挂载且空态 → none', () => {
    expect(
      resolveLifecycleAction(input({ canRender: false, hasContainer: false })),
    ).toBe('none');
  });
});

describe('resolveLifecycleAction — 0 → 有尺寸 的完整恢复序列', () => {
  it('模拟旧 bug 场景：尺寸 0 挂载 → ResizeObserver 观察到有尺寸', () => {
    // 1. 首次挂载，容器尚未布局（0×0），实例缺失
    const first = resolveLifecycleAction(
      input({ hasInstance: false, width: 0, height: 0 }),
    );
    // 关键：必须 init。旧实现 return → 实例永远 null → 永久空白
    expect(first).toBe('init');

    // 2. 假设 init 已完成（0×0 实例存在），ResizeObserver 观察到 300×300
    const second = resolveLifecycleAction(
      input({ hasInstance: true, width: 300, height: 300 }),
    );
    // 走 resize 分支 → ECharts 从 0×0 恢复到 300×300
    expect(second).toBe('resize');
  });

  it('若 init 因故未完成，ResizeObserver 观察到尺寸时补做 init 而非 no-op', () => {
    // 实例仍为 null，但容器已有尺寸 → 补做 init（不是 no-op 跳过）
    const action = resolveLifecycleAction(
      input({ hasInstance: false, width: 300, height: 300 }),
    );
    expect(action).toBe('init');
  });

  it('容器从有尺寸回落到 0 再恢复，决策始终稳定', () => {
    const seq: Array<[number, number, boolean]> = [
      [0, 0, false], // 初始 0×0
      [300, 300, true], // 布局完成
      [0, 0, true], // 面板折叠等导致归零
      [300, 300, true], // 再次展开
    ];
    const actions = seq.map(([width, height, hasInstance]) =>
      resolveLifecycleAction(input({ width, height, hasInstance })),
    );
    expect(actions).toEqual(['init', 'resize', 'resize', 'resize']);
  });
});

describe('hasUsableSize — 诊断辅助', () => {
  it('0×0 → false', () => {
    expect(hasUsableSize(0, 0)).toBe(false);
  });

  it('任一维度为 0 → false', () => {
    expect(hasUsableSize(0, 300)).toBe(false);
    expect(hasUsableSize(300, 0)).toBe(false);
  });

  it('两维均非 0 → true', () => {
    expect(hasUsableSize(300, 300)).toBe(true);
    expect(hasUsableSize(1, 1)).toBe(true);
  });

  it('负尺寸 → false', () => {
    expect(hasUsableSize(-1, 300)).toBe(false);
  });
});
