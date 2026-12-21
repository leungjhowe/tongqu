var __assign = (this && this.__assign) || function () {
    __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
            s = arguments[i];
            for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
                t[p] = s[p];
        }
        return t;
    };
    return __assign.apply(this, arguments);
};
import { defineConfig } from "vite";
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
var pkgRoot = function (name) {
    return path.resolve(__dirname, "../../packages/".concat(name, "/src"));
};
var uiStylesAbs = path.resolve(__dirname, "../../packages/ui/src/styles/globals.scss");
var relayProxyPlugin = function () { return ({
    name: "tps-relay-model-proxy",
    configureServer: function (server) {
        server.middlewares.use(function (req, res, next) {
            var _a, _b;
            var pathname = new URL((_a = req.url) !== null && _a !== void 0 ? _a : "/", "http://localhost").pathname;
            if (pathname !== "/__relay_models" && pathname !== "/__relay_chat" && pathname !== "/__geo_boundary") {
                next();
                return;
            }
            var isModelsRequest = pathname === "/__relay_models";
            var isGeoBoundaryRequest = pathname === "/__geo_boundary";
            var expectedMethod = isModelsRequest || isGeoBoundaryRequest ? "GET" : "POST";
            if (req.method !== expectedMethod) {
                res.statusCode = 405;
                res.end("Method not allowed");
                return;
            }
            var requestUrl = new URL((_b = req.url) !== null && _b !== void 0 ? _b : "/", "http://localhost");
            var targetValue = requestUrl.searchParams.get("target");
            if (!targetValue) {
                res.statusCode = 400;
                res.end("Missing relay target");
                return;
            }
            var target;
            try {
                target = new URL(targetValue);
            }
            catch (_c) {
                res.statusCode = 400;
                res.end("Invalid relay target");
                return;
            }
            if (target.protocol !== "http:" && target.protocol !== "https:") {
                res.statusCode = 400;
                res.end("Unsupported relay protocol");
                return;
            }
            var transport = target.protocol === "https:" ? https : http;
            var upstream = transport.request(target, {
                method: isModelsRequest || isGeoBoundaryRequest ? "GET" : "POST",
                headers: __assign(__assign(__assign({}, (req.headers.authorization ? { authorization: req.headers.authorization } : {})), { accept: "application/json" }), (isModelsRequest ? {} : { "content-type": "application/json" })),
                timeout: isModelsRequest || isGeoBoundaryRequest ? 15000 : 120000,
            }, function (upstreamResponse) {
                var _a;
                res.statusCode = (_a = upstreamResponse.statusCode) !== null && _a !== void 0 ? _a : 502;
                if (upstreamResponse.headers["content-type"]) {
                    res.setHeader("content-type", upstreamResponse.headers["content-type"]);
                }
                upstreamResponse.pipe(res);
            });
            upstream.on("timeout", function () { return upstream.destroy(new Error("Relay request timed out")); });
            upstream.on("error", function () {
                if (!res.headersSent)
                    res.statusCode = 502;
                res.end("Unable to reach relay");
            });
            if (isModelsRequest || isGeoBoundaryRequest) {
                upstream.end();
            }
            else {
                req.pipe(upstream);
            }
        });
    },
}); };
export default defineConfig({
    plugins: [relayProxyPlugin(), react(), UnoCSS()],
    css: {
        preprocessorOptions: {
            scss: { api: "modern-compiler" },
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
                replacement: "".concat(pkgRoot("shared"), "/$1"),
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
