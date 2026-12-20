/**
 * 常驻 pan 性能记录器 —— 只在 **Tauri 运行时 + dev 构建** 里安装。
 *
 * ## 为什么需要它
 *
 * 桌面端是 WKWebView，用户反馈「拖动画布拖着拖着就卡」。已有的 headless 排查
 * （Playwright WebKit + 脚本化匀速 pan）抓不到这个现象：headless WebKit 没有
 * 真实 GPU 合成、鼠标事件是离散的，而用户的卡顿是**偶发 + 累积型**的。
 *
 * 所以换一种取证方式：让记录器常驻在真实 WKWebView 里，用户正常用应用，
 * 记录器自己在后台把 pan 相关指标落盘。出问题后直接读 jsonl 复盘。
 *
 * ## 硬性性能约束（记录器自己不能造成卡顿）
 *
 * 1. 帧间隔 / 每帧 mutation 数 / 每帧 getBoundingClientRect 数全部写进
 *    **预分配环形缓冲区**（`Float32Array(600)` / `Uint32Array(600)`），
 *    rAF 循环里**不分配任何对象**。
 * 2. 昂贵的探测（DOM 节点计数、堆信息、`.rf-panning` 查询）**只在检测到长帧
 *    （>33ms）时才执行**，正常帧一次都不做。
 * 3. 落盘走 2 秒定时批量 flush，**不每帧写**；`visibilitychange` / `pagehide`
 *    时强制 flush 一次。
 * 4. 记录器只用**一个** `requestAnimationFrame` 循环。
 *
 * ## 落盘
 *
 * JSON Lines，一行一个事件，默认写到 `~/Documents/pan-metrics.jsonl`。
 * 需要 `capabilities/default.json` 里给 `fs:allow-write-text-file` 补 scope，
 * 否则 Tauri 2 的 fs 插件会拒绝 Documents 目录（详见 README 注释）。
 *
 * ## 干净卸载
 *
 * `stop()` 会还原所有 `addEventListener` / `MutationObserver` / 被包装的
 * `Element.prototype.getBoundingClientRect`，并清掉 window 上的钩子，
 * 开发时 HMR 重复安装不会叠层。
 */

/** 环形缓冲区容量 —— 600 帧 ≈ 60fps 下 10 秒历史。 */
const RING_CAPACITY = 600;

/** 长帧阈值（ms）。超过 33ms（即低于 30fps）就认为掉帧。 */
const DEFAULT_LONG_FRAME_MS = 33;

/**
 * 判定「主线程空闲但 rAF 停摆」所需的最小帧间隔（ms）。
 *
 * 只有 dt 明显超过 100ms、且该帧窗口内**一个 longtask 都没有**时，
 * 才有把握说「主线程没在跑我们的代码」。33-100ms 的抖动可能是 GC / 定时器，
 * 不足以下这个结论。
 */
const IDLE_EVIDENCE_MS = 100;

/**
 * longtask 条目环形缓冲区容量。
 *
 * 只保留最近 64 条 —— 一次冻结窗口内不可能产生这么多长任务，
 * 而容量小意味着回调里永远写同一个预分配数组、不会溢出。
 */
const LONGTASK_CAP = 64;

/**
 * 事件循环心跳间隔（ms）。
 *
 * `longtask` 在 Safari / WKWebView 里**不支持**（caniuse：Safari 3.1–27.3 全部
 * "Not supported"），所以光靠 longtask 观察器在真实桌面端会全盲 —— 必须有一个
 * 不依赖 Long Tasks API 的兜底二分手段。
 *
 * 心跳就是一个 50ms 一次的 `setTimeout` 链，每跳只做「读一次 performance.now() +
 * 算一个差值 + 更新最大值」，**零对象分配**，每秒 20 次、CPU 占用可忽略，
 * 不会去抢合成器 / GPU 的资源（这点很重要：探针不能干扰它要测的东西）。
 *
 * 判定原理：冻结窗口内如果心跳最大间隔 ≈ dt，说明主线程被卡住了（业务代码或
 * 浏览器内部长任务）；如果心跳间隔始终稳定在 ~50ms 而 rAF 却停了 dt，
 * 说明**主线程一直在转、只是没人给它派 rAF** —— 阻塞在合成器 / GPU / 进程外。
 */
const HEARTBEAT_INTERVAL_MS = 50;

/** 长帧事件里回看多少帧历史。 */
const HISTORY_FRAMES = 20;

/** 批量落盘间隔（ms）。 */
const FLUSH_INTERVAL_MS = 2000;

/** MutationObserver 重新挂载的探测间隔（ms）。 */
const ATTACH_INTERVAL_MS = 1000;

/** 待落盘队列上限 —— 写不进去时丢弃最旧的，避免无限增长。 */
const MAX_PENDING_LINES = 4000;

/** 内存里保留的事件镜像上限（供 `dump()` 读取）。 */
const MAX_MIRROR_LINES = 2000;

/** 单次拖动内记录长帧位置的容量上限。 */
const DRAG_LONG_FRAME_CAP = 128;

/** 单次拖动内记录 onMoveStart / onMoveEnd 时间戳的容量上限。 */
const MOVE_TS_CAP = 64;

/** 连续落盘失败多少次后彻底放弃（避免每 2 秒重试刷屏）。 */
const MAX_FLUSH_FAILURES = 3;

/** 落盘文件名。 */
const METRIC_FILE_NAME = 'pan-metrics.jsonl';

/** 路径解析失败时的兜底绝对路径（与 `$DOCUMENT/pan-metrics.jsonl` 等价）。 */
const FALLBACK_ABSOLUTE_PATH = '/Users/jhowe/Documents/pan-metrics.jsonl';

/** 拖动收尾延迟（ms）—— 等 React Flow 的 onMoveEnd 回调落地后再统计。 */
const FINALIZE_DELAY_MS = 60;

/** React Flow `onMoveStart` / `onMoveEnd` 的打点种类。 */
export type MoveHookKind = 'moveStart' | 'moveEnd';

/** 落盘后自检（读回文件）的结果。 */
export interface PanSinkVerifyResult {
  /** 实际写入的路径 */
  path: string;
  /** 读回的字节数 */
  bytes: number;
  /** 读回的行数 */
  lines: number;
}

/** 落盘后端 —— 默认走 `@tauri-apps/plugin-fs`，测试可注入内存实现。 */
export interface PanSink {
  /**
   * 写入一段文本（调用方保证已带换行）。
   *
   * @param text 要写的内容
   * @param options `truncate` 为 true 时先清空文件（记录器只在首次落盘时用，
   *                保证 jsonl 每次会话从干净状态开始）
   */
  write(text: string, options?: { truncate?: boolean }): Promise<void>;
  /** 当前实际使用的路径描述（用于事件里记录）。 */
  describe(): string;
  /** 可选：读回文件做一次自检。 */
  verify?(): Promise<PanSinkVerifyResult>;
}

/** 调度器 —— 默认走 window 的 rAF / setTimeout，测试注入手动实现。 */
export interface PanScheduler {
  requestFrame(cb: (ts: number) => void): number;
  cancelFrame(id: number): void;
  setTimer(cb: () => void, ms: number): number;
  clearTimer(id: number): void;
}

