/**
 * pan 记录器测试。
 *
 * 用注入的假调度器 + 内存落盘后端驱动，覆盖：
 * - 非 Tauri 运行时 / 生产构建下 `installPanRecorder()` 是 no-op
 * - 长帧判定、prev20 回看、shape 分类
 * - pointermove 按帧合并
 * - drag 事件的长帧分段统计
 * - `onMoveStart` / `onMoveEnd` 打点计数与时间戳序列
 * - 落盘（批量、truncate、失败重试、连续失败停盘）
 * - `stop()` 后 `getBoundingClientRect` 完整还原
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  createPanRecorder,
  installPanRecorder,
  type PanSink,
  type PanScheduler,
  type MoveHookKind,
} from './panRecorder';

/* ------------------------------------------------------------------ */
/*  测试替身                                                           */
/* ------------------------------------------------------------------ */

/** 手动驱动的调度器 —— rAF / 定时器都要手动 tick。 */
class FakeScheduler implements PanScheduler {
  private nextId = 1;
  private frames = new Map<number, (ts: number) => void>();
  private timers = new Map<number, { cb: () => void; ms: number }>();
  /** 假时钟（ms） */
  now = 1000;

  requestFrame(cb: (ts: number) => void): number {
    const id = this.nextId++;
    this.frames.set(id, cb);
    return id;
  }

  cancelFrame(id: number): void {
    this.frames.delete(id);
  }

  setTimer(cb: () => void, ms: number): number {
    const id = this.nextId++;
    this.timers.set(id, { cb, ms });
    return id;
  }

  clearTimer(id: number): void {
    this.timers.delete(id);
  }

  /** 推进一帧：跑所有待执行 rAF 回调。 */
  tickFrame(dt: number): void {
    this.now += dt;
    const cbs = [...this.frames.values()];
    this.frames.clear();
    for (const cb of cbs) cb(this.now);
  }

  /** 跑掉所有挂着的定时器（不递归触发续期的那一个）。 */
  runTimers(): void {
    const entries = [...this.timers.entries()];
    this.timers.clear();
    for (const [, t] of entries) t.cb();
  }

  /**
   * 只跑间隔为 `ms` 的那个定时器 `times` 次（每跑一次它会自己续期）。
   *
   * 用来在不触发 flush / attach 的前提下单独驱动事件循环心跳。
   */
  pumpByInterval(ms: number, times: number): void {
    for (let i = 0; i < times; i++) {
      const entry = [...this.timers.entries()].find(([, t]) => t.ms === ms);
      if (!entry) return;
      this.timers.delete(entry[0]);
      entry[1].cb();
    }
  }

  get pendingFrames(): number {
    return this.frames.size;
  }

  get pendingTimers(): number {
    return this.timers.size;
  }
}

/** 内存落盘后端。 */
class MemorySink implements PanSink {
  chunks: string[] = [];
  /** 每次 write 收到的 truncate 标志 */
  truncateFlags: boolean[] = [];
  failNext = 0;
  writeCalls = 0;

  get content(): string {
    return this.chunks.join('');
  }

  get lines(): string[] {
    return this.content.split('\n').filter((l) => l.length > 0);
  }

  /** 解析所有事件行。 */
  events(): Array<Record<string, unknown>> {
    return this.lines.map((l) => JSON.parse(l) as Record<string, unknown>);
  }

  eventsOfType(type: string): Array<Record<string, unknown>> {
    return this.events().filter((e) => e.type === type);
  }

  async write(text: string, options?: { truncate?: boolean }): Promise<void> {
    this.writeCalls++;
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('模拟落盘失败');
    }
    if (options?.truncate) this.chunks = [];
    this.chunks.push(text);
    this.truncateFlags.push(options?.truncate === true);
  }

  describe(): string {
    return 'memory://pan-metrics.jsonl';
  }

  async verify(): Promise<{ path: string; bytes: number; lines: number }> {
    return { path: 'memory://pan-metrics.jsonl', bytes: this.content.length, lines: this.lines.length };
  }
}

/** 派发一个 PointerEvent（happy-dom 支持 PointerEvent 构造）。 */
function firePointer(type: string, target: EventTarget = window): void {
  const ev = new Event(type, { bubbles: true, cancelable: true }) as Event & {
    isPrimary?: boolean;
    timeStamp: number;
  };
  Object.defineProperty(ev, 'isPrimary', { value: true, configurable: true });
  target.dispatchEvent(ev);
}

/* ------------------------------------------------------------------ */
/*  longtask 观察器替身                                                */
/* ------------------------------------------------------------------ */

/** 一条假的 longtask 条目。 */
interface FakeLongTask {
  startTime: number;
  duration: number;
  /** 省略即模拟 Safari 不提供 blockingDuration 的情况 */
  blockingDuration?: number;
}

/**
 * 可手动推送条目的 PerformanceObserver 替身。
 *
 * 覆盖「支持且有 longtask」「支持但无 longtask」「不支持」三种能力检测分支。
 * 不依赖 happy-dom —— 实测 happy-dom 的 `supportedEntryTypes` **不含** longtask，
 * 所以默认环境天然落在「不支持」分支上。
 */
class FakePerformanceObserver {
  /** 静态能力声明 —— `isLongTaskSupported()` 读的就是它 */
  static supportedEntryTypes: string[] = ['longtask'];

  /** 每次 observe() 收到的参数 */
  observeArgs: Array<{ type?: string; entryTypes?: string[]; buffered?: boolean }> = [];
  disconnected = false;
  private cb: (list: { getEntries(): FakeLongTask[] }) => void;

