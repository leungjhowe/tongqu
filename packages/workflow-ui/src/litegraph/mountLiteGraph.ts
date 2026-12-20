/**
 * litegraph 运行时挂载 —— 把 `LiteGraphSpec`（纯数据）真正画到一块 canvas 上。
 *
 * ## 为什么放在 workflow-ui 而不是页面里
 *
 * `@comfyorg/litegraph` 只装在 `packages/workflow-ui/node_modules`，
 * 从 `apps/desktop` 顶层 import 会解析不到。放在这里既能让 TS 正确解析，
 * 也保证 `@tongqu/workflow-ui` 这个包自己就是 litegraph 的唯一出处
 * （后续若要正式迁移，只需换掉这个文件）。
 *
 * ## 三个必须遵守的实现约束
 *
 * 1. **不在顶层 import litegraph**：动态 `import()` 让 600KB 只在进入原型页时加载，
 *    也不会让 vitest 的 happy-dom 环境去 import（那里没有 canvas）。
 *
 * 2. **不手动乘 devicePixelRatio**：litegraph 内部已经按 `window.devicePixelRatio`
 *    做 `ctx.setTransform(scale,0,0,scale,0,0)`，鼠标换算用 CSS 像素。
 *    若这里再把 `canvas.width` 乘 DPR，会导致画面放大 + 命中偏移的双重缩放。
 *
 * 3. **resize 只在 ResizeObserver 回调里做**：pan 期间容器尺寸不变，
 *    因此不会有每帧重设 canvas 尺寸的开销。
 */
import type { LiteGraphSpec, LiteNodeSpec } from './litegraphAdapter';
import {
  registerTpsNodeTypes,
  type LiteGraphLike,
  type LiteNodeBaseCtor,
  type LiteNodeLike,
} from './litegraphAdapter';

/** ComfyUI 深色地板色。 */
export const LITE_CANVAS_BG = '#17171b';
/** 点阵网格配色。 */
export const LITE_GRID_DOT = 'rgba(255,255,255,0.085)';
/** 网格间距（世界坐标）。 */
export const LITE_GRID_STEP = 24;

/** 挂载结果：调用方持有它以卸载。 */
export interface LiteGraphHandle {
  /** 手动重绘 */
  redraw(): void;
  /** 卸载：停渲染、断 ResizeObserver、清 graph */
  destroy(): void;
  /** 当前可见节点数（用于原型页信息条） */
  visibleNodeCount(): number;
}

/** litegraph 的 `LGraphCanvas` 里我们用到的成员（结构化类型，避免拉入 d.ts）。 */
interface LiteCanvasLike {
  resize(width?: number, height?: number): void;
  startRendering(): void;
  stopRendering(): void;
  setDirty(foreground?: boolean, background?: boolean): void;
  ds: { offset: number[]; scale: number };
  readonly canvas: HTMLCanvasElement;
  clear_background: boolean;
  clear_background_color: string;
  render_canvas_border: boolean;
  render_shadows: boolean;
  render_connections_shadows: boolean;
  render_connections_border: boolean;
  allow_searchbox: boolean;
  background_image: string;
  node_title_color: string;
  onDrawBackground?: (ctx: CanvasRenderingContext2D, area: number[]) => void;
}

/** litegraph 的 `LGraph` 里我们用到的成员。 */
interface LiteGraphInstance {
  add(node: LiteNodeLike): unknown;
  clear?(): void;
}

/**
 * 把绘制规格挂到 canvas 上。
 *
 * @param canvas 目标 canvas（由调用方负责 CSS 尺寸）
 * @param host   尺寸基准元素（ResizeObserver 观察它）
 * @param spec   `buildLiteGraphSpec()` 的产出
 * @param onFps  可选：每秒回调一次 rAF 帧数（原型页展示用）
 */
