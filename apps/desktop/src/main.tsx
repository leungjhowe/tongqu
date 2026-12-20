import "virtual:uno.css";
import "@tongqu/ui/styles";

import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { applySavedTheme } from "./hooks/useTheme";
import { dbReady } from "./db-bootstrap";
import { installPanRecorder } from "./lib/panRecorder";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { setRelayChatTransport } from "@tongqu/ai-core";

if (isTauri()) {
  setRelayChatTransport(async ({ endpoint, apiKey, body, signal }) => {
    if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError');
    const response = await invoke<{ status: number; body: string }>('request_relay_chat', {
      endpoint,
      apiKey,
      requestBody: body,
    });
    if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError');
    return response;
  });
} else if (typeof window !== 'undefined' && window.location.port === '1420') {
  // Browser dev shell uses the Vite server as the same-origin bridge. The
  // packaged desktop build never enters this branch and uses Rust above.
  setRelayChatTransport(async ({ endpoint, apiKey, body, signal }) => {
    const proxy = new URL('/__relay_chat', window.location.origin);
    proxy.searchParams.set('target', endpoint);
    const response = await fetch(proxy, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey.trim() ? { Authorization: `Bearer ${apiKey.trim()}` } : {}),
      },
      body: JSON.stringify(body),
      signal,
    });
    return { status: response.status, body: await response.text() };
  });
}

applySavedTheme();

// 常驻 pan 性能记录器 —— 仅 Tauri 运行时 + dev 构建生效，
// 纯浏览器 / 生产构建下是 no-op（window.__panRecorder 保持 undefined）。
installPanRecorder();

void dbReady
  .then(() => {
    ReactDOM.createRoot(document.getElementById("root")!).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    );
  })
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error('[bootstrap] DB init failed:', err);
    // 即使 DB 初始化失败也让 React 挂载，Login 页仍可渲染
    ReactDOM.createRoot(document.getElementById("root")!).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    );
  });