  constructor(cb: (list: { getEntries(): FakeLongTask[] }) => void) {
    this.cb = cb;
  }

  observe(options: { type?: string; entryTypes?: string[]; buffered?: boolean }): void {
    this.observeArgs.push(options);
  }

  disconnect(): void {
    this.disconnected = true;
  }

  /** 推送一批 longtask 条目给观察器回调。 */
  push(entries: FakeLongTask[]): void {
    this.cb({ getEntries: () => entries });
  }
}

/** 保存 / 还原全局 PerformanceObserver 的辅助。 */
function stashObserver(): { restore(): void } {
  // 用 Record 而不是可选属性 —— 假装可选后 `delete` 会触发 TS2790
  const g = globalThis as unknown as Record<string, unknown>;
  const had = Object.prototype.hasOwnProperty.call(g, 'PerformanceObserver');
  const original = g.PerformanceObserver;
  return {
    restore(): void {
      if (had) {
        g.PerformanceObserver = original;
      } else {
        delete g.PerformanceObserver;
      }
    },
  };
}

/** 取 dump() 里的全部事件对象。 */
function dumpEvents(rec: { dump(): string }): Array<Record<string, unknown>> {
  return (JSON.parse(rec.dump()).events as string[]).map(
    (l) => JSON.parse(l) as Record<string, unknown>,
  );
}

/**
 * 排空微任务队列 —— `flush()` 是 async 的，`void flush()` 之后要等它走完
 * 才能触发下一轮定时器（记录器有 `flushInFlight` 并发保护）。
 */
async function drain(): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

/** 触发一轮落盘定时器并等它完成。 */
async function flushOnce(s: FakeScheduler): Promise<void> {
  s.runTimers();
  await drain();
}

/* ------------------------------------------------------------------ */