export async function mountLiteGraph(
  canvas: HTMLCanvasElement,
  host: HTMLElement,
  spec: LiteGraphSpec,
  onFps?: (fps: number) => void,
): Promise<LiteGraphHandle> {
  // litegraph 的 CSS 也要动态引入，否则节点圆角/光标样式不对
  await import('@comfyorg/litegraph/style.css');
  const { LiteGraph, LGraph, LGraphCanvas, LGraphNode } = await import('@comfyorg/litegraph');

  // ⚠️ 必须传真实的 LGraphNode 作为基类：LGraphCanvas 每帧都会调
  //    node.updateArea() 算包围盒，自造类没有这些方法会首帧抛错整页白屏。
  registerTpsNodeTypes(
    LiteGraph as unknown as LiteGraphLike,
    LGraphNode as unknown as LiteNodeBaseCtor,
  );

  const graph = new LGraph() as unknown as LiteGraphInstance;

  // 世界坐标 → 节点实例；同时记 id → 实例供连线使用
  const byId = new Map<string, LiteNodeLike>();
  for (const nodeSpec of spec.nodes) {
    const created = createNode(LiteGraph as unknown as LiteGraphLike, nodeSpec);
    if (!created) continue;
    graph.add(created);
    byId.set(nodeSpec.id, created);
  }

  // 连线：原型只看拓扑，统一走 slot 0
  for (const linkSpec of spec.links) {
    const from = byId.get(linkSpec.from);
    const to = byId.get(linkSpec.to);
    if (!from || !to) continue;
    const connectable = from as unknown as {
      connect(slot: number, target: LiteNodeLike, targetSlot: number): unknown;
    };
    connectable.connect(0, to, 0);
  }

  // LGraphCanvas 的 d.ts 要求真实 LGraph 类型；这里用结构化构造签名，
  // 避免把整个 litegraph 的 d.ts 拖进本包的类型图（本文件只依赖结构化接口）。
  const CanvasCtor = LGraphCanvas as unknown as new (
    canvas: HTMLCanvasElement,
    graph: unknown,
    options?: Record<string, unknown>,
  ) => LiteCanvasLike;
  const canvasInstance = new CanvasCtor(canvas, graph);

  // 主题：深色 + 关边框/阴影，贴近 ComfyUI
  canvasInstance.clear_background = true;
  canvasInstance.clear_background_color = LITE_CANVAS_BG;
  canvasInstance.render_canvas_border = false;
  canvasInstance.render_shadows = false;
  canvasInstance.render_connections_shadows = false;
  canvasInstance.render_connections_border = false;
  canvasInstance.allow_searchbox = false;
  canvasInstance.background_image = ''; // 用自绘网格替代内置背景图
  canvasInstance.node_title_color = '#e8e8ea';

  // 自绘点阵网格 —— 必须在 toCanvasContext 之后调用（已是世界坐标），
  // 否则 pan 时网格不会跟着动。
  //
  // ⚠️ 性能关键：litegraph 在**每一帧**都会重绘背景层（拖动画布时
  // `dirty_bgcanvas` 会随 pan 一起置脏），所以这里绝不能用 `arc()` 逐个画点
  // ——1440×830 下每帧上万次 `beginPath/arc/fill` 直接把中位帧拉到 27ms。
  // 改为：只在「缩放档位」变化时生成一次离屏点阵图案，之后每帧一次 fillRect。
  let gridPattern: CanvasPattern | null = null;
  let gridPatternTile = 0;
  const buildGridPattern = (tilePx: number): CanvasPattern | null => {
    const tile = document.createElement('canvas');
    tile.width = tilePx;
    tile.height = tilePx;
    const g = tile.getContext('2d');
    if (!g) return null;
    g.fillStyle = LITE_GRID_DOT;
    g.beginPath();
    g.arc(0.5, 0.5, 1, 0, Math.PI * 2);
    g.fill();
    return canvasInstance.canvas.getContext('2d')?.createPattern(tile, 'repeat') ?? null;
  };

  canvasInstance.onDrawBackground = (ctx, area) => {
    const [x0, y0, w, h] = area;
    if (!w || !h) return;

    // 世界坐标下的最小网格间距（缩放极小时稀释）
    const scale = canvasInstance.ds.scale;
    const stepWorld = scale < 0.6 ? LITE_GRID_STEP * 4 : scale < 1.2 ? LITE_GRID_STEP * 2 : LITE_GRID_STEP;
    const tileWorld = stepWorld * scale; // 图案在屏幕上的边长（px）

    // 图案必须是整数像素且 > 0，否则 createPattern 会反复重建
    const tilePx = Math.max(2, Math.round(tileWorld));
    if (!gridPattern || gridPatternTile !== tilePx) {
      gridPattern = buildGridPattern(tilePx);
      gridPatternTile = tilePx;
    }
    if (!gridPattern) return;

    // 图案原点对齐到世界坐标的整数格 —— 否则 pan 时点阵会漂移/抖动
    const originX = Math.floor(x0 / stepWorld) * stepWorld;
    const originY = Math.floor(y0 / stepWorld) * stepWorld;
    ctx.save();
    ctx.fillStyle = gridPattern;
    // 用当前变换下的 translate 把图案原点钉在格点上
    ctx.translate(originX, originY);
    ctx.fillRect(0, 0, w + stepWorld, h + stepWorld);
    ctx.restore();
  };

  // 尺寸：只在 ResizeObserver 回调里设
  const applySize = () => {
    const rect = host.getBoundingClientRect();
    canvasInstance.resize(Math.max(1, Math.floor(rect.width)), Math.max(1, Math.floor(rect.height)));
  };
  applySize();

  // 视口对焦到节点包围盒的左上角
  if (spec.nodes.length > 0) {
    const minX = Math.min(...spec.nodes.map((n) => n.pos[0]));
    const minY = Math.min(...spec.nodes.map((n) => n.pos[1]));
    canvasInstance.ds.offset[0] = -minX + 80;
    canvasInstance.ds.offset[1] = -minY + 60;
    canvasInstance.ds.scale = 1;
  }
  canvasInstance.setDirty(true, true);

  const observer = new ResizeObserver(() => {
    applySize();
    canvasInstance.setDirty(true, true);
  });
  observer.observe(host);

  canvasInstance.startRendering();

  // FPS 读数：独立 rAF 计数，与 litegraph 内部渲染解耦
  let rafId = 0;
  let disposed = false;
  if (onFps) {
    let frames = 0;
    let last = performance.now();
    const tick = (now: number) => {
      if (disposed) return;
      frames += 1;
      if (now - last >= 1000) {
        onFps(Math.round((frames * 1000) / (now - last)));
        frames = 0;
        last = now;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  return {
    redraw: () => canvasInstance.setDirty(true, true),
    visibleNodeCount: () => spec.nodes.length,
    destroy: () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      observer.disconnect();
      canvasInstance.stopRendering();
      graph.clear?.();
      byId.clear();
    },
  };
}

/**
 * 按规格创建一个节点实例，写回位置/标题/摘要，并按主题添加端口。
 *
 * 抽成独立函数便于单测只验证「端口数量 / 尺寸 / 字段写入」这套映射，
 * 不必真的构造 LGraphCanvas。
 */
export function createNode(
  LiteGraph: LiteGraphLike,
  nodeSpec: LiteNodeSpec,
): LiteNodeLike | null {
  const node = LiteGraph.createNode(nodeSpec.type);
  if (!node) return null;

  node.title = nodeSpec.title;
  node.pos = [nodeSpec.pos[0], nodeSpec.pos[1]];

  // 构造器里赋值不会走 litegraph 内部重算，这里显式 setSize 一次
  const sized = node as unknown as { size: number[]; setSize?(s: [number, number]): void };
  const target: [number, number] = [nodeSpec.theme.size[0], nodeSpec.theme.size[1]];
  if (typeof sized.setSize === 'function') sized.setSize(target);
  else sized.size = target;

  // 摘要/次级说明写进实例自有字段，供 onDrawForeground 读取
  const annotated = node as unknown as { __summary?: string; __detail?: string };
  annotated.__summary = nodeSpec.summary;
  annotated.__detail = nodeSpec.detail;

  const ports = node as unknown as {
    addInput(name: string, type: string): unknown;
    addOutput(name: string, type: string): unknown;
  };
  for (let i = 0; i < nodeSpec.theme.slots.in; i += 1) {
    ports.addInput(nodeSpec.theme.slots.in > 1 ? `输入${i + 1}` : '输入', 'any');
  }
  for (let i = 0; i < nodeSpec.theme.slots.out; i += 1) {
    ports.addOutput('输出', 'any');
  }

  return node;
}
