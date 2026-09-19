import type { WorkflowNode } from '../types';

/**
 * 执行 sensor 节点。
 * sensor 节点是 IoT 模拟数据源：根据 params.scenario 返回模拟时序。
 *
 * 支持的场景（params.scenario）：
 * - 'temperature': 温度（°C），20±5
 * - 'humidity': 湿度（%），50±15
 * - 'traffic': 交通流量（辆/分钟），100±40
 * - 'default': 任意数值 50±20
 *
 * 参数：
 * - count: 数据点数量（默认 10）
 * - intervalMs: 数据点间隔（毫秒，默认 1000）
 * - seed: 随机种子（默认 node.id，用于确定性结果）
 */
export async function executeSensorNode(
  node: WorkflowNode,
  _inputs: Record<string, unknown>,
): Promise<{ series: Array<{ t: number; v: number }>; unit: string }> {
  const scenario = (node.params.scenario as string) ?? 'default';
  const count = Math.min(Math.max(Number(node.params.count ?? 10), 1), 1000);
  const intervalMs = Math.max(Number(node.params.intervalMs ?? 1000), 1);

  const profiles: Record<string, { base: number; amplitude: number; unit: string }> = {
    temperature: { base: 20, amplitude: 5, unit: '°C' },
    humidity: { base: 50, amplitude: 15, unit: '%' },
    traffic: { base: 100, amplitude: 40, unit: 'veh/min' },
    default: { base: 50, amplitude: 20, unit: '' },
  };
  const profile = profiles[scenario] ?? profiles.default;

  // 用 node.id + 索引做 hash，确保同节点跑两次结果一致（deterministic）
  const seed = hashCode(String(node.id));
  const startT = Date.now();
  const series: Array<{ t: number; v: number }> = [];
  for (let i = 0; i < count; i++) {
    // 简单 hash → -1..1 的伪随机
    const r = ((Math.sin((seed + i) * 9973.7) + 1) % 2) - 1; // [-1, 1]
    series.push({
      t: startT + i * intervalMs,
      v: round2(profile.base + r * profile.amplitude),
    });
  }
  return { series, unit: profile.unit };
}

function hashCode(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}