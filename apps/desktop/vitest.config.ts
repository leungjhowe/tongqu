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