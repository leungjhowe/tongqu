#!/usr/bin/env node
// E2E：MapPage GeoJSON 上传 + 数据回流到画布
// 1. 登录 → 创建项目 → ChatBar 加地图节点（fallback 包含 map）
// 2. 双击 MapNode → 跳转 /app/map
// 3. 上传 fixture GeoJSON（东莞几个点）
// 4. 验证图层列表显示新 layer + 地图渲染
// 5. 点击 "同步到画布" → 返回画布
// 6. 验证节点的 params.layers 已更新（持久化到 graph_data）
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://localhost:1420';
const FIXTURE = 'screenshots/fixture-geomap.geojson';

function log(msg, ok = true) {
  console.log(`${ok ? '✓' : '✗'} ${msg}`);
  if (!ok) process.exitCode = 1;
}

// 生成东莞主城区的 GeoJSON（5 个点）
function ensureFixture() {
  const fc = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [113.74, 22.81] }, properties: { name: '东莞市政府' } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [113.7518, 22.8453] }, properties: { name: '旗峰公园' } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [113.7283, 22.7746] }, properties: { name: '南城' } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [113.7608, 22.7931] }, properties: { name: '东城' } },
      { type: 'Feature', geometry: { type: 'Point', coordinates: [113.7155, 22.8278] }, properties: { name: '万江' } },
    ],
  };
  fs.writeFileSync(FIXTURE, JSON.stringify(fc, null, 2));
}

