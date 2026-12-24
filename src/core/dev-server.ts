import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import type { Server as HttpServer, IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { connect } from "node:net";
import { extname, join, relative, resolve } from "node:path";
import type { Duplex } from "node:stream";
import type { EnvironmentOptions, Plugin, ViteDevServer } from "vite";
import { hasInstalledPackage } from "../cli/doctor.ts";
import { resolveMainModuleName } from "../react-native/entry.ts";
import { validatePort } from "../types/config.ts";
import {
  type HmrServerMessage,
  type LogLevel,
  type MessageSocketMethod,
  type MessageSocketRpc,
  parseHmrClientMessage,
  parseOpenStackFrameRequest,
  parseSymbolicateRequest,
  type SymbolicateResponse,
} from "../types/protocol.ts";
import type { NativePlatform, ResolvedNativeOptions, ViteNativeOptions } from "./adapter.ts";
import { discoverAsset } from "./assets.ts";
import { HMR_PATH, NativeDevBundler } from "./dev-bundle.ts";
import { codeFrameOf, describeCompileError } from "./dev-errors.ts";
import { createDeviceLogger } from "./device-log.ts";
import { platformExtensions } from "./files.ts";
import {
  loadVite,
  mergeUserViteConfig,
  readUserConfig,
  resolveNativeOptions,
  withViteSafeErrorCapture,
} from "./options.ts";
import { createNativeResolvePlugin, type NativeResolverContext } from "./resolve.ts";
import { createNativeTransformPlugins } from "./transform.ts";

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
  ".xml": "application/xml",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".mp4": "video/mp4",
  ".pdf": "application/pdf",
  ".json": "application/json",
  ".wasm": "application/wasm",
};

type MinimalWs = {
  readyState: number;
  send(data: string): void;
  on(event: string, listener: (...args: unknown[]) => void): void;
};

type MinimalWss = {
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, cb: (ws: MinimalWs) => void): void;
  emit(event: string, ws: MinimalWs, req: IncomingMessage): void;
  on(event: string, listener: (...args: unknown[]) => void): void;
  close(): void;
};

function requireChain(root: string): NodeRequire[] {
  const roots: NodeRequire[] = [];
  const seen = new Set<string>();
  const addAnchor = (from: NodeRequire, pkg: string): NodeRequire | undefined => {
    try {
      const target = from.resolve(pkg);
      if (seen.has(target)) return undefined;
      seen.add(target);
      const r = createRequire(target);
      roots.push(r);
      return r;
    } catch {
      return undefined;
    }
  };
  const appReq = createRequire(join(root, "package.json"));
  roots.push(appReq);
  const expoReq = addAnchor(appReq, "expo/package.json");
  if (expoReq) {
    const expoCliReq = addAnchor(expoReq, "@expo/cli/package.json");
    if (expoCliReq) addAnchor(expoCliReq, "@react-native/dev-middleware/package.json");
  }
  const rnReq = addAnchor(appReq, "react-native/package.json");
  if (rnReq) {
    const cliPluginReq = addAnchor(rnReq, "@react-native/community-cli-plugin/package.json");
    if (cliPluginReq) addAnchor(cliPluginReq, "@react-native/dev-middleware/package.json");
  }
  addAnchor(appReq, "@react-native/dev-middleware/package.json");
  roots.push(createRequire(import.meta.url));
  return roots;
}

function loadWebSocketServer(root: string): new (opts: { noServer: boolean }) => MinimalWss {
  for (const req of requireChain(root)) {
    try {
      const mod = req("ws") as { WebSocketServer?: new (opts: { noServer: boolean }) => MinimalWss };
      if (mod.WebSocketServer) return mod.WebSocketServer;
    } catch {
      /* try next */
    }
  }
  throw new Error("vite-native: `ws` package is required for the HMR WebSocket server");
}

