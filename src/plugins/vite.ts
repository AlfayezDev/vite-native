import { createServer as createHttpServer, type Server as HttpServer } from "node:http";
import { resolve } from "node:path";
import type { SourceMapInput } from "@jridgewell/remapping";
import type { Plugin, PluginOption, ResolvedConfig, UserConfig } from "vite";
import type { NativePlatform, ViteNativeOptions } from "../core/adapter.ts";
import { composeMaps } from "../core/babel.ts";
import {
  type AttachedNativeProtocol,
  assertPortFree,
  attachNativeDevProtocol,
  createNativeEnvironmentSetup,
  type PlatformBundleSetup,
} from "../core/dev-server.ts";
import { buildNativeBundle } from "../core/hermes.ts";
import { matchesHookFilter } from "../core/hook-filter.ts";
import { readAlias, readDefine } from "../core/options.ts";
import { validatePort } from "../types/config.ts";
import { toTransformResult } from "../types/rolldown.ts";

export type {
  BabelOptions,
  BabelPluginSpec,
  DevMiddlewareContext,
  NativeFrameworkAdapter,
  NativePlatform,
  ResolvedNativeOptions,
  ViteNativeOptions,
  WatchInvalidationContext,
  WorkletsOption,
} from "../core/adapter.ts";

export type ViteNativePluginOptions = Omit<ViteNativeOptions, "platform" | "dev" | "root"> & {
  /** The platforms that `vite dev` serves (default `["android", "ios"]`). */
  platforms?: readonly NativePlatform[];
  /** The port that apps connect to (default `8081`). `"shared"` uses the port of Vite's own server. */
  port?: number | "shared";
  /** The address to listen on, when `port` is not that of Vite (default `"0.0.0.0"`). */
  host?: string;
  /** React Native DevTools (default `true`, except with `NODE_ENV=test`). */
  devMiddleware?: boolean;
  /** Receives the `console` calls of devices, instead of the terminal. */
  onDeviceLog?: (platform: NativePlatform, level: string, args: readonly string[]) => void;
  /** What `vite build` builds: the web app (default), or a native bundle for `buildPlatform`. */
  target?: "web" | "native";
  /** The platform of the native bundle (default `"android"`). */
  buildPlatform?: NativePlatform;
  /** Aliases for native code only, on top of `resolve.alias`. */
  alias?: Record<string, string>;
  /** Whether the native bundle is Hermes bytecode (default `true`). */
  bytecode?: boolean;
};

export function viteNative(options: ViteNativePluginOptions = {}): PluginOption {
  if (options.port !== undefined && options.port !== "shared") {
    validatePort(options.port, "viteNative({ port })");
  }
  const platforms = options.platforms ?? (["android", "ios"] as const);
  let root = process.cwd();
  let setup: PlatformBundleSetup | undefined;
  let userAlias: Record<string, string> = {};
  let userDefine: Record<string, string> = {};
  let configuredVitePort = 5173;
  let viteConfig: ResolvedConfig | undefined;
  let protocol: AttachedNativeProtocol | undefined;
  let sidecar: HttpServer | undefined;

  if (options.target === "native") {
    const buildPlugin: Plugin & { _viteNativeOptions: ViteNativePluginOptions } = {
      name: "vite-native:build",
      _viteNativeOptions: options,
      config: () => ({
        build: {
          write: false,
          rolldownOptions: { input: "virtual:vite-native-build" },
        },
      }),
      configResolved(config: ResolvedConfig) {
        root = config.root;
        viteConfig = config;
        userAlias = { ...readAlias(config.resolve.alias), ...options.alias };
        userDefine = readDefine(config.define);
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
          viteConfig,
        });
      },
    };
    return buildPlugin;
  }

  const ensureSetup = (): PlatformBundleSetup => {
    if (!setup) {
      setup = createNativeEnvironmentSetup({ ...options, root, loadViteConfig: false }, platforms, {
        alias: userAlias,
        define: userDefine,
      });
    }
    return setup;
  };

  const hostPlugin: Plugin & { _viteNativeOptions: ViteNativePluginOptions } = {
    name: "vite-native",
    _viteNativeOptions: options,

    config(userConfig: UserConfig, env) {
      root = resolve(userConfig.root ?? process.cwd());
      configuredVitePort = userConfig.server?.port ?? 5173;
      userAlias = { ...readAlias(userConfig.resolve?.alias), ...options.alias };
      userDefine = readDefine(userConfig.define);

      if (env.command !== "serve") return undefined;

      const created = ensureSetup();
      return {
        resolve: { tsconfigPaths: true },
        environments: created.environments,
      };
    },

    configResolved(config: ResolvedConfig) {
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
          httpServer: server.httpServer as HttpServer | null,
          onDeviceLog: options.onDeviceLog,
          devMiddleware: options.devMiddleware,
          entryFile: options.entryFile,
        });
        server.middlewares.use((req, res, next) => {
          void protocol!.handleRequest(req, res, next);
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
        void protocol!.handleRequest(req, res, () => {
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
        entryFile: options.entryFile,
      });
      sidecar = sidecarServer;
      sidecarServer.listen(nativePort, nativeHost, () => {
        const addr = sidecarServer.address();
        const boundPort = typeof addr === "object" && addr ? addr.port : nativePort;
        console.log(
          `  [vite-native] native dev server listening on http://127.0.0.1:${boundPort} (${platforms.join(", ")})`,
        );
      });
      server.httpServer?.once("close", () => {
        protocol?.close();
        sidecar?.close();
      });
    },
  };

  const platformPlugins: Plugin[] = platforms.flatMap((platform): Plugin[] => [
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
        const filter = typeof hook === "function" ? undefined : hook.filter;
        if (!matchesHookFilter({ id: filter?.id }, id)) return null;
        const handler = typeof hook === "function" ? hook : hook.handler;
        return await handler.call(this, id, loadOpts);
      },
    },
    {
      name: `vite-native:env-transform:${platform}`,
      applyToEnvironment: (env) => env.name === platform,
      async transform(rawCode, id, transformOpts) {
        const entry = ensureSetup().pluginsByPlatform.get(platform);
        if (!entry) return null;
        let code = rawCode;
        let changed = false;
        const maps: SourceMapInput[] = [];
        for (const p of entry.transforms) {
          const hook = p.transform;
          if (!hook) continue;
          const filter = typeof hook === "function" ? undefined : hook.filter;
          if (!matchesHookFilter(filter, id, code)) continue;
          const handler = typeof hook === "function" ? hook : hook.handler;
          const out = await handler.call(this, code, id, transformOpts);
          if (typeof out === "string") {
            code = out;
            changed = true;
          } else if (out && typeof out === "object" && "code" in out && typeof out.code === "string") {
            code = out.code;
            changed = true;
            if ("map" in out && out.map) maps.push(out.map as SourceMapInput);
          }
        }
        if (!changed) return null;
        return toTransformResult(code, composeMaps(maps));
      },
    },
  ]);

  return [hostPlugin, ...platformPlugins];
}

export default viteNative;