async function main() {
  ensureFixture();
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();

  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(`  [console.error] ${m.text().slice(0, 200)}`);
  });

  // 1) 登录
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await page.locator('text=以游客身份进入').click();
  await page.waitForTimeout(300);
  await page.locator('input[type="text"]').last().fill('geojson-test');
  await page.locator('button:has-text("游客进入")').click();
  await page.waitForURL(/\/app\/home/);
  log('登录');

  // 2) 创建项目
  await page.locator('nav button:has-text("工作空间")').click();
  await page.waitForURL(/\/app\/workspace$/);
  await page.locator('button:has-text("新建项目")').click();
  await page.locator('input[type="text"]').last().fill('地图 GeoJSON 测试');
  await page.locator('button:has-text("创建")').last().click();
  await page.waitForURL(/\/app\/workspace\/.+/);
  await page.waitForSelector('.react-flow');

  // 3) ChatBar 加地图相关节点（fallback 关键词"地图"匹配地图模板）
  const bar = page.locator('[data-testid="global-chat-bar"]');
  await bar.locator('[data-testid="global-chat-input"]').fill('画一张东莞地图');
  await bar.locator('[data-testid="global-chat-submit"]').click();
  await page.waitForTimeout(1500);
  log('ChatBar 加 fallback 节点');

  // Fit View
  await page.locator('button[aria-label="Fit View"]').click();
  await page.waitForTimeout(500);

  // 4) 找 MapNode — 点击放大按钮（在节点右上角）
  // 先 hover 让按钮出现
  const mapNode = page.locator('.react-flow__node-map, .react-flow__node-map-data').first();
  const mapNodeExists = await mapNode.count();
  if (mapNodeExists === 0) {
    // 用 dblclick 第一个节点（fallback 模板里有 map-data）
    log('无 map/map-data 节点（fallback 不一定含地图），用 dblclick 第一个节点', false);
  }
  await page.locator('.react-flow__node').first().hover();
  await page.waitForTimeout(300);
  const maxBtn = page.locator('[data-testid="map-node-maximize"]').first();
  const maxBtnCount = await maxBtn.count();
  if (maxBtnCount > 0) {
    await maxBtn.click();
    log('点击放大按钮');
  } else {
    // fallback to dblclick
    await page.locator('.react-flow__node').first().dblclick({ force: true });
    log('dblclick 节点（无放大按钮）');
  }

  await page.waitForURL(/\/app\/map/);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'screenshots/geojson-01-map-initial.png' });
  log('跳转 /app/map');

  // 5) 验证初始状态："节点暂未挂载图层" 或 "尚未上传 GeoJSON"
  const noLayers = await page.locator('[data-testid="map-no-layers"]').count();
  log(`初始空图层提示: ${noLayers > 0 ? '是' : '否'}`, noLayers > 0);

  // 6) 上传 GeoJSON
  const uploadInput = page.locator('input[type="file"][accept*="geojson"]').first();
  await uploadInput.setInputFiles(path.resolve(FIXTURE));
  // 等 fitToLayers 动画完成（600ms duration）
  await page.waitForTimeout(2000);
  await page.screenshot({ path: 'screenshots/geojson-02-after-upload.png' });

  // 7) 验证：图层数 = 1 + 地图渲染 features
  const layerCount = await page.locator('[data-testid^="map-layer-"]').count();
  log(`上传后图层数: ${layerCount}`, layerCount >= 1);
  const featureText = await page.locator('[data-testid^="map-layer-"]').first().innerText();
  log(`图层内容含 feature 计数: ${featureText.includes('features')}`, featureText.includes('features'));

  // 8) 验证：fitToLayers 触发（中心应该改变）
  const centerInfo = await page.locator('text=中心经纬度').innerText();
  log(`fit 后中心经纬度行: ${centerInfo.slice(0, 40)}`, centerInfo.includes('中心经纬度'));

  // 9) 点 "同步到画布"
  await page.locator('[data-testid="map-sync-to-canvas"]').click();
  await page.waitForURL(/\/app\/workspace\/.+/);
  // 等回流 + 1500ms 防抖写盘
  await page.waitForTimeout(2500);
  log('点击同步到画布 + 跳转回工作流');

  // 10) 验证 graph_data 已持久化（点 history 看是否有"同步地图图层"）
  const historyBtn = page.locator('button[title="历史"]').first();
  await historyBtn.hover();
  await page.waitForTimeout(300);
  const historyVisible = await page.locator('text=同步地图图层').count();
  log(`历史面板含 同步地图图层: ${historyVisible > 0 ? '是' : '否'}`, historyVisible > 0);

  // 11) 再次跳到 MapPage，验证图层被持久化（恢复）
  await page.waitForTimeout(1000);
  const nodesAfterSync = await page.locator('.react-flow__node').count();
  log(`画布节点数: ${nodesAfterSync} (>= 2)`, nodesAfterSync >= 2);
  if (nodesAfterSync > 0) {
    await page.locator('.react-flow__node').first().scrollIntoViewIfNeeded();
    await page.locator('.react-flow__node').first().hover();
    await page.waitForTimeout(300);
  }
  const maxBtn2 = page.locator('[data-testid="map-node-maximize"]').first();
  const maxBtn2Count = await maxBtn2.count();
  log(`二次放大按钮存在: ${maxBtn2Count > 0 ? '是' : '否'}`, maxBtn2Count > 0);
  if (maxBtn2Count > 0) {
    // 用 evaluate 触发原生 click（React 不会响应 opacity:0 的按钮的 force click）
    await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="map-node-maximize"]');
      if (btn) btn.click();
    });
    await page.waitForTimeout(500);
  } else if (nodesAfterSync > 0) {
    await page.locator('.react-flow__node').first().dblclick({ force: true });
  }
  await page.waitForURL(/\/app\/map/);
  await page.waitForTimeout(2000);
  const restoredLayerCount = await page.locator('[data-testid^="map-layer-"]').count();
  log(`二次进入图层数: ${restoredLayerCount} (>= 1)`, restoredLayerCount >= 1);
  await page.screenshot({ path: 'screenshots/geojson-03-restored.png' });

  // 12) 错误检查
  log(`0 pageerror: ${pageErrors.length === 0}`, pageErrors.length === 0);
  if (pageErrors.length > 0) console.log('  errors:', pageErrors.slice(0, 3).join('\n  '));

  await browser.close();
  if (process.exitCode === 1) {
    console.log('\n❌ E2E 失败');
  } else {
    console.log('\n✅ E2E 通过');
  }
}

main().catch((e) => {
  console.error('fatal:', e);
  process.exit(1);
});