describe('lib/panRecorder', () => {
  let sched: FakeScheduler;
  let sink: MemorySink;
  let nativeGbc: typeof Element.prototype.getBoundingClientRect;

  beforeEach(() => {
    sched = new FakeScheduler();
    sink = new MemorySink();
    nativeGbc = Element.prototype.getBoundingClientRect;
    // 造一个假的 .react-flow__viewport，让 MutationObserver 挂得上
    document.body.innerHTML = '<div class="react-flow"><div class="react-flow__viewport"></div></div>';
  });

  afterEach(() => {
    // 保险：测试中途失败也要还原原生方法
    Element.prototype.getBoundingClientRect = nativeGbc;
    delete (window as Window).__panRecorder;
    delete (window as Window).__panRecorderHook;
    document.body.innerHTML = '';
  });

  /* ---------------- 安装条件 ---------------- */

  describe('installPanRecorder 启用条件', () => {
    it('非 Tauri 运行时 → 不安装', () => {
      const uninstall = installPanRecorder();
      expect(window.__panRecorder).toBeUndefined();
      expect(window.__panRecorderHook).toBeUndefined();
      uninstall();
    });

    it('Tauri 运行时 → 安装并暴露 dump / stop', () => {
      const internals = (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
      (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
      try {
        const uninstall = installPanRecorder();
        expect(typeof window.__panRecorder?.dump).toBe('function');
        expect(typeof window.__panRecorder?.stop).toBe('function');
        expect(typeof window.__panRecorderHook).toBe('function');
        uninstall();
        expect(window.__panRecorder).toBeUndefined();
        expect(window.__panRecorderHook).toBeUndefined();
      } finally {
        if (internals === undefined) {
          delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
        } else {
          (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = internals;
        }
      }
    });

    it('重复安装不会叠层包装 getBoundingClientRect', () => {
      const internals = (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
      (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
      try {
        const u1 = installPanRecorder();
        const first = Element.prototype.getBoundingClientRect;
        const u2 = installPanRecorder();
        const second = Element.prototype.getBoundingClientRect;
        // 第二次安装后包装函数应该指向新实例，而不是三层叠加
        expect(second).not.toBe(first);
        u2();
        expect(Element.prototype.getBoundingClientRect).toBe(nativeGbc);
        u1(); // 幂等
        expect(Element.prototype.getBoundingClientRect).toBe(nativeGbc);
      } finally {
        if (internals === undefined) {
          delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
        } else {
          (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = internals;
        }
      }
    });
  });

  /* ---------------- 长帧 ---------------- */

  describe('长帧检测', () => {
    it('正常帧（<= 33ms）不产生 longFrame 事件', () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      sched.tickFrame(0); // 首帧
      for (let i = 0; i < 30; i++) sched.tickFrame(16.7);
      expect(rec.dump()).toBeTruthy();
      const longFrames = JSON.parse(rec.dump()).events
        .map((l: string) => JSON.parse(l) as Record<string, unknown>)
        .filter((e: Record<string, unknown>) => e.type === 'longFrame');
      expect(longFrames).toHaveLength(0);
      rec.stop();
    });

    it('> 33ms 的帧写 longFrame 事件，且带上 prev20 / 均值 / 最大值', () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      sched.tickFrame(0);
      for (let i = 0; i < 10; i++) sched.tickFrame(16);
      sched.tickFrame(80); // 长帧

      const events = JSON.parse(rec.dump()).events.map(
        (l: string) => JSON.parse(l) as Record<string, unknown>,
      );
      const lf = events.find((e: Record<string, unknown>) => e.type === 'longFrame');
      expect(lf).toBeDefined();
      expect(lf!.dt).toBe(80);
      expect(Array.isArray(lf!.prev20)).toBe(true);
      expect((lf!.prev20 as number[]).length).toBe(10);
      expect(lf!.prev20Max).toBe(16);
      expect(lf!.prev20Mean).toBeCloseTo(16, 5);
      expect(typeof lf!.domNodes).toBe('number');
      expect(typeof lf!.rfPanning).toBe('boolean');
      expect(typeof lf!.dragging).toBe('boolean');
      // heapUsed 在 happy-dom 下可能不支持 → 必须是 number 或 null，不能抛错
      expect(lf!.heapUsed === null || typeof lf!.heapUsed === 'number').toBe(true);
      rec.stop();
    });

    it('ring buffer 只保留最近 600 帧', () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      sched.tickFrame(0);
      for (let i = 0; i < 700; i++) sched.tickFrame(16);
      const dump = JSON.parse(rec.dump());
      expect(dump.counters.filled).toBe(600);
      expect(dump.recentFrameDt.length).toBe(120);
      rec.stop();
    });

    it('长帧时带上该帧的 mutation / gBC 计数', () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      sched.tickFrame(0);
      sched.tickFrame(16);
      // 这一帧里做 3 次 gBC + 一次 DOM mutation
      document.body.appendChild(document.createElement('span'));
      const el = document.body.firstElementChild as HTMLElement;
      el.getBoundingClientRect();
      el.getBoundingClientRect();
      el.getBoundingClientRect();
      sched.tickFrame(90);

      const events = JSON.parse(rec.dump()).events.map(
        (l: string) => JSON.parse(l) as Record<string, unknown>,
      );
      const lf = events.find((e: Record<string, unknown>) => e.type === 'longFrame');
      expect(lf).toBeDefined();
      expect(lf!.gbc).toBe(3);
      expect(typeof lf!.mutations).toBe('number');
      rec.stop();
    });
  });

  /* ---------------- 拖动 ---------------- */

  describe('拖动统计', () => {
    it('pointermove 按帧合并 —— 同帧多次 move 只记一次', () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      sched.tickFrame(0);
      firePointer('pointerdown');
      // 同一帧里 5 次 move
      for (let i = 0; i < 5; i++) firePointer('pointermove');
      sched.tickFrame(16);
      // 下一帧再 3 次
      for (let i = 0; i < 3; i++) firePointer('pointermove');
      sched.tickFrame(16);
      firePointer('pointerup');
      sched.runTimers(); // 触发收尾

      const events = JSON.parse(rec.dump()).events.map(
        (l: string) => JSON.parse(l) as Record<string, unknown>,
      );
      const drag = events.find((e: Record<string, unknown>) => e.type === 'drag');
      expect(drag).toBeDefined();
      // 2 帧 → moveCount 应该是 2，不是 8
      expect(drag!.moveCount).toBe(2);
      rec.stop();
    });

    it('纯点击（无 move）不写 drag 事件', () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      sched.tickFrame(0);
      firePointer('pointerdown');
      firePointer('pointerup');
      sched.runTimers();
      const events = JSON.parse(rec.dump()).events.map(
        (l: string) => JSON.parse(l) as Record<string, unknown>,
      );
      expect(events.find((e: Record<string, unknown>) => e.type === 'drag')).toBeUndefined();
      rec.stop();
    });

    it('drag 事件带长帧数量与前/中/后分段', () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      sched.tickFrame(0);
      firePointer('pointerdown');
      // 拖动过程中：前段 1 个长帧、中段 1 个、后段 1 个
      for (let i = 0; i < 5; i++) {
        firePointer('pointermove');
        sched.tickFrame(16);
      }
      firePointer('pointermove');
      sched.tickFrame(60); // 前段长帧
      for (let i = 0; i < 10; i++) {
        firePointer('pointermove');
        sched.tickFrame(16);
      }
      firePointer('pointermove');
      sched.tickFrame(60); // 中段长帧
      for (let i = 0; i < 10; i++) {
        firePointer('pointermove');
        sched.tickFrame(16);
      }
      firePointer('pointermove');
      sched.tickFrame(60); // 后段长帧
      firePointer('pointerup');
      sched.runTimers();

      const events = JSON.parse(rec.dump()).events.map(
        (l: string) => JSON.parse(l) as Record<string, unknown>,
      );
      const drag = events.find((e: Record<string, unknown>) => e.type === 'drag');
      expect(drag).toBeDefined();
      expect(drag!.longFrames).toBe(3);
      const seg = drag!.longFrameSegments as { front: number; middle: number; back: number };
      expect(seg.front + seg.middle + seg.back).toBe(3);
      expect(Array.isArray(drag!.longFrameRel)).toBe(true);
      expect((drag!.longFrameRel as number[]).length).toBe(3);
      rec.stop();
    });
  });

  /* ---------------- move 回调 ---------------- */

  describe('onMoveStart / onMoveEnd 打点', () => {
    it('一次拖动内多次回调都被计数并记录时间戳序列', () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      sched.tickFrame(0);
      firePointer('pointerdown');
      const hook = (k: MoveHookKind): void => rec.hook(k);
      hook('moveStart');
      sched.tickFrame(16);
      hook('moveStart'); // React Flow 把一次手势拆成两段
      sched.tickFrame(16);
      firePointer('pointermove');
      hook('moveEnd');
      sched.tickFrame(16);
      hook('moveStart');
      firePointer('pointermove');
      sched.tickFrame(16);
      firePointer('pointerup');
      hook('moveEnd');
      sched.runTimers();

      const events = JSON.parse(rec.dump()).events.map(
        (l: string) => JSON.parse(l) as Record<string, unknown>,
      );
      const drag = events.find((e: Record<string, unknown>) => e.type === 'drag');
      expect(drag).toBeDefined();
      expect(drag!.moveStartCount).toBe(3);
      expect(drag!.moveEndCount).toBe(2);
      expect((drag!.moveStartOffsets as number[]).length).toBe(3);
      expect((drag!.moveEndOffsets as number[]).length).toBe(2);

      const cbEvents = events.filter((e: Record<string, unknown>) => e.type === 'moveCallback');
      expect(cbEvents).toHaveLength(5);
      rec.stop();
    });

    it('拖动外的回调只记总数、不进 drag 统计', () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      sched.tickFrame(0);
      rec.hook('moveStart'); // 滚轮平移，没有 pointerdown
      rec.hook('moveEnd');
      const dump = JSON.parse(rec.dump());
      expect(dump.counters.totalMoveStart).toBe(1);
      expect(dump.counters.totalMoveEnd).toBe(1);
      rec.stop();
    });
  });

  /* ---------------- 落盘 ---------------- */

  describe('落盘', () => {
    it('首次落盘 truncate，之后 append', async () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      sched.tickFrame(0);
      rec.hook('moveStart');
      await flushOnce(sched);
      expect(sink.writeCalls).toBeGreaterThan(0);
      expect(sink.truncateFlags[0]).toBe(true);

      rec.hook('moveStart');
      await flushOnce(sched);
      expect(sink.writeCalls).toBeGreaterThan(1);
      expect(sink.truncateFlags[sink.truncateFlags.length - 1]).toBe(false);
      rec.stop();
    });

    it('落盘内容是合法 JSON Lines', async () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      sched.tickFrame(0);
      sched.tickFrame(60); // 造一个长帧
      await flushOnce(sched);
      // sink 自检事件是落盘后才入队的，要再 flush 一轮才写进文件
      await flushOnce(sched);
      expect(sink.lines.length).toBeGreaterThan(0);

      for (const line of sink.lines) {
        expect(() => JSON.parse(line)).not.toThrow();
      }
      expect(sink.eventsOfType('session').length).toBeGreaterThan(0);
      expect(sink.eventsOfType('longFrame').length).toBeGreaterThan(0);
      rec.stop();
    });

    it('落盘成功后写一条 sink 自检事件', async () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      sched.tickFrame(0);
      await flushOnce(sched); // 首次落盘 + 自检（自检事件入队）
      await flushOnce(sched); // 把自检事件写进文件
      expect(sink.eventsOfType('sink').length).toBeGreaterThan(0);
      const sinkEvt = sink.eventsOfType('sink')[0];
      expect(sinkEvt.ok).toBe(true);
      expect(typeof sinkEvt.bytes).toBe('number');
      rec.stop();
    });

    it('落盘失败只 warn 一次，连续 3 次后停止写盘', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      sink.failNext = 100;
      const rec = createPanRecorder({ sink, scheduler: sched });
      sched.tickFrame(0);

      for (let i = 0; i < 4; i++) {
        rec.hook('moveStart');
        await flushOnce(sched);
      }

      const dump = JSON.parse(rec.dump());
      expect(dump.meta.sinkDisabled).toBe(true);
      expect(dump.meta.flushFailures).toBeGreaterThanOrEqual(3);
      // warn 不刷屏：落盘失败相关的 warn 次数有限
      const sinkWarns = warn.mock.calls.filter((c) => String(c[0]).includes('落盘失败'));
      expect(sinkWarns.length).toBeLessThanOrEqual(2);
      // 停盘后不再写
      const callsAfterDisable = sink.writeCalls;
      rec.hook('moveStart');
      await flushOnce(sched);
      expect(sink.writeCalls).toBe(callsAfterDisable);
      warn.mockRestore();
      rec.stop();
    });

    it('没有待落盘事件时不写盘', async () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      sched.tickFrame(0);
      await flushOnce(sched); // session 事件落盘 + 触发自检
      await flushOnce(sched); // 自检事件落盘
      const before = sink.writeCalls;
      // 再跑几轮 flush 定时器，但不再产生新事件
      for (let i = 0; i < 3; i++) await flushOnce(sched);
      expect(sink.writeCalls).toBe(before);
      rec.stop();
    });
  });

  /* ---------------- 卸载 ---------------- */

  describe('stop() 干净卸载', () => {
    it('还原 Element.prototype.getBoundingClientRect', () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      expect(Element.prototype.getBoundingClientRect).not.toBe(nativeGbc);
      rec.stop();
      expect(Element.prototype.getBoundingClientRect).toBe(nativeGbc);
    });

    it('停掉 rAF 与定时器', () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      expect(sched.pendingFrames).toBe(1);
      expect(sched.pendingTimers).toBeGreaterThan(0);
      rec.stop();
      expect(sched.pendingFrames).toBe(0);
      expect(sched.pendingTimers).toBe(0);
    });

    it('卸载后不再响应指针事件与 hook', () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      sched.tickFrame(0);
      rec.stop();
      firePointer('pointerdown');
      firePointer('pointermove');
      firePointer('pointerup');
      rec.hook('moveStart');
      const dump = JSON.parse(rec.dump());
      expect(dump.counters.totalMoveStart).toBe(0);
      expect(dump.meta.stopped).toBe(true);
    });

    it('stop() 幂等', () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      rec.stop();
      expect(() => rec.stop()).not.toThrow();
    });

    it('包装后的 getBoundingClientRect 仍然返回正确结果', () => {
      const rec = createPanRecorder({ sink, scheduler: sched });
      const el = document.createElement('div');
      document.body.appendChild(el);
      expect(() => el.getBoundingClientRect()).not.toThrow();
      expect(el.getBoundingClientRect()).toBeInstanceOf(Object);
      rec.stop();
    });
  });
});