function loadDevMiddleware(root: string):
  | ((opts: { serverBaseUrl: string }) => {
      middleware: (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => void;
      websocketEndpoints: Record<string, MinimalWss>;
    })
  | undefined {
  for (const req of requireChain(root)) {
    try {
      const mod = req("@react-native/dev-middleware") as { createDevMiddleware?: unknown };
      if (typeof mod.createDevMiddleware === "function") {
        return mod.createDevMiddleware as (opts: { serverBaseUrl: string }) => {
          middleware: (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => void;
          websocketEndpoints: Record<string, MinimalWss>;
        };
      }
    } catch {
      /* try next */
    }
  }
  return undefined;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  return Buffer.concat(chunks).toString("utf8");
}

function openFileInEditor(file: string, lineNumber?: number): void {
  const editor = process.env.REACT_EDITOR || process.env.VISUAL || process.env.EDITOR;
  if (!editor || !existsSync(file)) return;
  const target = lineNumber ? `${file}:${lineNumber}` : file;
  const args = /code|cursor|windsurf/i.test(editor) ? ["-g", target] : [target];
  try {
    const child = spawn(editor, args, { stdio: "ignore", detached: true });
    child.unref();
  } catch {
    /* ignore editor launch failures */
  }
}

export type NativeDevServerOptions = Omit<ViteNativeOptions, "platform" | "dev"> & {
  port?: number;
  host?: string | boolean;
  platforms?: readonly NativePlatform[];
  onDeviceLog?: (platform: NativePlatform, level: LogLevel, args: readonly string[]) => void;
  devMiddleware?: boolean;
};

export type NativeDevServerHandle = {
  server: ViteDevServer;
  port: number;
  url: string;
  reloadAll(): void;
  openDevMenu(): void;
  bundlerFor(platform: NativePlatform): NativeDevBundler;
  close(): Promise<void>;
};

export type PlatformBundleSetup = {
  optsByPlatform: Map<NativePlatform, ResolvedNativeOptions>;
  ctxByPlatform: Map<NativePlatform, NativeResolverContext>;
  pluginsByPlatform: Map<NativePlatform, { resolve: Plugin; transforms: Plugin[] }>;
  plugins: Plugin[];
  environments: Record<string, EnvironmentOptions>;
  define: Record<string, string>;
  alias: Record<string, string>;
  configFiles: readonly string[];
};

export function createNativeEnvironmentSetup(
  input: Omit<ViteNativeOptions, "platform" | "dev">,
  platforms: readonly NativePlatform[],
  userConfig: { alias: Record<string, string>; define: Record<string, string>; configFiles?: readonly string[] },
): PlatformBundleSetup {
  const root = resolve(input.root ?? process.cwd());
  const hasUserAlias = Object.keys(userConfig.alias).length > 0;
  const optsByPlatform = new Map<NativePlatform, ResolvedNativeOptions>();
  const ctxByPlatform = new Map<NativePlatform, NativeResolverContext>();
  const pluginsByPlatform = new Map<NativePlatform, { resolve: Plugin; transforms: Plugin[] }>();
  const plugins: Plugin[] = [];
  const environments: Record<string, EnvironmentOptions> = {};

  let rnPackageEntry: string | undefined;
  try {
    rnPackageEntry = createRequire(join(root, "package.json")).resolve("react-native");
  } catch {
    /* react-native not installed directly */
  }

  for (const platform of platforms) {
    const resolved = resolveNativeOptions({ ...input, root, platform, dev: true });
    optsByPlatform.set(platform, resolved);
    const { plugin: resolvePlugin, context: resolveCtx } = createNativeResolvePlugin(resolved, userConfig.alias);
    const { plugins: transformPlugins } = createNativeTransformPlugins(resolved);
    ctxByPlatform.set(platform, resolveCtx);
    pluginsByPlatform.set(platform, { resolve: resolvePlugin, transforms: transformPlugins });
    for (const p of [resolvePlugin, ...transformPlugins]) {
      plugins.push({
        ...p,
        applyToEnvironment(env) {
          return env.name === platform;
        },
      });
    }
    const envAliases: Array<{ find: string | RegExp; replacement: string }> = [];
    if (rnPackageEntry && !("react-native" in userConfig.alias)) {
      envAliases.push({ find: /^react-native$/, replacement: rnPackageEntry });
    }
    if (hasUserAlias) {
      for (const [find, replacement] of Object.entries(userConfig.alias)) {
        envAliases.push({ find, replacement });
      }
    }
    environments[platform] = {
      consumer: "server",
      resolve: {
        extensions: [...platformExtensions(resolved)],
        mainFields: [...resolved.resolve.mainFields],
        conditions: [...resolved.resolve.conditions],
        ...(envAliases.length > 0 ? { alias: envAliases } : {}),
      },
    };
  }

  return {
    optsByPlatform,
    ctxByPlatform,
    pluginsByPlatform,
    plugins,
    environments,
    define: userConfig.define,
    alias: userConfig.alias,
    configFiles: userConfig.configFiles ?? [],
  };
}

export type AttachedNativeProtocol = {
  reloadAll(): void;
  openDevMenu(): void;
  bundlerFor(platform: NativePlatform): NativeDevBundler;
  handleRequest(req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void>;
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean;
  close(): void;
};

/**
 * Attaches the React Native + Expo HTTP & WebSocket dev protocol to a `ViteDevServer` (reusable in both
 * standalone `:8081` mode and dual-port / shared-port `viteNative()` Vite plugin mode).
 */
export function attachNativeDevProtocol(
  viteServer: ViteDevServer,
  setup: PlatformBundleSetup,
  options: {
    root: string;
    port: number;
    platforms: readonly NativePlatform[];
    httpServer?: HttpServer | null;
    onDeviceLog?: (platform: NativePlatform, level: LogLevel, args: readonly string[]) => void;
    devMiddleware?: boolean;
    entryFile?: string;
  },
): AttachedNativeProtocol {
  const { root, port, platforms } = options;
  const bundlers = new Map<NativePlatform, NativeDevBundler>();
  const hmrClients = new Map<NativePlatform, Set<MinimalWs>>([
    ["android", new Set()],
    ["ios", new Set()],
  ]);
  const deviceLoggers = { android: createDeviceLogger("android"), ios: createDeviceLogger("ios") };
  const messageClients = new Set<MinimalWs>();

  const WsServer = loadWebSocketServer(root);
  const hmrWss = new WsServer({ noServer: true });
  const messageWss = new WsServer({ noServer: true });

  let devMiddlewareFn: ((req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => void) | undefined;
  let devMiddlewareEndpoints: Record<string, MinimalWss> = {};

  const enableDevMiddleware = options.devMiddleware ?? process.env.NODE_ENV !== "test";
  const createDevMiddleware = enableDevMiddleware ? loadDevMiddleware(root) : undefined;
  if (createDevMiddleware) {
    try {
      const dm = createDevMiddleware({ serverBaseUrl: `http://localhost:${port}` });
      devMiddlewareEndpoints = dm.websocketEndpoints ?? {};
      devMiddlewareFn = dm.middleware;
    } catch {
      /* core bundling & HMR still work */
    }
  }

  const primaryPlatform = platforms[0] ?? "android";
  const adapterMiddleware = setup.optsByPlatform.get(primaryPlatform)?.adapter.configureDevMiddleware?.({
    root,
    port,
    platforms,
    entryFor: (p) => resolveMainModuleName(root, p, options.entryFile),
  });

  const getBundler = (platform: NativePlatform): NativeDevBundler => {
    let bundler = bundlers.get(platform);
    if (!bundler) {
      const env = viteServer.environments[platform];
      const opts = setup.optsByPlatform.get(platform);
      const ctx = setup.ctxByPlatform.get(platform);
      if (!env || !opts || !ctx) {
        throw new Error(`vite-native: platform "${platform}" is not enabled on this dev server`);
      }
      bundler = new NativeDevBundler(opts, env, ctx, setup.define, setup.alias, setup.configFiles);
      bundlers.set(platform, bundler);
    }
    return bundler;
  };

  const broadcastHmr = (platform: NativePlatform, payload: HmrServerMessage): void => {
    const json = JSON.stringify(payload);
    for (const ws of hmrClients.get(platform) ?? []) {
      if (ws.readyState === 1) {
        try {
          ws.send(json);
        } catch {
          /* ignore */
        }
      }
    }
  };

  const broadcastMessage = (method: MessageSocketMethod, params?: Record<string, unknown>): void => {
    const payload: MessageSocketRpc = { version: 2, method, ...(params ? { params } : {}) };
    const json = JSON.stringify(payload);
    for (const ws of messageClients) {
      if (ws.readyState === 1) {
        try {
          ws.send(json);
        } catch {
          /* ignore */
        }
      }
    }
  };

  let hmrChain = Promise.resolve();
  /** When the version of a file that was last compiled was saved. */
  const compiledVersion = new Map<string, number | undefined>();
  const versionOf = (file: string) => statSync(file, { throwIfNoEntry: false })?.mtimeMs;
  const onFileEvent =
    (event: "change" | "add" | "unlink", isRecheck = false) =>
    (filePath: string) => {
      if (bundlers.size === 0) return;
      if (!isRecheck && event !== "unlink") {
        // Vite's watcher leaves out a second change within 50 ms, such as that of a formatter.
        setTimeout(() => onFileEvent("change", true)(filePath), 75).unref();
      }
      hmrChain = hmrChain.then(async () => {
        const version = versionOf(filePath);
        if (isRecheck && (version === undefined || version === compiledVersion.get(filePath))) return;
        compiledVersion.set(filePath, version);
        for (const [platform, bundler] of bundlers) {
          try {
            const patch = await bundler.handleFileEvent(event, filePath);
            if (!patch) continue;
            broadcastHmr(platform, {
              type: "update",
              modules: patch.modules,
              changedIds: patch.changedIds,
              inverseDeps: patch.inverseDeps,
              changeId: patch.changeId,
              elapsedMs: Math.round(patch.elapsedMs),
            });
            console.log(
              `  [vite-native:${platform}] hmr ${patch.modules.length} module${patch.modules.length === 1 ? "" : "s"} (${Math.round(patch.elapsedMs)}ms)`,
            );
          } catch (error) {
            const info = describeCompileError(error);
            console.error(`  [vite-native:${platform}] compile error:\n${info.message}`);
            broadcastHmr(platform, { type: "error", ...info });
          }
        }
      });
    };
  const onChange = onFileEvent("change");
  const onAdd = onFileEvent("add");
  const onUnlink = onFileEvent("unlink");
  viteServer.watcher.on("change", onChange);
  viteServer.watcher.on("add", onAdd);
  viteServer.watcher.on("unlink", onUnlink);

  /** Points Hermes stack lines at source files and drops framework frames, unless there is nothing else. */
  const symbolicateLog = (platform: NativePlatform, text: string): string => {
    const bundler = bundlers.get(platform);
    if (!bundler || !text.includes("\n    at ")) return text;
    const lines = text.split("\n").map((line) => {
      const [, methodName, file, lineNumber, column] =
        /^ {4}at (.*?) \((?:(.*):(\d+):(\d+)|native)\)\s*$/.exec(line) ?? [];
      if (methodName === undefined) return { line, internal: false, frame: false };
      if (!file) return { line, internal: true, frame: true };
      const [frame] = bundler.symbolicate([
        { file, methodName, lineNumber: Number(lineNumber), column: Number(column) - 1 },
      ]);
      const source = frame?.file?.startsWith(root) ? relative(root, frame.file) : frame?.file;
      return {
        line: `    at ${methodName} (${source}:${frame?.lineNumber}:${(frame?.column ?? 0) + 1})`,
        internal: frame?.collapse ?? false,
        frame: true,
      };
    });
    const hasOwnFrames = lines.some((l) => l.frame && !l.internal);
    return lines
      .filter((l) => !(hasOwnFrames && l.internal))
      .map((l) => l.line)
      .join("\n");
  };

  const handleUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): boolean => {
    const parsed = new URL(req.url ?? "/", `http://localhost:${port}`);
    if (parsed.pathname === HMR_PATH) {
      const platform: NativePlatform = parsed.searchParams.get("platform") === "ios" ? "ios" : "android";
      hmrWss.handleUpgrade(req, socket, head, (ws) => {
        hmrClients.get(platform)?.add(ws);
        deviceLoggers[platform].reset();
        const hello: HmrServerMessage = { type: "connected" };
        ws.send(JSON.stringify(hello));
        ws.on("message", (raw: unknown) => {
          const text = typeof raw === "string" ? raw : Buffer.isBuffer(raw) ? raw.toString("utf8") : "";
          const msg = parseHmrClientMessage(text);
          if (!msg) return;
          // React Native logs an error and its stack as two arguments with the same text.
          const data = msg.data
            .filter((arg, i, all) => !(arg.includes("\n    at ") && all.indexOf(arg) < i))
            .map((arg) => symbolicateLog(platform, arg));
          if (options.onDeviceLog) {
            options.onDeviceLog(platform, msg.level, data);
          } else {
            deviceLoggers[platform].log(msg.level, data);
          }
        });
        ws.on("close", () => {
          hmrClients.get(platform)?.delete(ws);
        });
      });
      return true;
    }

    if (parsed.pathname === "/message") {
      messageWss.handleUpgrade(req, socket, head, (ws) => {
        messageClients.add(ws);
        ws.on("message", (raw: unknown) => {
          const text = typeof raw === "string" ? raw : Buffer.isBuffer(raw) ? raw.toString("utf8") : "";
          // Relay JSON-RPC messages between connected RN clients (e.g. DevMenu reload).
          for (const peer of messageClients) {
            if (peer !== ws && peer.readyState === 1) {
              try {
                peer.send(text);
              } catch {
                /* ignore */
              }
            }
          }
        });
        ws.on("close", () => {
          messageClients.delete(ws);
        });
      });
      return true;
    }

    const endpoint = devMiddlewareEndpoints[parsed.pathname];
    if (endpoint) {
      endpoint.handleUpgrade(req, socket, head, (ws) => {
        endpoint.emit("connection", ws, req);
      });
      return true;
    }
    return false;
  };

  if (options.httpServer) {
    options.httpServer.on("upgrade", (req, socket, head) => {
      handleUpgrade(req, socket, head);
    });
  }

  const handleRequest = async (req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> => {
    const parsed = new URL(req.url ?? "/", `http://localhost:${port}`);
    const pathname = parsed.pathname;

    // 1. Dev middleware (`/open-debugger`, `/debugger-frontend`, `/json`, `/json/list`, `/json/version`).
    if (devMiddlewareFn) {
      let passed = false;
      await new Promise<void>((resolveStep) => {
        devMiddlewareFn!(req, res, () => {
          passed = true;
          resolveStep();
        });
        res.once("finish", () => resolveStep());
      });
      if (!passed || res.writableEnded) return;
    }

    // 2. Adapter middleware (e.g. Expo Go / Dev Client manifest on `/`, `/manifest`, `/index.exp`).
    if (adapterMiddleware) {
      let passed = false;
      await adapterMiddleware(req, res, () => {
        passed = true;
      });
      if (!passed || res.writableEnded) return;
    }

    // 3. Health check (`GET /status`).
    if (pathname === "/status") {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("packager-status:running");
      return;
    }

    // 4. Reload trigger (`GET/POST /reload`).
    if (pathname === "/reload") {
      for (const p of platforms) broadcastHmr(p, { type: "reload" });
      broadcastMessage("reload");
      res.statusCode = 200;
      res.end("OK");
      return;
    }

    // 5. Open stack frame in editor (`POST /open-stack-frame`).
    if (pathname === "/open-stack-frame" && req.method === "POST") {
      const frame = parseOpenStackFrameRequest(await readBody(req));
      if (frame) openFileInEditor(resolve(root, frame.file), frame.lineNumber);
      res.statusCode = 200;
      res.end("OK");
      return;
    }

    // 6. Stack symbolication (`POST /symbolicate`).
    if (pathname === "/symbolicate" && req.method === "POST") {
      const body = parseSymbolicateRequest(await readBody(req));
      if (!body) {
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ error: "Invalid /symbolicate payload" }));
        return;
      }
      // React Native does not say which platform is asking, but the bundle URL in its frames does.
      const requested =
        parsed.searchParams.get("platform") ??
        body.stack.map((f) => /[?&]platform=(android|ios)\b/.exec(f.file ?? "")?.[1]).find(Boolean);
      const platform: NativePlatform =
        requested === "ios" || !(requested || bundlers.has("android")) ? "ios" : "android";
      const bundler = bundlers.get(platform);
      const stack = bundler
        ? bundler.symbolicate(body.stack)
        : body.stack.map((f) => ({
            file: f.file ?? null,
            lineNumber: f.lineNumber ?? null,
            column: f.column ?? null,
            methodName: f.methodName ?? null,
            collapse: false,
          }));
      const response: SymbolicateResponse = { stack, codeFrame: codeFrameOf(stack) };
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(response));
      return;
    }

    // 7. Static assets: RN `/assets/<relPath>` AND Expo `/assets?unstable_path=<encodedPath>`.
    if (pathname.startsWith("/assets/") || (pathname === "/assets" && parsed.searchParams.has("unstable_path"))) {
      const platform: NativePlatform = parsed.searchParams.get("platform") === "ios" ? "ios" : "android";
      const rawRel =
        pathname === "/assets"
          ? (parsed.searchParams.get("unstable_path") ?? "").replace(/^\/+/, "")
          : decodeURIComponent(pathname.slice("/assets/".length));
      const relPart = rawRel
        .split("/")
        .map((seg) => (seg === "_" ? ".." : seg))
        .join("/");
      const candidate = resolve(root, relPart);
      let fileToServe: string | undefined;
      const discovered = discoverAsset(candidate, root, platform);
      if (discovered) {
        const scaleMatch = /@(\d+(?:\.\d+)?)x(?:\.(?:android|ios|native))?\.[^.]+$/.exec(candidate);
        const wantedScale = scaleMatch ? Number(scaleMatch[1]) : 1;
        const index = discovered.scales.findIndex((scale) => scale >= wantedScale);
        fileToServe = discovered.files.at(index);
      } else if (existsSync(candidate)) {
        fileToServe = candidate;
      }
      if (fileToServe && existsSync(fileToServe)) {
        const ext = extname(fileToServe).toLowerCase();
        res.statusCode = 200;
        res.setHeader("Content-Type", MIME_BY_EXT[ext] ?? "application/octet-stream");
        res.setHeader("Cache-Control", "no-cache");
        res.end(readFileSync(fileToServe));
        return;
      }
      res.statusCode = 404;
      res.end(`Asset not found: ${pathname}`);
      return;
    }

    // 8. Dev JS bundle (`GET /*.bundle?platform=android|ios`) and source map (`GET /*.map`).
    if (pathname.endsWith(".bundle") || pathname.endsWith(".map")) {
      const platform: NativePlatform = parsed.searchParams.get("platform") === "ios" ? "ios" : "android";
      try {
        const bundler = getBundler(platform);
        if (pathname.startsWith(HMR_PATH)) {
          const map = bundler.getPatchMap(pathname.slice(0, -".map".length));
          res.statusCode = map ? 200 : 404;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(map ?? "{}");
          return;
        }
        const result = await bundler.buildBundle();
        res.statusCode = 200;
        res.setHeader("X-React-Native-Project-Root", root);
        if (pathname.endsWith(".map")) {
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(result.map);
        } else {
          res.setHeader("Content-Type", "application/javascript; charset=utf-8");
          res.end(result.code);
          console.log(
            `  [vite-native:${platform}] bundled ${result.moduleCount} modules in ${Math.round(result.buildMs)}ms`,
          );
        }
      } catch (error) {
        const { message, filename, line, column } = describeCompileError(error);
        console.error(`  [vite-native:${platform}] bundle error:\n${message}`);
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        const errors = [{ description: message, filename, lineNumber: line }];
        // iOS reads `errors`. Android reads the top-level location, and shows the raw JSON when any part is missing.
        const location = { filename: filename ?? "unknown file", lineNumber: line ?? 0, column: column ?? 0 };
        res.end(JSON.stringify({ type: "TransformError", message, errors, ...location }));
      }
      return;
    }

    next();
  };

  return {
    reloadAll() {
      for (const p of platforms) broadcastHmr(p, { type: "reload" });
      broadcastMessage("reload");
    },
    openDevMenu() {
      broadcastMessage("devMenu");
    },
    bundlerFor: getBundler,
    handleRequest,
    handleUpgrade,
    close() {
      viteServer.watcher.off("change", onChange);
      viteServer.watcher.off("add", onAdd);
      viteServer.watcher.off("unlink", onUnlink);
      for (const bundler of bundlers.values()) bundler.flushCache();
      bundlers.clear();
      hmrWss.close();
      messageWss.close();
      for (const endpoint of Object.values(devMiddlewareEndpoints)) endpoint.close();
    },
  };
}

