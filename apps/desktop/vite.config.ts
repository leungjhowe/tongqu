import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import UnoCSS from "unocss/vite";
import path from "node:path";
import http from "node:http";
import https from "node:https";

// Tauri-recommended Vite configuration
// https://v2.tauri.app/start/frontend/vite/

// Resolve a workspace package's source root on disk. Mirrors the
// `@tongqu/*` paths in tsconfig.base.json so Vite and tsc agree at
// both type-check and bundle time.
//
// Vite aliases are pure prefix-replacement — there's no "exact match"
// mode. To support both `@tongqu/ui` (root entry) and `@tongqu/ui/styles`
// (SCSS subpath) we use a regex alias for the /styles subpath and a
// simple prefix alias for everything else.
const pkgRoot = (name: string) =>
  path.resolve(__dirname, `../../packages/${name}/src`);

const uiStylesAbs = path.resolve(
  __dirname,
  "../../packages/ui/src/styles/globals.scss",
);

const relayProxyPlugin = (): Plugin => ({
  name: "tps-relay-model-proxy",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
      if (pathname !== "/__relay_models" && pathname !== "/__relay_chat" && pathname !== "/__geo_boundary") {
        if (pathname !== "/__relay_chat") {
          next();
          return;
        }
      }
      const isModelsRequest = pathname === "/__relay_models";
      const isGeoBoundaryRequest = pathname === "/__geo_boundary";
      const expectedMethod = isModelsRequest || isGeoBoundaryRequest ? "GET" : "POST";
      if (req.method !== expectedMethod) {
        res.statusCode = 405;
        res.end("Method not allowed");
        return;
      }
      const requestUrl = new URL(req.url ?? "/", "http://localhost");
      const targetValue = requestUrl.searchParams.get("target");
      if (!targetValue) {
        res.statusCode = 400;
        res.end("Missing relay target");
        return;
      }

      let target: URL;
      try {
        target = new URL(targetValue);
      } catch {
        res.statusCode = 400;
        res.end("Invalid relay target");
        return;
      }
      if (target.protocol !== "http:" && target.protocol !== "https:") {
        res.statusCode = 400;
        res.end("Unsupported relay protocol");
        return;
      }

      const transport = target.protocol === "https:" ? https : http;
      const upstream = transport.request(target, {
        method: isModelsRequest ? "GET" : "POST",
        headers: {
          ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}),
          accept: "application/json",
          ...(isModelsRequest ? {} : { "content-type": "application/json" }),
        },
        timeout: isModelsRequest || isGeoBoundaryRequest ? 15_000 : 120_000,
      }, (upstreamResponse) => {
        res.statusCode = upstreamResponse.statusCode ?? 502;
        if (upstreamResponse.headers["content-type"]) {
          res.setHeader("content-type", upstreamResponse.headers["content-type"]);
        }
        upstreamResponse.pipe(res);
      });

      upstream.on("timeout", () => upstream.destroy(new Error("Relay request timed out")));
      upstream.on("error", () => {
        if (!res.headersSent) res.statusCode = 502;
        res.end("Unable to reach relay");
      });
      if (isModelsRequest || isGeoBoundaryRequest) {
        upstream.end();
      } else {
        req.pipe(upstream);
      }
    });
  },
});

export default defineConfig({
  plugins: [relayProxyPlugin(), react(), UnoCSS()],
  css: {
    preprocessorOptions: {
      scss: { api: "modern-compiler" } as any,
    },
  },
  resolve: {
    alias: [
      // @tongqu/ui/styles → /packages/ui/src/styles/globals.scss (must come
      // before the broader @tongqu/ui prefix alias so it matches first).
      {
        find: /^@tongqu\/ui\/styles$/,
        replacement: uiStylesAbs,
      },

      // Simple prefix aliases for the other workspace packages. We use
      // exact-match entries (no wildcard) since the apps only import
      // the package root, not arbitrary subpaths.
      { find: "@", replacement: path.resolve(__dirname, "./src") },
      {
        find: /^@tongqu\/shared\/(.*)$/,
        replacement: `${pkgRoot("shared")}/$1`,
      },
      { find: "@tongqu/shared", replacement: pkgRoot("shared") },
      { find: "@tongqu/ui", replacement: pkgRoot("ui") },
      { find: "@tongqu/workflow-core", replacement: pkgRoot("workflow-core") },
      { find: "@tongqu/workflow-ui", replacement: pkgRoot("workflow-ui") },
      { find: "@tongqu/gis-core", replacement: pkgRoot("gis-core") },
      { find: "@tongqu/data-core", replacement: pkgRoot("data-core") },
      { find: "@tongqu/ai-core", replacement: pkgRoot("ai-core") },
      { find: "@tongqu/asset-core", replacement: pkgRoot("asset-core") },
      { find: "@tongqu/export-core", replacement: pkgRoot("export-core") },
    ],
  },
  // Vite options tailored for Tauri development
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: "0.0.0.0",
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  envPrefix: ["VITE_", "TAURI_"],
  build: {
    target: "es2022",
    minify: !process.env.TAURI_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_DEBUG,
  },
});
