import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'happy-dom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // mock 跨文件污染会让 hook 测试变得 flaky — 强制串行
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    fileParallelism: false,
    // hooks 内部用 console.warn — 静默避免测试输出污染
    onConsoleLog: () => false,
    // 把跨包动态 import 的模块纳入 vite 处理 — 允许 vi.mock 拦截
    // (export-core 内部 await import('@tauri-apps/plugin-fs') 走 pnpm 真实路径，
    // 不 inline 就绕过 vi.mock)
    server: {
      deps: {
        inline: [
          /^@tauri-apps\//,
          /^@tongqu\//,
        ],
      },
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary', 'lcov'],
      reportsDirectory: './coverage',
      // 覆盖 src/hooks (核心业务逻辑) + src/lib
      // packages/* 不在此报告 — 它们通过 alias 加载，v8 provider 不把
      // workspace 外的文件计入。packages 覆盖率由各自测试套件报告。
      include: [
        'src/hooks/**',
        'src/lib/**',
      ],
      // 排除类型定义 / 测试文件 / 入口
      exclude: [
        '**/*.test.ts',
        '**/*.test.tsx',
        '**/*.d.ts',
      ],
      // 阈值（当前覆盖 98%+ / 88%+ branches）
      thresholds: {
        lines: 90,
        functions: 90,
        branches: 85,
        statements: 90,
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@tongqu/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
      '@tongqu/shared/*': path.resolve(__dirname, '../../packages/shared/src/*'),
      '@tongqu/ui': path.resolve(__dirname, '../../packages/ui/src/index.ts'),
      '@tongqu/ui/*': path.resolve(__dirname, '../../packages/ui/src/*'),
      '@tongqu/workflow-core': path.resolve(__dirname, '../../packages/workflow-core/src/index.ts'),
      '@tongqu/workflow-core/*': path.resolve(__dirname, '../../packages/workflow-core/src/*'),
      '@tongqu/workflow-ui': path.resolve(__dirname, '../../packages/workflow-ui/src/index.ts'),
      '@tongqu/workflow-ui/*': path.resolve(__dirname, '../../packages/workflow-ui/src/*'),
      '@tongqu/gis-core': path.resolve(__dirname, '../../packages/gis-core/src/index.ts'),
      '@tongqu/gis-core/*': path.resolve(__dirname, '../../packages/gis-core/src/*'),
      '@tongqu/data-core': path.resolve(__dirname, '../../packages/data-core/src/index.ts'),
      '@tongqu/data-core/*': path.resolve(__dirname, '../../packages/data-core/src/*'),
      '@tongqu/ai-core': path.resolve(__dirname, '../../packages/ai-core/src/index.ts'),
      '@tongqu/ai-core/*': path.resolve(__dirname, '../../packages/ai-core/src/*'),
      '@tongqu/asset-core': path.resolve(__dirname, '../../packages/asset-core/src/index.ts'),
      '@tongqu/asset-core/*': path.resolve(__dirname, '../../packages/asset-core/src/*'),
      '@tongqu/export-core': path.resolve(__dirname, '../../packages/export-core/src/index.ts'),
      '@tongqu/export-core/*': path.resolve(__dirname, '../../packages/export-core/src/*'),
    },
  },
});