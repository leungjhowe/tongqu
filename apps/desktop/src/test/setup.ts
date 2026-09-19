// Vitest global setup — happy-dom + React testing-library 自动化清理

import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// 每个 test 后卸载 React 树，避免跨测试的 state 泄漏
afterEach(() => {
  cleanup();
  // 重置所有 vi.fn mock，避免跨测试的 call history 污染
  vi.clearAllMocks();
});