/**
 * 模块级输入事件计数器 —— **rAF 循环外**累加，避免每帧多写一次类型化数组。
 *
 * 为什么放模块级而不是实例级：
 * - 现有 per-frame 路径是「算 dt → 3 次类型化数组写入 → 2 个计数器归零」，
 *   加事件计数**不应该**让每帧多归零 4 个计数器。
 * - 这些计数器只在 `handleLongFrame()`（长帧路径）被读取并归零，
 *   正常帧一个字节都不碰。
 * - 监听器本身就是 recorder 装的，模块级 + recorder 自己的 listener
 *   不会重复计数（每种事件只挂一个 listener）。
 *
 * 只做 `++`，零对象分配。
 */
let evPointerMove = 0;
let evPointerDown = 0;
let evPointerUp = 0;
let evWheel = 0;

/** 把模块级输入事件计数器清零（安装 / 卸载时调用，避免跨实例残留）。 */
function resetEventCounters(): void {
  evPointerMove = 0;
  evPointerDown = 0;
  evPointerUp = 0;
  evWheel = 0;
}

/** 记录器实例。 */
export interface PanRecorder {  /** React Flow `onMoveStart` / `onMoveEnd` 打点入口。 */
  hook(kind: MoveHookKind): void;
  /** 手动取当前内存里的全部数据（调试用）。 */
  dump(): string;
  /** 干净卸载。 */
  stop(): void;
}

/** `createPanRecorder` 的可注入选项（主要是给测试用）。 */
export interface PanRecorderOptions {
  /** 落盘后端，默认 Tauri fs。 */
  sink?: PanSink;
  /** 调度器，默认 window rAF / setTimeout。 */
  scheduler?: PanScheduler;
  /** 长帧阈值，默认 33ms。 */
  longFrameMs?: number;
}

/** 长帧形态分类。 */
export type LongFrameShape =
  /** 样本不足（刚启动 / 刚切页面），无法判断 */
  | 'first'
  /** 之前 20 帧已经在逐帧变慢 —— 累积型恶化 */
  | 'gradual'
  /** 之前 20 帧正常，这一帧突然掉 —— 突发型 */
  | 'sudden'
  /** 之前 20 帧正常且这一帧也不算离群 */
  | 'steady';

/* ------------------------------------------------------------------ */
/*  全局类型声明 —— 让 WorkspaceProject 里的 hook 调用有类型、不用 any  */
/* ------------------------------------------------------------------ */

declare global {
  interface Window {
    /**
     * pan 记录器的打点钩子。
     *
     * 由 `WorkspaceProject` 的 `handlePanStart` / `handlePanEnd` 调用，
     * 用来精确统计 React Flow `onMoveStart` / `onMoveEnd` 的触发次数。
     * **记录器没装时为 undefined** —— 调用方必须用 `?.()` 可选调用。
     */
    __panRecorderHook?: (kind: MoveHookKind) => void;
    /** 调试入口：手动取数据 / 手动卸载。 */
    __panRecorder?: { dump(): string; stop(): void };
  }
}

/* ------------------------------------------------------------------ */
/*  小工具                                                             */
/* ------------------------------------------------------------------ */