/** A wildcard listener can start next to one bound to a loopback address, and each then gets part of the requests. */
export async function assertPortFree(port: number): Promise<void> {
  if (port === 0) return;
  const probes = ["127.0.0.1", "::1"].map(
    (host) =>
      new Promise<boolean>((done) => {
        const socket = connect({ port, host });
        socket.once("connect", () => {
          socket.destroy();
          done(true);
        });
        socket.once("error", () => done(false));
      }),
  );
  if ((await Promise.all(probes)).includes(true)) {
    const message = `vite-native: port ${port} is already in use. Stop the other server or choose another port.`;
    throw Object.assign(new Error(message), { code: "EADDRINUSE" });
  }
}

/**
 * Starts a standalone Vite 8 dev server speaking React Native & Expo's `:8081` HTTP + WebSocket protocol
 * for both `android` and `ios` concurrently.
 */
export async function startNativeDevServer(input: NativeDevServerOptions = {}): Promise<NativeDevServerHandle> {
  const root = resolve(input.root ?? process.cwd());
  const port = validatePort(input.port ?? 8081, "startNativeDevServer({ port })");
  await assertPortFree(port);
  // Node may bind `localhost` to `::1` only, where Expo's CLI doesn't look, so it would start Metro on the same port.
  const host = input.host === "localhost" ? "127.0.0.1" : (input.host ?? true);
  const platforms = input.platforms ?? (["android", "ios"] as const);

  // Set by Expo's CLI too. Tools such as Rozenite read it to recognize an Expo dev server.
  if (hasInstalledPackage(root, "expo")) process.env.EXPO_DEV_SERVER_ORIGIN = `http://localhost:${port}`;

  const userConfig = await readUserConfig(input.loadViteConfig, root, "serve");

  const mergedInput = mergeUserViteConfig({ ...input, root }, userConfig);
  const setup = createNativeEnvironmentSetup(mergedInput, platforms, userConfig);

  let protocol: AttachedNativeProtocol | undefined;

  const devProtocolPlugin: Plugin = {
    name: "vite-native:dev-server",
    configureServer(server) {
      protocol = attachNativeDevProtocol(server, setup, {
        root,
        port,
        platforms,
        httpServer: server.httpServer as HttpServer | null,
        onDeviceLog: input.onDeviceLog,
        devMiddleware: input.devMiddleware,
        entryFile: mergedInput.entryFile,
      });
      server.middlewares.use((req, res, next) => {
        void protocol!.handleRequest(req, res, next);
      });
    },
  };

  const server: ViteDevServer = await withViteSafeErrorCapture(async () => {
    const loaded = await loadVite(root);
    return loaded.createServer({
      root,
      configFile: false,
      logLevel: "warn",
      resolve: { tsconfigPaths: true },
      server: {
        port,
        strictPort: true,
        host,
        hmr: false,
        watch: {
          ignored: [
            "**/.vite-native/**",
            "**/android/build/**",
            "**/ios/build/**",
            "**/ios/Pods/**",
            ...(input.cacheDir ? [`${resolve(input.cacheDir).replaceAll("\\", "/")}/**`] : []),
          ],
        },
      },
      environments: setup.environments,
      plugins: [...(userConfig.plugins ?? []), ...setup.plugins, devProtocolPlugin],
    });
  });

  await server.listen();
  const address = server.httpServer?.address();
  const actualPort = typeof address === "object" && address ? address.port : port;

  return {
    server,
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}`,
    reloadAll() {
      protocol?.reloadAll();
    },
    openDevMenu() {
      protocol?.openDevMenu();
    },
    bundlerFor(platform: NativePlatform) {
      if (!protocol) throw new Error("vite-native: dev server is not initialized");
      return protocol.bundlerFor(platform);
    },
    async close() {
      protocol?.close();
      await server.close();
    },
  };
}