/* ------------------------------------------------------------------ */
/*  onMoveEnd 迟到补记                                                  */
/* ------------------------------------------------------------------ */

describe('onMoveEnd 落在 pointerup 收尾之后', () => {
  let sched: FakeScheduler;
  let sink: MemorySink;
  let nativeGbc: typeof Element.prototype.getBoundingClientRect;

  beforeEach(() => {
    sched = new FakeScheduler();
    sink = new MemorySink();
    nativeGbc = Element.prototype.getBoundingClientRect;
    document.body.innerHTML = '<div class="react-flow"><div class="react-flow__viewport"></div></div>';
  });

  afterEach(() => {
    Element.prototype.getBoundingClientRect = nativeGbc;
    document.body.innerHTML = '';
  });

  it('迟到的 moveEnd 补记一条 late 事件，且不计入 drag 内的 moveEndCount', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    firePointer('pointerdown');
    rec.hook('moveStart');
    sched.tickFrame(16);
    firePointer('pointermove');
    sched.tickFrame(16);
    firePointer('pointerup');
    sched.runTimers(); // 60ms 后收尾 —— 此时 moveEnd 还没来

    // React Flow 的 onMoveEnd 在收尾之后才到
    sched.tickFrame(16);
    rec.hook('moveEnd');

    const events = JSON.parse(rec.dump()).events.map(
      (l: string) => JSON.parse(l) as Record<string, unknown>,
    );
    const drag = events.find((e: Record<string, unknown>) => e.type === 'drag');
    expect(drag).toBeDefined();
    expect(drag!.moveStartCount).toBe(1);
    // drag 事件里 moveEndCount 是 0（收尾时还没触发）
    expect(drag!.moveEndCount).toBe(0);

    // 但迟到的那一次被补记了
    const late = events.find(
      (e: Record<string, unknown>) => e.type === 'moveCallback' && e.late === true,
    );
    expect(late).toBeDefined();
    expect(late!.kind).toBe('moveEnd');
    expect(typeof late!.offsetFromDragStart).toBe('number');
    rec.stop();
  });

  it('没有 moveStart 的迟到 moveEnd 不补记（不制造噪声）', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    firePointer('pointerdown');
    firePointer('pointermove');
    sched.tickFrame(16);
    firePointer('pointerup');
    sched.runTimers();
    rec.hook('moveEnd');

    const events = JSON.parse(rec.dump()).events.map(
      (l: string) => JSON.parse(l) as Record<string, unknown>,
    );
    expect(events.find((e: Record<string, unknown>) => e.late === true)).toBeUndefined();
    rec.stop();
  });

  it('拖动内已计过 moveEnd 时不重复补记', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    firePointer('pointerdown');
    rec.hook('moveStart');
    firePointer('pointermove');
    sched.tickFrame(16);
    rec.hook('moveEnd'); // 收尾前就到齐了
    firePointer('pointerup');
    sched.runTimers();
    rec.hook('moveEnd'); // 又来一次（不该补记，因为已经计过）

    const events = JSON.parse(rec.dump()).events.map(
      (l: string) => JSON.parse(l) as Record<string, unknown>,
    );
    const drag = events.find((e: Record<string, unknown>) => e.type === 'drag');
    expect(drag!.moveEndCount).toBe(1);
    expect(events.find((e: Record<string, unknown>) => e.late === true)).toBeUndefined();
    rec.stop();
  });
});

