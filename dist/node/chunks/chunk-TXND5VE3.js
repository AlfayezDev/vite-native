import {
  assertPortFree,
  attachNativeDevProtocol,
  createNativeEnvironmentSetup
} from "./chunk-KT2D7GTU.js";
import {
  buildNativeBundle
} from "./chunk-ZQMYNEAO.js";
import {
  isWebOnlyNativeAlias,
  toTransformResult,
  validatePort
} from "./chunk-5KSMBN7O.js";

// src/plugins/vite.ts
import { createServer as createHttpServer } from "node:http";
import { resolve } from "node:path";
import remapping from "@jridgewell/remapping";
function extractAlias(rawAlias, nativeOverrides) {
  const out = {};
  if (Array.isArray(rawAlias)) {
    for (const entry of rawAlias) {
      if (entry && typeof entry.find === "string" && typeof entry.replacement === "string") {
        if (!isWebOnlyNativeAlias(entry.find, entry.replacement)) out[entry.find] = entry.replacement;
      }
    }
  } else if (rawAlias && typeof rawAlias === "object") {
    for (const [k, v] of Object.entries(rawAlias)) {
      if (typeof v === "string" && !isWebOnlyNativeAlias(k, v)) out[k] = v;
    }
  }
  if (nativeOverrides) {
    Object.assign(out, nativeOverrides);
  }
  return out;
}
function extractDefine(rawDefine) {
  const out = {};
  if (rawDefine && typeof rawDefine === "object") {
    for (const [k, v] of Object.entries(rawDefine)) {
      if (v !== void 0) out[k] = typeof v === "string" ? v : JSON.stringify(v);
    }
  }
  return out;
}
function matchesIdFilter(filterId, id) {
  if (!filterId) return true;
  if (filterId instanceof RegExp) return filterId.test(id);
  if (typeof filterId === "object") {
    const idObj = filterId;
    if (idObj.include && !idObj.include.test(id)) return false;
    if (idObj.exclude?.some((re) => re.test(id))) return false;
  }
  return true;
}
function viteNative(options = {}) {
  if (options.port !== void 0 && options.port !== "shared") {
    validatePort(options.port, "viteNative({ port })");
  }
  const platforms = options.platforms ?? ["android", "ios"];
  let root = process.cwd();
  let setup;
  let userAlias = {};
  let userDefine = {};
  let configuredVitePort = 5173;
  let viteConfig;
  let protocol;
  let sidecar;
  if (options.target === "native") {
    const buildPlugin = {
      name: "vite-native:build",
      _viteNativeOptions: options,
      config: () => ({
        build: {
          write: false,
          rolldownOptions: { input: "virtual:vite-native-build" }
        }
      }),
      configResolved(config) {
        root = config.root;
        viteConfig = config;
        userAlias = extractAlias(config.resolve?.alias, options.alias);
        userDefine = extractDefine(config.define);
      },
      resolveId(id) {
        if (id === "virtual:vite-native-build") return "\0vite-native-build";
        return null;
      },
      load(id) {
        if (id === "\0vite-native-build") return "export {};";
        return null;
      },
      async generateBundle() {
        await buildNativeBundle({
          ...options,
          root: resolve(root),
          platform: options.buildPlatform ?? "android",
          dev: false,
          bytecode: options.bytecode ?? true,
          alias: userAlias,
          loadViteConfig: false,
          viteConfig
        });
      }
    };
    return buildPlugin;
  }
  const ensureSetup = () => {
    if (!setup) {
      setup = createNativeEnvironmentSetup({ ...options, root, loadViteConfig: false }, platforms, {
        alias: userAlias,
        define: userDefine
      });
    }
    return setup;
  };
  const hostPlugin = {
    name: "vite-native",
    _viteNativeOptions: options,
    config(userConfig, env) {
      root = resolve(userConfig.root ?? process.cwd());
      configuredVitePort = userConfig.server?.port ?? 5173;
      userAlias = extractAlias(userConfig.resolve?.alias, options.alias);
      userDefine = extractDefine(userConfig.define);
      if (env.command !== "serve") return void 0;
      const created = ensureSetup();
      return {
        resolve: { tsconfigPaths: true },
        environments: created.environments
      };
    },
    configResolved(config) {
      root = config.root;
      configuredVitePort = config.server?.port ?? configuredVitePort;
    },
    async configureServer(server) {
      const activeSetup = ensureSetup();
      const desiredPort = options.port ?? 8081;
      const useSharedServer = desiredPort === "shared" || desiredPort === configuredVitePort;
      if (useSharedServer) {
        const effectivePort = typeof desiredPort === "number" ? desiredPort : configuredVitePort;
        protocol = attachNativeDevProtocol(server, activeSetup, {
          root,
          port: effectivePort,
          platforms,
          httpServer: server.httpServer,
          onDeviceLog: options.onDeviceLog,
          devMiddleware: options.devMiddleware,
          entryFile: options.entryFile
        });
        server.middlewares.use((req, res, next) => {
          void protocol.handleRequest(req, res, next);
        });
        server.httpServer?.once("close", () => {
          protocol?.close();
        });
        return;
      }
      const nativePort = desiredPort;
      await assertPortFree(nativePort);
      const nativeHost = options.host ?? "0.0.0.0";
      const sidecarServer = createHttpServer((req, res) => {
        void protocol.handleRequest(req, res, () => {
          res.statusCode = 404;
          res.end("Not found");
        });
      });
      protocol = attachNativeDevProtocol(server, activeSetup, {
        root,
        port: nativePort,
        platforms,
        httpServer: sidecarServer,
        onDeviceLog: options.onDeviceLog,
        devMiddleware: options.devMiddleware,
        entryFile: options.entryFile
      });
      sidecar = sidecarServer;
      sidecarServer.listen(nativePort, nativeHost, () => {
        const addr = sidecarServer.address();
        const boundPort = typeof addr === "object" && addr ? addr.port : nativePort;
        console.log(
          `  [vite-native] native dev server listening on http://127.0.0.1:${boundPort} (${platforms.join(", ")})`
        );
      });
      server.httpServer?.once("close", () => {
        protocol?.close();
        sidecar?.close();
      });
    }
  };
  const platformPlugins = platforms.flatMap((platform) => [
    {
      name: `vite-native:env-resolve:${platform}`,
      enforce: "pre",
      applyToEnvironment: (env) => env.name === platform,
      async resolveId(source, importer, resolveOpts) {
        const entry = ensureSetup().pluginsByPlatform.get(platform);
        const hook = entry?.resolve.resolveId;
        if (!hook) return null;
        const handler = typeof hook === "function" ? hook : hook.handler;
        return await handler.call(this, source, importer, resolveOpts);
      },
      async load(id, loadOpts) {
        const entry = ensureSetup().pluginsByPlatform.get(platform);
        const hook = entry?.resolve.load;
        if (!hook) return null;
        const filter = typeof hook === "function" ? void 0 : hook.filter;
        if (!matchesIdFilter(filter?.id, id)) return null;
        const handler = typeof hook === "function" ? hook : hook.handler;
        return await handler.call(this, id, loadOpts);
      }
    },
    {
      name: `vite-native:env-transform:${platform}`,
      applyToEnvironment: (env) => env.name === platform,
      async transform(rawCode, id, transformOpts) {
        const entry = ensureSetup().pluginsByPlatform.get(platform);
        if (!entry) return null;
        let code = rawCode;
        let changed = false;
        const maps = [];
        for (const p of entry.transforms) {
          const hook = p.transform;
          if (!hook) continue;
          const filter = typeof hook === "function" ? void 0 : hook.filter;
          if (!matchesIdFilter(filter?.id, id)) continue;
          if (filter?.code) {
            const codeObj = filter.code;
            if (codeObj.include && !codeObj.include.test(code)) continue;
          }
          const handler = typeof hook === "function" ? hook : hook.handler;
          const out = await handler.call(this, code, id, transformOpts);
          if (typeof out === "string") {
            code = out;
            changed = true;
          } else if (out && typeof out === "object" && "code" in out && typeof out.code === "string") {
            code = out.code;
            changed = true;
            if ("map" in out && out.map) maps.push(out.map);
          }
        }
        if (!changed) return null;
        const map = maps.length === 0 ? null : maps.length === 1 ? maps[0] : remapping(maps.slice().reverse(), () => null);
        return toTransformResult(code, map);
      }
    }
  ]);
  return [hostPlugin, ...platformPlugins];
}
var vite_default = viteNative;

export {
  viteNative,
  vite_default
};
