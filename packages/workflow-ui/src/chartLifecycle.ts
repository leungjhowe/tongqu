/**
 * ChartNode 的 ECharts 实例生命周期决策（纯函数，无 React / ECharts 依赖）。
 *
 * 抽成独立模块以便脱离 ECharts / canvas 直接单测（happy-dom 没有 canvas 布局）。
 *
 * ## 背景：必现 bug「容器尺寸 0 时图表永久空白」
 *
 * 旧实现有两处缺陷叠加：
 *
 * 1. 挂载 effect 里 `if (containerRef.current.clientWidth === 0) return;`
 *    —— 尺寸 0 时**放弃 init**；
 * 2. ResizeObserver 回调只做 `chartRef.current?.resize()`
 *    —— 对**不存在的实例** `resize()` 是 no-op。
 *
 * 于是 `chartRef.current` 永远是 null，容器从 0 变成有尺寸后 ResizeObserver
 * 调 `resize()` 什么都不做 → **图表永久空白，且不会报任何错**。
 *
 * ## 修法
 *
 * ECharts 支持 0×0 初始化，之后 `resize()` 能正确恢复到真实尺寸。
 * 因此决策规则只有一条：**只要可渲染且有容器，实例缺失就必须 init，
 * 不看当前尺寸**。
 */

/** 生命周期动作 */
export type ChartLifecycleAction =
  /** 什么都不做（空态 / 容器未挂载） */
  | 'none'
  /** 创建实例并套用 option */
  | 'init'
  /** 实例已存在，只需按新尺寸重绘 */
  | 'resize';

/** 决策输入 */
export interface ChartLifecycleInput {
  /** 节点当前是否有可渲染数据（空态不需要图表） */
  canRender: boolean;
  /** ECharts 实例是否已创建 */
  hasInstance: boolean;
  /** 容器是否已挂载到 DOM */
  hasContainer: boolean;
  /**
   * 容器当前宽度（px）。
   *
   * **不参与决策**，仅用于诊断与回归测试断言：
   * 尺寸 0 时也必须返回 'init'，这正是旧 bug 的回归点。
   */
  width: number;
  /** 容器当前高度（px）。同 {@link width}，不参与决策。 */
  height: number;
}

/**
 * 决策下一步该做什么。
 *
 * - `canRender === false` → 'none'：不创建 canvas，由空态文字层覆盖
 * - 容器未挂载 → 'none'
 * - 实例已存在 → 'resize'：尺寸变化时重绘
 * - 实例缺失 → 'init'：**无论 width/height 是否为 0**
 *
 * 最后一条是关键。旧实现在尺寸 0 时跳过 init，导致实例永远为 null，
 * 而 `resize()` 对 null 实例是 no-op —— 容器由 0 变为有尺寸后图表永久空白。
 * 在 0×0 上先 init、再由 ResizeObserver 调 `resize()`，即可正确恢复出图。
 */
export function resolveLifecycleAction(
  input: ChartLifecycleInput,
): ChartLifecycleAction {
  const { canRender, hasInstance, hasContainer } = input;

  if (!canRender) return 'none';
  if (!hasContainer) return 'none';

  // 注意：此处刻意**不**检查 width / height。
  return hasInstance ? 'resize' : 'init';
}

/**
 * 容器是否已有可用尺寸。
 *
 * 仅用于诊断与测试断言，**不参与 init 决策** —— 决策见
 * {@link resolveLifecycleAction}。
 */
export function hasUsableSize(width: number, height: number): boolean {
  return width > 0 && height > 0;
}