/* ------------------------------------------------------------------ */
/*  探针 1：longtask 二分 —— 主线程忙 vs 主线程空闲但 rAF 停摆          */
/* ------------------------------------------------------------------ */

describe('longtask 二分探针', () => {
  let sched: FakeScheduler;
  let sink: MemorySink;
  let nativeGbc: typeof Element.prototype.getBoundingClientRect;
  let observerStash: { restore(): void };

  beforeEach(() => {
    sched = new FakeScheduler();
    sink = new MemorySink();
    nativeGbc = Element.prototype.getBoundingClientRect;
    observerStash = stashObserver();
    document.body.innerHTML = '<div class="react-flow"><div class="react-flow__viewport"></div></div>';
  });

  afterEach(() => {
    Element.prototype.getBoundingClientRect = nativeGbc;
    observerStash.restore();
    document.body.innerHTML = '';
  });

  /** 装上假观察器并返回它（拿到 push / observeArgs）。 */
  function installFakeObserver(): FakePerformanceObserver {
    const created: FakePerformanceObserver[] = [];
    const Ctor = function (
      this: FakePerformanceObserver,
      cb: (list: { getEntries(): FakeLongTask[] }) => void,
    ): void {
      const inst = new FakePerformanceObserver(cb);
      created.push(inst);
      return inst as unknown as void;
    } as unknown as typeof FakePerformanceObserver;
    // 保留静态能力声明 —— isLongTaskSupported() 读它
    Object.defineProperty(Ctor, 'supportedEntryTypes', {
      value: ['longtask'],
      configurable: true,
    });
    // 走 Record 赋值，绕开 lib.dom 里 PerformanceObserver 构造签名的兼容检查
    (globalThis as unknown as Record<string, unknown>).PerformanceObserver = Ctor;
    return new Proxy({} as FakePerformanceObserver, {
      get(_t, prop): unknown {
        return (created[0] as unknown as Record<string | symbol, unknown>)[prop];
      },
    });
  }

  it('环境支持 longtask 且冻结窗口内有 longtask → 记录聚合值，mainThreadIdle = false', () => {
    const obs = installFakeObserver();
    const rec = createPanRecorder({ sink, scheduler: sched });

    // 观察器已用 entryTypes 订阅
    expect(obs.observeArgs.length).toBe(1);
    expect(obs.observeArgs[0].entryTypes).toEqual(['longtask']);

    sched.tickFrame(0); // 首帧
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    // now = 1000 + 0 + 160 = 1160；下一个长帧窗口是 [1160, 1160+400]
    obs.push([
      { startTime: 1200, duration: 120, blockingDuration: 100 },
      { startTime: 1340, duration: 60, blockingDuration: 40 },
    ]);
    sched.tickFrame(400);

    const lf = dumpEvents(rec).find((e) => e.type === 'longFrame');
    expect(lf).toBeDefined();
    expect(lf!.dt).toBe(400);
    expect(lf!.longtaskCount).toBe(2);
    expect(lf!.longtaskMax).toBe(120);
    expect(lf!.longtaskTotal).toBe(180);
    expect(lf!.longtaskBlock).toBe(140);
    // 窗口里有 longtask → 主线程是忙的，不是「rAF 停摆」
    expect(lf!.mainThreadIdle).toBe(false);
    rec.stop();
  });

  it('环境支持 longtask 但冻结窗口内没有 longtask 且 dt > 100ms → mainThreadIdle = true', () => {
    const obs = installFakeObserver();
    const rec = createPanRecorder({ sink, scheduler: sched });

    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    // 故意不 push 任何条目 —— 主线程这段时间完全空闲
    sched.tickFrame(667); // 复现真实数据里的 667ms 冻结

    const lf = dumpEvents(rec).find((e) => e.type === 'longFrame');
    expect(lf).toBeDefined();
    expect(lf!.dt).toBe(667);
    expect(lf!.longtaskCount).toBe(0);
    expect(lf!.longtaskMax).toBe(0);
    expect(lf!.longtaskTotal).toBe(0);
    // 零 longtask + 半秒级 dt = 阻塞点在合成器 / GPU / 进程外，不是我们的代码
    expect(lf!.mainThreadIdle).toBe(true);
    rec.stop();
  });

  it('dt 不足 100ms 时即使零 longtask 也不下 mainThreadIdle 结论', () => {
    const obs = installFakeObserver();
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    void obs;
    sched.tickFrame(60); // > 33ms 是长帧，但 < 100ms 不足以判定空闲

    const lf = dumpEvents(rec).find((e) => e.type === 'longFrame');
    expect(lf!.dt).toBe(60);
    expect(lf!.longtaskCount).toBe(0);
    expect(lf!.mainThreadIdle).toBe(false);
    rec.stop();
  });

  it('环境不支持 longtask → 字段全部为 null，session 记 longtaskSupported: false', () => {
    // 还原成 happy-dom 原生 PerformanceObserver（supportedEntryTypes 不含 longtask）
    observerStash.restore();
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    sched.tickFrame(500);

    const events = dumpEvents(rec);
    const session = events.find((e) => e.type === 'session' && e.reason === 'install');
    expect(session).toBeDefined();
    expect(session!.longtaskSupported).toBe(false);

    const lf = events.find((e) => e.type === 'longFrame');
    expect(lf).toBeDefined();
    expect(lf!.longtaskCount).toBeNull();
    expect(lf!.longtaskMax).toBeNull();
    expect(lf!.longtaskTotal).toBeNull();
    expect(lf!.longtaskBlock).toBeNull();
    // 观察不到 longtask 就不能声称主线程空闲
    expect(lf!.mainThreadIdle).toBe(false);
    rec.stop();
  });

  it('session 事件在支持时记 longtaskSupported: true', () => {
    installFakeObserver();
    const rec = createPanRecorder({ sink, scheduler: sched });
    const session = dumpEvents(rec).find((e) => e.type === 'session' && e.reason === 'install');
    expect(session!.longtaskSupported).toBe(true);
    rec.stop();
  });

  it('Safari 缺 blockingDuration → longtaskBlock 为 null，不抛错', () => {
    const obs = installFakeObserver();
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    // 条目不带 blockingDuration 字段（模拟 Safari 实现）
    obs.push([{ startTime: 1170, duration: 90 }]);
    sched.tickFrame(300);

    const lf = dumpEvents(rec).find((e) => e.type === 'longFrame');
    expect(lf!.longtaskCount).toBe(1);
    expect(lf!.longtaskTotal).toBe(90);
    expect(lf!.longtaskBlock).toBeNull();
    expect(lf!.mainThreadIdle).toBe(false);
    rec.stop();
  });

  it('与当前帧窗口不重叠的 longtask 不计入', () => {
    const obs = installFakeObserver();
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    // now = 1160，窗口 [1160, 1360]；这条长任务完全落在窗口之前
    obs.push([{ startTime: 900, duration: 50, blockingDuration: 30 }]);
    sched.tickFrame(200);

    const lf = dumpEvents(rec).find((e) => e.type === 'longFrame');
    expect(lf!.longtaskCount).toBe(0);
    expect(lf!.mainThreadIdle).toBe(true);
    rec.stop();
  });

  it('stop() 断开 longtask 观察器', () => {
    const obs = installFakeObserver();
    const rec = createPanRecorder({ sink, scheduler: sched });
    expect(obs.disconnected).toBe(false);
    rec.stop();
    expect(obs.disconnected).toBe(true);
  });
});