/** 保留 2 位小数，避免 jsonl 里一堆浮点尾数。 */
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** 把 unknown 错误转成可读字符串。 */
function describeError(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

/** `performance.memory` 的最小结构 —— WebKit 可能没有这个属性。 */
interface PerformanceMemoryLike {
  usedJSHeapSize?: number;
}

/**
 * 读 JS 堆占用。
 *
 * WebKit（WKHTTPCookieStore 时代的 Safari / WKWebView）**不提供**
 * `performance.memory`，此时返回 null —— 不能报错。
 */
function readHeapUsed(): number | null {
  try {
    const perf = performance as Performance & { memory?: PerformanceMemoryLike };
    const used = perf.memory?.usedJSHeapSize;
    return typeof used === 'number' && Number.isFinite(used) ? used : null;
  } catch {
    return null;
  }
}

/** 当前 DOM 节点总数（只在长帧时调用）。 */
function countDomNodes(): number {
  try {
    return document.getElementsByTagName('*').length;
  } catch {
    return -1;
  }
}

/** `<main>` 上当前是否挂着 `.rf-panning`（只在长帧时调用）。 */
function hasRfPanning(): boolean {
  try {
    const main = document.querySelector('main');
    return !!main && main.classList.contains('rf-panning');
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/*  longtask 探针 —— 二分「主线程忙」vs「主线程空闲但 rAF 停了」        */
/* ------------------------------------------------------------------ */

/** `PerformanceLongTaskTiming` 的最小结构 —— Safari 的实现可能缺 blockingDuration。 */
interface LongTaskEntryLike {
  /** 任务开始时间（相对 timeOrigin，ms） */
  startTime: number;
  /** 任务耗时（ms） */
  duration: number;
  /** 阻塞时长（ms）。Safari / WKWebView 可能不提供 → undefined */
  blockingDuration?: number;
}

/** `PerformanceObserver` 的最小结构 —— 避免依赖 lib.dom 里的完整声明。 */
interface PerformanceObserverLike {
  observe(options: { type?: string; entryTypes?: string[]; buffered?: boolean }): void;
  disconnect(): void;
}

/** 一个 longtask 条目落在冻结窗口内的聚合结果。 */
interface LongTaskSummary {
  /** 落在该帧窗口内的 longtask 条目数 */
  longtaskCount: number;
  /** 最大 duration（ms） */
  longtaskMax: number;
  /** duration 之和（ms） */
  longtaskTotal: number;
  /** blockingDuration 之和（ms）；浏览器不提供该字段时为 null */
  longtaskBlock: number | null;
}

/** 冻结窗口内事件循环心跳的统计结果。 */
interface HeartbeatSummary {
  /** 窗口内心跳实际跳了几次 */
  beats: number;
  /** 相邻两跳之间的最大间隔（ms） */
  maxGap: number;
}

/**
 * 探测当前环境是否支持 `longtask` 条目。
 *
 * **不要假设 WKWebView / Safari 支持** —— 必须用 `PerformanceObserver.supportedEntryTypes`
 * 做能力检测。不支持时 longFrame 事件里的 longtask* 字段全部写 null，
 * 并在 session 事件里记 `longtaskSupported: false`。
 *
 * @returns 支持返回 true，否则 false
 */
function isLongTaskSupported(): boolean {
  try {
    const g = globalThis as typeof globalThis & {
      PerformanceObserver?: { supportedEntryTypes?: readonly string[] };
    };
    const ctor = g.PerformanceObserver;
    if (typeof ctor !== 'function') return false;
    const types = ctor.supportedEntryTypes;
    return Array.isArray(types) && types.indexOf('longtask') >= 0;
  } catch {
    return false;
  }
}

/**
 * 在 [fromTs, toTs] 窗口内聚合环形缓冲区里的 longtask 条目。
 *
 * 只在长帧路径调用（不是每帧）。`fromTs` 用 rAF 时间戳算出的窗口起点，
 * 窗口右端留 1ms 容差，避免边界条目因为浮点误差漏掉。
 *
 * @param ring 预分配的 longtask 环形缓冲区
 * @param head 下一个写入位置
 * @param filled 已填充条数（<= LONGTASK_CAP）
 * @param fromTs 窗口起点（ms）
 * @param toTs 窗口终点（ms）
 * @returns 聚合结果
 */
function summarizeLongTasks(
  ring: Float64Array,
  head: number,
  filled: number,
  fromTs: number,
  toTs: number,
): LongTaskSummary {
  let count = 0;
  let max = 0;
  let total = 0;
  let block = 0;
  // blockingDuration 缺失时整体写 null，而不是把「没采到」和「真的是 0」混为一谈
  let blockSeen = false;
  for (let i = 0; i < filled; i++) {
    const idx = (head - 1 - i + LONGTASK_CAP * 2) % LONGTASK_CAP;
    // 每个条目占 3 个 float：start / duration / blockingDuration（缺失时为 -1）
    const base = idx * 3;
    const start = ring[base];
    const dur = ring[base + 1];
    const blockDur = ring[base + 2];
    const end = start + dur;
    // 与窗口有交集就算 —— longtask 的 startTime 是任务开始，冻结窗口按帧边界算
    if (end < fromTs || start > toTs + 1) continue;
    count++;
    total += dur;
    if (dur > max) max = dur;
    if (blockDur >= 0) {
      block += blockDur;
      blockSeen = true;
    }
  }
  return {
    longtaskCount: count,
    longtaskMax: round2(max),
    longtaskTotal: round2(total),
    longtaskBlock: blockSeen ? round2(block) : null,
  };
}

/** 事件监听选项 —— 复用同一份对象，避免每次 add/remove 分配。 */
const CAPTURE: AddEventListenerOptions = { capture: true };
const CAPTURE_PASSIVE: AddEventListenerOptions = { capture: true, passive: true };

/** MutationObserver 选项 —— 只关心 pan 相关的属性。 */
const MUTATION_OPTIONS: MutationObserverInit = {
  attributes: true,
  childList: true,
  subtree: true,
  attributeFilter: ['style', 'transform', 'd', 'class'],
};

/** 默认调度器。 */
const DEFAULT_SCHEDULER: PanScheduler = {
  requestFrame: (cb) => window.requestAnimationFrame(cb),
  cancelFrame: (id) => window.cancelAnimationFrame(id),
  setTimer: (cb, ms) => window.setTimeout(cb, ms),
  clearTimer: (id) => window.clearTimeout(id),
};

/* ------------------------------------------------------------------ */
/*  Tauri 落盘后端                                                     */
/* ------------------------------------------------------------------ */

/**
 * 默认落盘后端：`@tauri-apps/plugin-fs` 的 `writeTextFile`（append 模式）。
 *
 * 候选路径按顺序尝试：
 * 1. `documentDir()/pan-metrics.jsonl` —— 即 `~/Documents/pan-metrics.jsonl`
 * 2. `appDataDir()/pan-metrics.jsonl` —— 兜底（macOS TCC 可能拦 Documents）
 *
 * 某个候选失败后会被记进 `failed`，后续 flush 不再重试它，避免刷屏。
 */
function createTauriSink(): PanSink {
  let candidates: string[] | null = null;
  let resolving: Promise<string[]> | null = null;
  let active: string | null = null;
  const failed = new Set<string>();

  async function resolveCandidates(): Promise<string[]> {
    if (candidates) return candidates;
    if (!resolving) {
      resolving = (async () => {
        const list: string[] = [];
        try {
          const pathMod = await import('@tauri-apps/api/path');
          const docDir = await pathMod.documentDir();
          list.push(await pathMod.join(docDir, METRIC_FILE_NAME));
          const dataDir = await pathMod.appDataDir();
          list.push(await pathMod.join(dataDir, METRIC_FILE_NAME));
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn('[panRecorder] 路径解析失败，退回硬编码路径:', err);
        }
        if (list.length === 0) list.push(FALLBACK_ABSOLUTE_PATH);
        candidates = list;
        return list;
      })();
    }
    return resolving;
  }

  return {
    describe(): string {
      return active ?? candidates?.[0] ?? FALLBACK_ABSOLUTE_PATH;
    },

    async write(text: string, options?: { truncate?: boolean }): Promise<void> {
      const list = await resolveCandidates();
      const fs = await import('@tauri-apps/plugin-fs');
      // 首次落盘先清空，保证 jsonl 从干净状态开始；之后一律 append
      const writeOptions = { append: !options?.truncate };
      let lastErr: unknown = null;
      for (const path of list) {
        if (failed.has(path)) continue;
        try {
          await fs.writeTextFile(path, text, writeOptions);
          active = path;
          return;
        } catch (err) {
          lastErr = err;
          failed.add(path);
          // eslint-disable-next-line no-console
          console.warn(`[panRecorder] 写入 ${path} 失败，改用下一个候选路径:`, err);
        }
      }
      throw lastErr ?? new Error('没有可用的落盘路径');
    },

    async verify(): Promise<PanSinkVerifyResult> {
      const path = active ?? FALLBACK_ABSOLUTE_PATH;
      const fs = await import('@tauri-apps/plugin-fs');
      const content = await fs.readTextFile(path);
      let lines = 0;
      for (let i = 0; i < content.length; i++) {
        if (content.charCodeAt(i) === 10) lines++;
      }
      return { path, bytes: content.length, lines };
    },
  };
}

/* ------------------------------------------------------------------ */
/*  记录器主体                                                         */
/* ------------------------------------------------------------------ */

/**
 * 创建一个记录器实例（不碰 window 全局，测试可直接用）。
 *
 * @param options 可注入的落盘后端 / 调度器 / 长帧阈值
 * @returns 记录器实例
 */
export function createPanRecorder(options: PanRecorderOptions = {}): PanRecorder {
  const sink = options.sink ?? createTauriSink();
  const sched = options.scheduler ?? DEFAULT_SCHEDULER;
  const longFrameMs = options.longFrameMs ?? DEFAULT_LONG_FRAME_MS;

  /* ---- 预分配环形缓冲区：rAF 循环里只写这三个数组，不分配对象 ---- */
  const frameDt = new Float32Array(RING_CAPACITY);
  const frameMut = new Uint32Array(RING_CAPACITY);
  const frameGbc = new Uint32Array(RING_CAPACITY);
  /** 下一个写入位置 */
  let head = 0;
  /** 已填充的帧数（<= RING_CAPACITY） */
  let filled = 0;
  /** rAF 帧序号 —— 用于 pointermove 按帧合并 */
  let frameSeq = 0;

  /* ---- 按帧汇总的计数器（rAF 里归零） ---- */
  let pendingMut = 0;
  let pendingGbc = 0;

  /* ---- longtask 观察器（探针 1：二分主线程忙 / 主线程空闲但 rAF 停了） ---- */

  /** 当前环境是否支持 `longtask` 条目 —— 不支持时所有 longtask* 字段写 null。 */
  const longtaskSupported = isLongTaskSupported();
  /**
   * longtask 环形缓冲区，每条 3 个 float：start / duration / blockingDuration。
   *
   * `blockingDuration` 缺失时写 -1（聚合时据此判断要不要输出 null）。
   * **回调里只写这个预分配数组，不分配对象。**
   */
  const longtaskRing = new Float64Array(LONGTASK_CAP * 3);
  /** 下一个写入位置（按条目计，不是按 float） */
  let longtaskHead = 0;
  /** 已填充条数（<= LONGTASK_CAP） */
  let longtaskFilled = 0;
  let longTaskObserver: PerformanceObserverLike | null = null;

  /**
   * PerformanceObserver 回调 —— 把每条 longtask 写进预分配环形缓冲区。
   *
   * 只做 3 次类型化数组写入 + 2 次数值更新，零对象分配。
   */
  function onLongTasks(list: { getEntries(): LongTaskEntryLike[] }): void {
    const entries = list.getEntries();
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const base = longtaskHead * 3;
      longtaskRing[base] = e.startTime;
      longtaskRing[base + 1] = e.duration;
      // Safari 可能不提供 blockingDuration —— 用 -1 标记「缺失」，不要抛错
      const block = e.blockingDuration;
      longtaskRing[base + 2] = typeof block === 'number' && Number.isFinite(block) ? block : -1;
      longtaskHead = (longtaskHead + 1) % LONGTASK_CAP;
      if (longtaskFilled < LONGTASK_CAP) longtaskFilled++;
    }
  }

  /**
   * 启动 longtask 观察器（不支持时静默跳过）。
   *
   * 用 `entryTypes: ['longtask']` 订阅；`buffered` 不开，避免把安装之前的历史
   * 长任务也算进当前帧窗口（它们不属于本次冻结）。
   */
  function startLongTaskObserver(): void {
    if (!longtaskSupported) return;
    try {
      const g = globalThis as typeof globalThis & {
        PerformanceObserver?: new (cb: (list: { getEntries(): LongTaskEntryLike[] }) => void) => PerformanceObserverLike;
      };
      const ctor = g.PerformanceObserver;
      if (typeof ctor !== 'function') return;
      longTaskObserver = new ctor(onLongTasks);
      longTaskObserver.observe({ entryTypes: ['longtask'] });
    } catch (err) {
      longTaskObserver = null;
      warnOnce('longtask-observe', `longtask 观察器启动失败，本次会话不采集 longtask: ${describeError(err)}`);
    }
  }

  /* ---- 样式/图层变更量（探针 4）—— 只在长帧路径执行 ---- */
  /**
   * 上一次长帧时的 `document.styleSheets.length`。
   *
   * 两次长帧之间样式表数量变化 → 说明冻结期间发生过样式重新加载 /
   * `<style>` 节点增删（典型触发源：UnoCSS / CSS 变量注入）。
   * 用 -1 表示「还没采过」。
   */
  let lastStyleSheets = -1;

  /* ---- 事件循环心跳（探针 1 兜底）—— WKWebView 没有 longtask 也能二分 ---- */

  /** 心跳定时器 id */
  let heartbeatTimer = 0;
  /** 上一次心跳的时刻（performance.now()） */
  let lastBeatTs = 0;
  /** 本帧窗口内心跳最大间隔（ms）。只在心跳回调里更新，rAF 里不碰。 */
  let beatMaxGap = 0;
  /** 本帧窗口内心跳次数。只在心跳回调里 ++，rAF 里不碰。 */
  let beatCount = 0;
  /** 上一次长帧时的心跳时刻 —— 长帧路径据此算窗口内真实覆盖范围。 */
  let lastBeatAtLongFrame = -1;

  /**
   * 心跳回调 —— **零对象分配**：读一次时钟、算差值、更新两个数值。
   *
   * 不写日志、不建数组、不碰 DOM。
   */
  function onHeartbeat(): void {
    if (stopped) return;
    heartbeatTimer = sched.setTimer(onHeartbeat, HEARTBEAT_INTERVAL_MS);
    const now = performance.now();
    const gap = now - lastBeatTs;
    lastBeatTs = now;
    if (gap > beatMaxGap) beatMaxGap = gap;
    beatCount++;
  }

  /** 启动心跳（自带续期）。 */
  function startHeartbeat(): void {
    lastBeatTs = performance.now();
    beatMaxGap = 0;
    beatCount = 0;
    heartbeatTimer = sched.setTimer(onHeartbeat, HEARTBEAT_INTERVAL_MS);
  }

  /* ---- 拖动状态 ---- */
  let pointerDown = false;
  let dragId = 0;
  let dragStartTs = 0;
  let dragStartWall = 0;
  let dragOnPane = false;
  let lastMoveTs = 0;
  let moveCount = 0;
  /** 已经在这个帧序号里计过一次 move —— 同帧后续 move 只更新时间戳 */
  let moveSeenFrame = -1;
  let dragLongFrames = 0;
  /** 单次拖动内各长帧距离拖动开始的毫秒数（预分配） */
  const dragLongFrameAt = new Float32Array(DRAG_LONG_FRAME_CAP);
  let dragLongFrameCount = 0;
  let dragMoveStartCount = 0;
  let dragMoveEndCount = 0;
  const dragMoveStartTs = new Float64Array(MOVE_TS_CAP);
  const dragMoveEndTs = new Float64Array(MOVE_TS_CAP);
  /** 收尾中 —— pointerup 之后、drag 事件落盘之前 */
  let finalizePending = false;
  let finalizeTimer = 0;

  /* ---- React Flow move 回调累计 ---- */
  let totalMoveStart = 0;
  let totalMoveEnd = 0;

  /* ---- 落盘队列 ---- */
  let pendingLines: string[] = [];
  const mirror: string[] = [];
  let flushTimer = 0;
  let attachTimer = 0;
  let flushInFlight = false;
  let flushFailures = 0;
  let sinkDisabled = false;
  let flushedLines = 0;
  /** 还没成功写过任何一次 —— 下一次写入要 truncate 文件 */
  let firstWrite = true;
  /** 首次落盘成功后的读回自检是否还没做（后端不支持自检就直接放弃） */
  let verifyPending = sink.verify !== undefined;
  /** 自检是否已经成功过 */
  let verified = false;
  const warned = new Set<string>();

  /* ---- 其它 ---- */
  let rafId = 0;
  let lastTs = -1;
  let stopped = false;
  let mo: MutationObserver | null = null;
  let observed: Element | null = null;

  /** 包装前的原生 getBoundingClientRect 引用（卸载时原样还原）。 */
  const nativeGbc = Element.prototype.getBoundingClientRect;

  /** 计数用的包装函数。 */
  const wrappedGbc = function getBoundingClientRect(this: Element): DOMRect {
    pendingGbc++;
    return nativeGbc.call(this);
  };

  /** 只 warn 一次的辅助 —— 同一个 key 不会刷屏。 */
  function warnOnce(key: string, message: string, extra?: unknown): void {
    if (warned.has(key)) return;
    warned.add(key);
    if (extra === undefined) {
      // eslint-disable-next-line no-console
      console.warn(`[panRecorder] ${message}`);
    } else {
      // eslint-disable-next-line no-console
      console.warn(`[panRecorder] ${message}`, extra);
    }
  }

  /** 把一个事件对象序列化成一行并入队。 */
  function emit(event: Record<string, unknown>): void {
    const line = JSON.stringify(event);
    mirror.push(line);
    if (mirror.length > MAX_MIRROR_LINES) mirror.shift();
    pendingLines.push(line);
    if (pendingLines.length > MAX_PENDING_LINES) {
      pendingLines.splice(0, pendingLines.length - MAX_PENDING_LINES);
      warnOnce('pending-overflow', `待落盘事件超过 ${MAX_PENDING_LINES} 条，已丢弃最旧的`);
    }
  }

  /* ---------------- 落盘 ---------------- */

  /**
   * 批量落盘。2 秒定时器 / visibilitychange / pagehide / stop 都会调它。
   *
   * 失败只 warn 一次；连续失败 3 次后彻底停掉写盘，避免每 2 秒重试。
   */
  async function flush(): Promise<void> {
    if (flushInFlight || sinkDisabled) return;
    if (pendingLines.length === 0 && !verifyPending) return;
    flushInFlight = true;
    // 首次落盘时先清空文件再写 —— 保证 jsonl 从干净状态开始，不会跨会话混行。
    // ⚠️ 用独立的 firstWrite 标志：不能用 `!verified`，否则自检读回失败时
    // 下一次 flush 会再次 truncate，把已落盘的数据全冲掉。
    const truncate = firstWrite;
    const lines = pendingLines;
    pendingLines = [];
    const text = lines.length > 0 ? `${lines.join('\n')}\n` : '';
    try {
      if (text.length > 0) {
        await sink.write(text, { truncate });
        firstWrite = false;
        flushedLines += lines.length;
      }
      flushFailures = 0;
      // 首次写成功后读回文件自检一次，把证据写进 jsonl
      if (verifyPending && sink.verify) {
        verifyPending = false;
        try {
          const info = await sink.verify();
          verified = true;
          emit({
            type: 'sink',
            ok: true,
            ts: round2(performance.now()),
            wall: Date.now(),
            path: info.path,
            bytes: info.bytes,
            lines: info.lines,
          });
        } catch (err) {
          // 读回失败不影响后续写入 —— 下次 flush 仍会带着自检事件重试
          verifyPending = true;
          emit({
            type: 'sink',
            ok: false,
            ts: round2(performance.now()),
            wall: Date.now(),
            path: sink.describe(),
            error: describeError(err),
          });
        }
      }
    } catch (err) {
      flushFailures++;
      // 放回队列（保留上限），下次 flush 再试
      pendingLines = lines.concat(pendingLines).slice(-MAX_PENDING_LINES);
      warnOnce('sink-fail', `落盘失败（第 ${flushFailures} 次）：${describeError(err)}`);
      if (flushFailures >= MAX_FLUSH_FAILURES) {
        sinkDisabled = true;
        warnOnce(
          'sink-dead',
          `连续 ${MAX_FLUSH_FAILURES} 次落盘失败，已停止写盘（数据仍可用 window.__panRecorder.dump() 取）`,
        );
      }
    } finally {
      flushInFlight = false;
    }
  }

  /* ---------------- MutationObserver ---------------- */

  /** MutationObserver 回调 —— 只累加条数，不遍历、不分配。 */
  const onMutations = (records: MutationRecord[]): void => {
    pendingMut += records.length;
  };

  /**
   * 确保 MutationObserver 挂在 `.react-flow__viewport` 的父容器上。
   *
   * 画布可能在登录页之后才出现，也可能在切标签时被卸载，所以用 1 秒一次的
   * 低频探测兜底。已挂上且节点仍在文档里时**直接 return**，不查 DOM。
   */
  function ensureObserver(): void {
    if (observed && observed.isConnected) return;
    if (mo) {
      mo.disconnect();
      mo = null;
    }
    observed = null;
    const viewport = document.querySelector('.react-flow__viewport');
    const target = viewport ? viewport.parentElement : null;
    if (!target) return;
    mo = new MutationObserver(onMutations);
    mo.observe(target, MUTATION_OPTIONS);
    observed = target;
  }

  /* ---------------- 长帧 ---------------- */

  /**
   * 处理一次长帧：回看历史帧、采集昂贵指标、写一条 `longFrame` 事件。
   *
   * 只在 dt > longFrameMs 时调用 —— 正常帧一次都不执行。
   *
   * @param now rAF 时间戳
   * @param dt 该帧耗时（ms）
   * @param curMut 该帧累计的 DOM mutation 数
   * @param curGbc 该帧累计的 getBoundingClientRect 次数
   */
  function handleLongFrame(now: number, dt: number, curMut: number, curGbc: number): void {
    /* 回看之前 20 帧（环形缓冲区里 head-1 是当前帧，head-2 起往前是历史） */
    const avail = Math.min(HISTORY_FRAMES, filled - 1);
    const prev: number[] = new Array<number>(avail);
    let sum = 0;
    let max = 0;
    for (let i = 0; i < avail; i++) {
      // i = 0 是最久远的一帧，avail - 1 是紧邻当前帧的前一帧
      const idx = (head - 1 - avail + i + RING_CAPACITY * 2) % RING_CAPACITY;
      const v = frameDt[idx];
      prev[i] = v;
      sum += v;
      if (v > max) max = v;
    }
    const prevMean = avail > 0 ? sum / avail : 0;

    /* 前半段 vs 后半段 —— 判断是「逐渐变慢」还是「突然一下」 */
    const half = Math.floor(avail / 2);
    let olderSum = 0;
    let newerSum = 0;
    for (let i = 0; i < half; i++) olderSum += prev[i];
    for (let i = avail - half; i < avail; i++) newerSum += prev[i];
    const olderMean = half > 0 ? olderSum / half : 0;
    const newerMean = half > 0 ? newerSum / half : 0;

    let shape: LongFrameShape;
    if (avail < 4) {
      shape = 'first';
    } else if (newerMean >= olderMean * 1.15 && newerMean > 20) {
      shape = 'gradual';
    } else if (max > 0 && dt > max * 1.5) {
      shape = 'sudden';
    } else {
      shape = 'steady';
    }

    /* 拖动中：记录长帧距拖动开始的毫秒数（收尾时换算成相对位置） */
    if (pointerDown) {
      dragLongFrames++;
      if (dragLongFrameCount < DRAG_LONG_FRAME_CAP) {
        dragLongFrameAt[dragLongFrameCount] = now - dragStartTs;
        dragLongFrameCount++;
      }
    }

    /* ---- 探针 1：longtask —— 二分「主线程忙」vs「主线程空闲但 rAF 停了」 ---- */
    // 冻结窗口 = [now - dt, now]。rAF 时间戳与 PerformanceEntry.startTime
    // 同源于 performance.timeOrigin，可以直接比。
    let longtaskCount: number | null = null;
    let longtaskMax: number | null = null;
    let longtaskTotal: number | null = null;
    let longtaskBlock: number | null = null;
    if (longtaskSupported) {
      const lt = summarizeLongTasks(longtaskRing, longtaskHead, longtaskFilled, now - dt, now);
      longtaskCount = lt.longtaskCount;
      longtaskMax = lt.longtaskMax;
      longtaskTotal = lt.longtaskTotal;
      longtaskBlock = lt.longtaskBlock;
    }

    /* ---- 探针 1 兜底：事件循环心跳（WKWebView 没有 longtask 也能二分） ---- */
    // 本帧窗口内心跳的统计（beatCount / beatMaxGap 由心跳回调累加，这里只读）
    const perfNow = performance.now();
    const heartbeatBeats = beatCount;
    const heartbeatMaxGap = beatMaxGap;
    // 窗口内真实的心跳跨度：用本次长帧与上次长帧之间的 wall 差作为分母。
    // 首次长帧（lastBeatAtLongFrame < 0）没有可比基线 → 跨度按 dt 算。
    const span = lastBeatAtLongFrame < 0 ? dt : Math.max(1, perfNow - lastBeatAtLongFrame);
    lastBeatAtLongFrame = perfNow;
    // 读完归零，交给下一个长帧窗口（rAF 正常帧完全不碰这两个值）
    beatCount = 0;
    beatMaxGap = 0;

    /**
     * 主线程空闲但 rAF 停摆 —— **阻塞点在合成器 / GPU / 进程外**。
     *
     * 两条判定路径，任一成立即置 true：
     *
     * 1. `longtask` 观察器可用：dt 明显超过 100ms 且窗口内**一个 longtask 都没有**。
     *    含义：JS 主线程这段时间没跑任何长任务（也就没跑我们的业务代码），
     *    可是 rAF 回调还是被推迟了 dt 毫秒。
     * 2. `longtask` 不可用（**Safari / WKWebView 的实际情况**）：看心跳。
     *    心跳间隔稳定在远小于 dt 的量级、且跳数与窗口跨度匹配，说明
     *    **事件循环一直在转，只是没人给它派 rAF** —— 同样只能解释为
     *    主线程之外的阻塞（WebKit 合成器 / GPU 进程 / 系统级抢 CPU / 窗口管理器）。
     *
     * ⚠️ 浏览器不支持 longtask 且心跳也一个都没跳（heartbeatBeats === 0）时，
     * 我们对主线程状态**一无所知**（可能整条线程被挂起），此时不下结论 → false。
     */
    const heartbeatIdle =
      heartbeatBeats > 0 &&
      dt > IDLE_EVIDENCE_MS &&
      // 心跳最大间隔远小于帧间隔 —— 事件循环活着
      heartbeatMaxGap < dt * 0.5 &&
      // 并且确实覆盖了大部分窗口（不是刚启动只跳了一两下）
      heartbeatBeats >= Math.floor(span / HEARTBEAT_INTERVAL_MS) - 2;

    const mainThreadIdle =
      dt > IDLE_EVIDENCE_MS &&
      (longtaskSupported ? longtaskCount === 0 : heartbeatIdle);

    /* ---- 探针 2：冻结窗口内的输入事件计数（只读 + 归零，不分配） ---- */
    const eventsInFrame = {
      pointermove: evPointerMove,
      pointerdown: evPointerDown,
      pointerup: evPointerUp,
      wheel: evWheel,
    };
    evPointerMove = 0;
    evPointerDown = 0;
    evPointerUp = 0;
    evWheel = 0;

    /* ---- 探针 3：窗口焦点与可见性（只在长帧路径查，很便宜） ---- */
    let docFocus = false;
    let visibility = 'unknown';
    let winW = 0;
    let winH = 0;
    let dprNow = 0;
    try {
      docFocus = document.hasFocus();
      visibility = document.visibilityState;
      winW = window.innerWidth;
      winH = window.innerHeight;
      dprNow = window.devicePixelRatio;
    } catch {
      // 个别宿主可能没实现 hasFocus / visibilityState —— 不让取证把长帧路径搞崩
    }

    /* ---- 探针 4：样式表数量变化（只在长帧路径查） ---- */
    let styleSheets = -1;
    try {
      styleSheets = document.styleSheets.length;
    } catch {
      styleSheets = -1;
    }
    /** 与上一次长帧相比样式表是否增减（-1 = 首次长帧，无法比较）。 */
    let styleSheetsDelta: number | null = null;
    if (lastStyleSheets >= 0 && styleSheets >= 0) {
      styleSheetsDelta = styleSheets - lastStyleSheets;
    }
    if (styleSheets >= 0) lastStyleSheets = styleSheets;

    emit({
      type: 'longFrame',
      ts: round2(now),
      wall: Date.now(),
      dt: round2(dt),
      prev20: prev.map(round2),
      prev20Mean: round2(prevMean),
      prev20Max: round2(max),
      older10Mean: round2(olderMean),
      newer10Mean: round2(newerMean),
      shape,
      domNodes: countDomNodes(),
      heapUsed: readHeapUsed(),
      rfPanning: hasRfPanning(),
      dragging: pointerDown,
      dragId: pointerDown ? dragId : null,
      mutations: curMut,
      gbc: curGbc,
      moveStartTotal: totalMoveStart,
      moveEndTotal: totalMoveEnd,
      /* ---- 以下为新增探针字段（只加不改，旧数据仍可解析） ---- */
      longtaskCount,
      longtaskMax,
      longtaskTotal,
      longtaskBlock,
      mainThreadIdle,
      /** 主线程空闲证据的来源：'longtask' / 'heartbeat' / null（无证据） */
      idleEvidence: mainThreadIdle ? (longtaskSupported ? 'longtask' : 'heartbeat') : null,
      heartbeatBeats,
      heartbeatMaxGap: round2(heartbeatMaxGap),
      heartbeatSpanMs: round2(span),
      eventsInFrame,
      docFocus,
      visibility,
      winSize: { w: winW, h: winH },
      dprNow,
      styleSheets,
      styleSheetsDelta,
    });
  }

  /* ---------------- rAF 主循环（唯一的一个） ---------------- */

  /**
   * rAF 回调。
   *
   * 每帧做的事（全部是数值运算 + 3 次类型化数组写入，**零对象分配**）：
   * 1. 算 dt，写进环形缓冲区
   * 2. 把上一帧累计的 mutation / gBC 计数落到环形缓冲区并归零
   * 3. dt 超阈值才走 `handleLongFrame`（那里才做昂贵探测）
   */
  function onFrame(now: number): void {
    if (stopped) return;
    rafId = sched.requestFrame(onFrame);
    frameSeq++;

    // 首帧没有「上一帧」，跳过
    if (lastTs < 0) {
      lastTs = now;
      return;
    }
    const dt = now - lastTs;
    lastTs = now;

    const curMut = pendingMut;
    const curGbc = pendingGbc;
    frameDt[head] = dt;
    frameMut[head] = curMut;
    frameGbc[head] = curGbc;
    head = (head + 1) % RING_CAPACITY;
    if (filled < RING_CAPACITY) filled++;
    pendingMut = 0;
    pendingGbc = 0;

    if (dt > longFrameMs) {
      handleLongFrame(now, dt, curMut, curGbc);
    }
  }

  /* ---------------- 指针事件 ---------------- */

  /** pointerdown：开始一次潜在拖动。 */
  function onPointerDown(e: PointerEvent): void {
    // 探针 2：冻结窗口内是否真的来过 pointerdown（只做 ++，零分配）
    evPointerDown++;
    if (e.isPrimary === false) return;
    // 上一次拖动还没收尾就被新的一次按下打断 —— 先把上一次结算掉
    if (finalizePending) {
      if (finalizeTimer) {
        sched.clearTimer(finalizeTimer);
        finalizeTimer = 0;
      }
      finalizeDrag('overlap');
    }
    pointerDown = true;
    dragId++;
    dragStartTs = performance.now();
    dragStartWall = Date.now();
    lastMoveTs = 0;
    moveCount = 0;
    moveSeenFrame = -1;
    dragLongFrames = 0;
    dragLongFrameCount = 0;
    dragMoveStartCount = 0;
    dragMoveEndCount = 0;

    // 落在 `.react-flow__pane` 上才算 pan 拖动（节点拖拽也会触发 pointerdown）
    const target = e.target as Element | null;
    try {
      dragOnPane =
        !!target && typeof target.closest === 'function' && target.closest('.react-flow__pane') !== null;
    } catch {
      dragOnPane = false;
    }
  }

  /**
   * pointermove：**按帧合并**。
   *
   * 同一帧内的多次 move 只在第一次给 `moveCount` +1，后续只刷新
   * `lastMoveTs` —— 不为每个 move 事件写日志、不分配对象。
   */
  function onPointerMove(e: PointerEvent): void {
    // 探针 2：先无条件 ++（长帧窗口内有没有 move 到达，不受「是否在拖动」影响）
    evPointerMove++;
    if (!pointerDown || e.isPrimary === false) return;
    if (moveSeenFrame !== frameSeq) {
      moveSeenFrame = frameSeq;
      moveCount++;
    }
    lastMoveTs = e.timeStamp;
  }

  /** pointerup / pointercancel：延迟一点收尾，等 React Flow 的 onMoveEnd 落地。 */
  function onPointerEnd(e: PointerEvent): void {
    // 探针 2：pointerup / pointercancel 都算「抬起」事件
    evPointerUp++;
    if (!pointerDown || e.isPrimary === false) return;
    pointerDown = false;
    finalizePending = true;
    const reason = e.type === 'pointercancel' ? 'cancel' : 'up';
    finalizeTimer = sched.setTimer(() => {
      finalizeTimer = 0;
      finalizeDrag(reason);
    }, FINALIZE_DELAY_MS);
  }

  /**
   * `onMoveEnd` 兜底收尾。
   *
   * 实测 React Flow 的 `onMoveEnd` 在 `pointerup` **之后**才触发（间隔取决于
   * 惯性 / d3-zoom 的收尾），60ms 的固定延迟不够稳 —— `onMoveEnd` 落在收尾
   * 之后就会被算到「拖动外」。所以在收到 `moveEnd` 时，如果上一次拖动已经
   * 结算过且期间没有新的 `moveStart`，就补一条 `moveEndLate` 记录。
   */
  function noteMoveEndAfterFinalize(now: number): void {
    // 只有「刚结算完、且这次拖动里确实见过 moveStart」才补记
    if (dragMoveStartCount === 0) return;
    if (dragMoveEndCount > 0) return;
    emit({
      type: 'moveCallback',
      kind: 'moveEnd',
      late: true,
      ts: round2(now),
      wall: Date.now(),
      dragId,
      seq: totalMoveEnd,
      offsetFromDragStart: round2(now - dragStartTs),
    });
  }

  /** 结算一次拖动，写 `drag` 事件。 */
  function finalizeDrag(reason: string): void {
    finalizePending = false;
    const endTs = performance.now();
    // 纯点击（一次 move 都没有）不算拖动，不记
    if (moveCount === 0) return;

    const duration = Math.max(1, endTs - dragStartTs);
    const longFrameRel: number[] = [];
    let front = 0;
    let middle = 0;
    let back = 0;
    for (let i = 0; i < dragLongFrameCount; i++) {
      const rel = dragLongFrameAt[i] / duration;
      longFrameRel.push(Math.round(rel * 1000) / 1000);
      if (rel < 1 / 3) front++;
      else if (rel < 2 / 3) middle++;
      else back++;
    }

    const moveStartOffsets: number[] = [];
    for (let i = 0; i < Math.min(dragMoveStartCount, MOVE_TS_CAP); i++) {
      moveStartOffsets.push(round2(dragMoveStartTs[i] - dragStartTs));
    }
    const moveEndOffsets: number[] = [];
    for (let i = 0; i < Math.min(dragMoveEndCount, MOVE_TS_CAP); i++) {
      moveEndOffsets.push(round2(dragMoveEndTs[i] - dragStartTs));
    }

    emit({
      type: 'drag',
      dragId,
      reason,
      ts: round2(endTs),
      wall: Date.now(),
      startWall: dragStartWall,
      startTs: round2(dragStartTs),
      durationMs: round2(endTs - dragStartTs),
      onPane: dragOnPane,
      moveCount,
      lastMoveTs: round2(lastMoveTs),
      longFrames: dragLongFrames,
      longFrameRel,
      longFrameSegments: { front, middle, back },
      moveStartCount: dragMoveStartCount,
      moveEndCount: dragMoveEndCount,
      moveStartOffsets,
      moveEndOffsets,
      rfPanningAtEnd: hasRfPanning(),
      domNodes: countDomNodes(),
      heapUsed: readHeapUsed(),
    });
  }

  /* ---------------- React Flow move 回调钩子 ---------------- */

  /**
   * `onMoveStart` / `onMoveEnd` 打点。
   *
   * 重点怀疑对象：一次拖动里 React Flow 可能把连续手势拆成多段，导致
   * `onMoveStart` / `onMoveEnd` 反复触发 → `.rf-panning` 类反复增删 →
   * 整棵工作区树重渲染 + 全后代样式重算。这里把次数与时间戳序列都记下来。
   *
   * @param kind moveStart 或 moveEnd
   */
  function hook(kind: MoveHookKind): void {
    if (stopped) return;
    const now = performance.now();
    const inDrag = pointerDown || finalizePending;
    if (kind === 'moveStart') {
      totalMoveStart++;
      if (inDrag) {
        dragMoveStartCount++;
        if (dragMoveStartCount <= MOVE_TS_CAP) {
          dragMoveStartTs[dragMoveStartCount - 1] = now;
        }
      }
    } else {
      totalMoveEnd++;
      if (inDrag) {
        dragMoveEndCount++;
        if (dragMoveEndCount <= MOVE_TS_CAP) {
          dragMoveEndTs[dragMoveEndCount - 1] = now;
        }
      } else {
        // onMoveEnd 落在 pointerup 收尾之后 —— 补记一条，避免漏统计
        noteMoveEndAfterFinalize(now);
      }
    }
    emit({
      type: 'moveCallback',
      kind,
      ts: round2(now),
      wall: Date.now(),
      dragId: inDrag ? dragId : null,
      seq: kind === 'moveStart' ? totalMoveStart : totalMoveEnd,
    });
  }

  /** wheel：只计数（探针 2）—— 滚轮平移时冻结窗口内是否来过滚轮事件。 */
  function onWheel(): void {
    evWheel++;
  }

  /* ---------------- 页面生命周期 ---------------- */

  /** 页面隐藏时强制 flush 一次，避免丢掉最后一批事件。 */
  function onVisibilityChange(): void {
    if (document.visibilityState === 'hidden') void flush();
  }

  /** pagehide（关窗 / 刷新）时强制 flush 一次。 */
  function onPageHide(): void {
    void flush();
  }

  /* ---------------- 启动 / 卸载 ---------------- */

  // 包装 getBoundingClientRect —— 只包这一个 API，不动 offsetWidth / getComputedStyle
  Element.prototype.getBoundingClientRect = wrappedGbc;

  window.addEventListener('pointerdown', onPointerDown, CAPTURE);
  window.addEventListener('pointermove', onPointerMove, CAPTURE_PASSIVE);
  window.addEventListener('pointerup', onPointerEnd, CAPTURE);
  window.addEventListener('pointercancel', onPointerEnd, CAPTURE);
  // 探针 2：滚轮也计数（passive —— 绝不因为取证抢走滚轮默认行为）
  window.addEventListener('wheel', onWheel, CAPTURE_PASSIVE);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', onPageHide);

  // 探针 1：启动 longtask 观察器（环境不支持时静默跳过）
  startLongTaskObserver();
  // 探针 1 兜底：启动事件循环心跳（WKWebView 没有 longtask，靠它二分）
  startHeartbeat();
  // 探针 2：模块级计数器是跨实例共享的，安装时先清一次，避免上一个实例的残留
  // 事件被算进本实例第一个长帧窗口
  resetEventCounters();

  ensureObserver();
  // 两个周期任务都要**自续期** —— setTimeout 是一次性的，只挂一次的话
  // 落盘就只发生一次、画布重建后 MutationObserver 再也挂不回去。
  const tickAttach = (): void => {
    if (stopped) return;
    attachTimer = sched.setTimer(tickAttach, ATTACH_INTERVAL_MS);
    ensureObserver();
  };
  const tickFlush = (): void => {
    if (stopped) return;
    flushTimer = sched.setTimer(tickFlush, FLUSH_INTERVAL_MS);
    void flush();
  };
  attachTimer = sched.setTimer(tickAttach, ATTACH_INTERVAL_MS);
  flushTimer = sched.setTimer(tickFlush, FLUSH_INTERVAL_MS);
  rafId = sched.requestFrame(onFrame);

  emit({
    type: 'session',
    reason: 'install',
    ts: round2(performance.now()),
    wall: Date.now(),
    ua: navigator.userAgent,
    longFrameMs,
    ringCapacity: RING_CAPACITY,
    flushIntervalMs: FLUSH_INTERVAL_MS,
    sink: sink.describe(),
    viewport: { w: window.innerWidth, h: window.innerHeight },
    dpr: window.devicePixelRatio,
    heapSupported: readHeapUsed() !== null,
    /** 环境是否支持 `longtask` —— WKWebView / Safari 需运行时实测，不能假设。 */
    longtaskSupported,
    /** 事件循环心跳间隔（ms）—— longtask 不可用时的二分兜底。 */
    heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
  });

  /** 手动取当前内存里的全部数据（JSON 字符串）。 */
  function dump(): string {
    const n = Math.min(filled, 120);
    const recentDt: number[] = [];
    const recentMut: number[] = [];
    const recentGbc: number[] = [];
    for (let i = 0; i < n; i++) {
      const idx = (head - n + i + RING_CAPACITY * 2) % RING_CAPACITY;
      recentDt.push(round2(frameDt[idx]));
      recentMut.push(frameMut[idx]);
      recentGbc.push(frameGbc[idx]);
    }
    return JSON.stringify(
      {
        meta: {
          stopped,
          sink: sink.describe(),
          sinkDisabled,
          flushFailures,
          flushedLines,
          pendingLines: pendingLines.length,
          longFrameMs,
        },
        counters: {
          frameSeq,
          filled,
          pointerDown,
          dragId,
          totalMoveStart,
          totalMoveEnd,
        },
        recentFrameDt: recentDt,
        recentMutations: recentMut,
        recentGbc: recentGbc,
        events: mirror,
      },
      null,
      2,
    );
  }

  /** 干净卸载：还原监听 / 观察器 / 被包装的原生方法，并强制 flush 一次。 */
  function stop(): void {
    if (stopped) return;
    stopped = true;

    if (finalizeTimer) {
      sched.clearTimer(finalizeTimer);
      finalizeTimer = 0;
    }
    if (finalizePending) finalizeDrag('stop');

    // 探针 2：卸载后不再有 listener 累加，但计数器是模块级的 —— 清一次，
    // 避免残留值被下一个实例的第一个长帧窗口误算
    resetEventCounters();

    sched.cancelFrame(rafId);
    sched.clearTimer(flushTimer);
    sched.clearTimer(attachTimer);
    // 探针 1 兜底：停掉心跳，别让 setTimeout 链在卸载后继续跑
    sched.clearTimer(heartbeatTimer);
    heartbeatTimer = 0;

    if (mo) {
      mo.disconnect();
      mo = null;
    }
    observed = null;

    // 探针 1：断开 longtask 观察器，避免卸载后回调还在写环形缓冲区
    if (longTaskObserver) {
      try {
        longTaskObserver.disconnect();
      } catch {
        // 断开失败不影响卸载
      }
      longTaskObserver = null;
    }

    window.removeEventListener('pointerdown', onPointerDown, CAPTURE);
    window.removeEventListener('pointermove', onPointerMove, CAPTURE_PASSIVE);
    window.removeEventListener('pointerup', onPointerEnd, CAPTURE);
    window.removeEventListener('pointercancel', onPointerEnd, CAPTURE);
    window.removeEventListener('wheel', onWheel, CAPTURE_PASSIVE);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', onPageHide);

    // 只在自己还挂在原型上时还原 —— 避免覆盖掉别人后装的包装
    if (Element.prototype.getBoundingClientRect === wrappedGbc) {
      Element.prototype.getBoundingClientRect = nativeGbc;
    }

    emit({
      type: 'session',
      reason: 'stop',
      ts: round2(performance.now()),
      wall: Date.now(),
      frameSeq,
      flushedLines,
    });
    void flush();
  }

  return { hook, dump, stop };
}

/* ------------------------------------------------------------------ */
/*  安装入口                                                           */
/* ------------------------------------------------------------------ */

/** 当前生效的卸载函数（HMR / 重复安装时用来先卸掉旧的）。 */
let activeUninstall: (() => void) | null = null;

/**
 * 安装 pan 记录器。
 *
 * 启用条件（两个都满足才装）：
 * - **Tauri 运行时**：`!!window.__TAURI_INTERNALS__`（与 `data-core/src/db.ts` 一致）
 * - **dev 构建**：`import.meta.env.DEV`
 *
 * 生产构建、纯浏览器（Chromium / Playwright WebKit）下都是 no-op，
 * `window.__panRecorder` 保持 undefined。
 *
 * @returns 卸载函数（幂等）
 */
export function installPanRecorder(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  if (!import.meta.env.DEV) return () => {};
  const runtime = window as Window & { __TAURI_INTERNALS__?: unknown };
  if (!runtime.__TAURI_INTERNALS__) return () => {};

  // 重复安装（StrictMode / HMR）时先干净卸掉上一个，避免叠层包装
  if (activeUninstall) {
    activeUninstall();
    activeUninstall = null;
  }

  const recorder = createPanRecorder();
  window.__panRecorderHook = recorder.hook;
  window.__panRecorder = { dump: recorder.dump, stop: recorder.stop };

  const uninstall = (): void => {
    recorder.stop();
    if (window.__panRecorderHook === recorder.hook) delete window.__panRecorderHook;
    if (window.__panRecorder?.stop === recorder.stop) delete window.__panRecorder;
    if (activeUninstall === uninstall) activeUninstall = null;
  };
  activeUninstall = uninstall;
  return uninstall;
}

// HMR：模块热替换时干净卸载，避免 getBoundingClientRect 被重复包装
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    activeUninstall?.();
    activeUninstall = null;
  });
}