/* ------------------------------------------------------------------ */
/*  探针 2 / 3 / 4：输入事件计数、焦点可见性、样式表变化                */
/* ------------------------------------------------------------------ */

describe('冻结窗口输入事件与窗口状态探针', () => {
  let sched: FakeScheduler;
  let sink: MemorySink;
  let nativeGbc: typeof Element.prototype.getBoundingClientRect;

  beforeEach(() => {
    sched = new FakeScheduler();
    sink = new MemorySink();
    nativeGbc = Element.prototype.getBoundingClientRect;
    document.body.innerHTML = '<div class="react-flow"><div class="react-flow__viewport"></div></div>';
  });

  afterEach(() => {
    Element.prototype.getBoundingClientRect = nativeGbc;
    document.body.innerHTML = '';
  });

  it('长帧事件带 eventsInFrame，且统计的是该帧窗口内的事件', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    // 冻结窗口开始
    firePointer('pointerdown');
    for (let i = 0; i < 4; i++) firePointer('pointermove');
    window.dispatchEvent(new Event('wheel', { bubbles: true }));
    sched.tickFrame(400);

    const lf = dumpEvents(rec).find((e) => e.type === 'longFrame');
    expect(lf).toBeDefined();
    const ev = lf!.eventsInFrame as Record<string, number>;
    expect(ev.pointerdown).toBe(1);
    expect(ev.pointermove).toBe(4);
    expect(ev.wheel).toBe(1);
    expect(ev.pointerup).toBe(0);
    rec.stop();
  });

  it('长帧读取后计数器归零 —— 下一个长帧只统计自己窗口内的事件', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    for (let i = 0; i < 3; i++) firePointer('pointermove');
    sched.tickFrame(100); // 第一个长帧，吃掉这 3 个 move

    const first = dumpEvents(rec).find((e) => e.type === 'longFrame');
    expect((first!.eventsInFrame as Record<string, number>).pointermove).toBe(3);

    // 第二个长帧窗口内一个事件都不发
    sched.tickFrame(100);
    const all = dumpEvents(rec).filter((e) => e.type === 'longFrame');
    expect(all.length).toBe(2);
    expect((all[1].eventsInFrame as Record<string, number>).pointermove).toBe(0);
    rec.stop();
  });

  it('pointermove 在拖动外也计数 —— 证明事件循环活着', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    // 没有 pointerdown，直接 move
    for (let i = 0; i < 5; i++) firePointer('pointermove');
    sched.tickFrame(200);

    const lf = dumpEvents(rec).find((e) => e.type === 'longFrame');
    expect((lf!.eventsInFrame as Record<string, number>).pointermove).toBe(5);
    // 拖动统计不受影响 —— 没有 pointerdown 就不会产生 drag 事件
    expect(dumpEvents(rec).find((e) => e.type === 'drag')).toBeUndefined();
    rec.stop();
  });

  it('pointerup 计入 eventsInFrame', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    firePointer('pointerdown');
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    firePointer('pointermove');
    firePointer('pointerup');
    sched.tickFrame(300);

    const lf = dumpEvents(rec).find((e) => e.type === 'longFrame');
    expect((lf!.eventsInFrame as Record<string, number>).pointerup).toBe(1);
    rec.stop();
  });

  it('长帧事件带 docFocus / visibility / winSize / dprNow', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    sched.tickFrame(400);

    const lf = dumpEvents(rec).find((e) => e.type === 'longFrame');
    expect(typeof lf!.docFocus).toBe('boolean');
    expect(typeof lf!.visibility).toBe('string');
    const win = lf!.winSize as { w: number; h: number };
    expect(typeof win.w).toBe('number');
    expect(typeof win.h).toBe('number');
    expect(typeof lf!.dprNow).toBe('number');
    // 与 session 里的 dpr 对齐（未发生缩放 / 屏幕切换）
    const session = dumpEvents(rec).find((e) => e.type === 'session' && e.reason === 'install');
    expect(lf!.dprNow).toBe(session!.dpr);
    rec.stop();
  });

  it('长帧事件带 styleSheets，且两次长帧之间变化时 styleSheetsDelta 有值', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    sched.tickFrame(100);

    const first = dumpEvents(rec).find((e) => e.type === 'longFrame');
    expect(typeof first!.styleSheets).toBe('number');
    // 首次长帧没有基线可比
    expect(first!.styleSheetsDelta).toBeNull();

    // 第二个长帧前插入一个 <style>
    const styleEl = document.createElement('style');
    styleEl.textContent = '.probe { color: red; }';
    document.head.appendChild(styleEl);
    sched.tickFrame(100);

    const all = dumpEvents(rec).filter((e) => e.type === 'longFrame');
    expect(all.length).toBe(2);
    expect(all[1].styleSheetsDelta).toBe(
      (all[1].styleSheets as number) - (all[0].styleSheets as number),
    );
    expect(all[1].styleSheetsDelta).toBeGreaterThan(0);
    document.head.removeChild(styleEl);
    rec.stop();
  });

  it('新增字段不破坏现有 schema —— 老字段一个不少', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    sched.tickFrame(80);

    const lf = dumpEvents(rec).find((e) => e.type === 'longFrame');
    for (const key of [
      'type', 'ts', 'wall', 'dt', 'prev20', 'prev20Mean', 'prev20Max',
      'older10Mean', 'newer10Mean', 'shape', 'domNodes', 'heapUsed',
      'rfPanning', 'dragging', 'dragId', 'mutations', 'gbc',
      'moveStartTotal', 'moveEndTotal',
    ]) {
      expect(lf).toHaveProperty(key);
    }
    rec.stop();
  });
  it('正常帧不产生 longFrame 事件 —— 探针不进入每帧路径', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 60; i++) sched.tickFrame(16.7);
    expect(dumpEvents(rec).filter((e) => e.type === 'longFrame')).toHaveLength(0);
    rec.stop();
  });
});

/* ------------------------------------------------------------------ */
/*  探针 1 兜底：事件循环心跳 —— WKWebView 没有 longtask 时的二分手段     */
/* ------------------------------------------------------------------ */

describe('事件循环心跳兜底二分（longtask 不可用时）', () => {
  let sched: FakeScheduler;
  let sink: MemorySink;
  let nativeGbc: typeof Element.prototype.getBoundingClientRect;
  let observerStash: { restore(): void };

  beforeEach(() => {
    sched = new FakeScheduler();
    sink = new MemorySink();
    nativeGbc = Element.prototype.getBoundingClientRect;
    // 强制走「不支持 longtask」分支 —— 这就是真实 WKWebView 的情况
    observerStash = stashObserver();
    const g = globalThis as unknown as Record<string, unknown>;
    g.PerformanceObserver = { supportedEntryTypes: ['paint', 'resource'] };
    document.body.innerHTML = '<div class="react-flow"><div class="react-flow__viewport"></div></div>';
  });

  afterEach(() => {
    Element.prototype.getBoundingClientRect = nativeGbc;
    observerStash.restore();
    document.body.innerHTML = '';
  });

  /** 只跑心跳定时器（不触发 flush / attach 续期），让心跳攒够次数。 */
  function pumpHeartbeats(times: number): void {
    sched.pumpByInterval(50, times);
  }

  it('session 记 longtaskSupported: false 且带 heartbeatIntervalMs', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    const session = dumpEvents(rec).find((e) => e.type === 'session' && e.reason === 'install');
    expect(session!.longtaskSupported).toBe(false);
    expect(session!.heartbeatIntervalMs).toBe(50);
    rec.stop();
  });

  it('长帧事件带 heartbeatBeats / heartbeatMaxGap / heartbeatSpanMs', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    pumpHeartbeats(4);
    sched.tickFrame(400);

    const lf = dumpEvents(rec).find((e) => e.type === 'longFrame');
    expect(lf).toBeDefined();
    expect(typeof lf!.heartbeatBeats).toBe('number');
    expect(typeof lf!.heartbeatMaxGap).toBe('number');
    expect(typeof lf!.heartbeatSpanMs).toBe('number');
    // longtask 不支持 → 字段仍为 null
    expect(lf!.longtaskCount).toBeNull();
    rec.stop();
  });

  it('心跳正常跳满窗口而 rAF 停摆 → mainThreadIdle = true，证据来源 heartbeat', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    // 窗口内攒够心跳（dt=400ms / 50ms ≈ 8 跳）
    pumpHeartbeats(8);
    sched.tickFrame(400);

    const lf = dumpEvents(rec).find((e) => e.type === 'longFrame');
    expect(lf!.dt).toBe(400);
    expect(lf!.heartbeatBeats).toBeGreaterThan(0);
    // 事件循环活着但没人派 rAF → 阻塞在合成器 / GPU / 进程外
    expect(lf!.mainThreadIdle).toBe(true);
    expect(lf!.idleEvidence).toBe('heartbeat');
    rec.stop();
  });

  it('心跳一个都没跳 → 无从判断主线程状态，mainThreadIdle = false', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    // 窗口内完全不泵心跳 —— 相当于主线程整条被挂起，我们一无所知
    sched.tickFrame(400);

    const lf = dumpEvents(rec).find((e) => e.type === 'longFrame');
    expect(lf!.heartbeatBeats).toBe(0);
    expect(lf!.mainThreadIdle).toBe(false);
    expect(lf!.idleEvidence).toBeNull();
    rec.stop();
  });

  it('dt 不足 100ms 时心跳再健康也不下 mainThreadIdle 结论', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    pumpHeartbeats(4);
    sched.tickFrame(60);

    const lf = dumpEvents(rec).find((e) => e.type === 'longFrame');
    expect(lf!.dt).toBe(60);
    expect(lf!.mainThreadIdle).toBe(false);
    expect(lf!.idleEvidence).toBeNull();
    rec.stop();
  });

  it('心跳读数在长帧后归零 —— 每个长帧窗口独立统计', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    sched.tickFrame(0);
    for (let i = 0; i < 10; i++) sched.tickFrame(16);
    pumpHeartbeats(6);
    sched.tickFrame(400);
    const first = dumpEvents(rec).filter((e) => e.type === 'longFrame')[0];
    expect(first.heartbeatBeats).toBe(6);

    // 第二个长帧窗口内一个心跳都不泵
    sched.tickFrame(400);
    const all = dumpEvents(rec).filter((e) => e.type === 'longFrame');
    expect(all.length).toBe(2);
    expect(all[1].heartbeatBeats).toBe(0);
    expect(all[1].mainThreadIdle).toBe(false);
    rec.stop();
  });

  it('stop() 停掉心跳定时器', () => {
    const rec = createPanRecorder({ sink, scheduler: sched });
    rec.stop();
    // 心跳、flush、attach 三个定时器全部清掉
    expect(sched.pendingTimers).toBe(0);
  });
});
