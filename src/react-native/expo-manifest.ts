import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import type { DevMiddlewareContext, NativePlatform } from "../core/adapter.ts";
import type { ExpoUpdatesManifest } from "../types/protocol.ts";
import { resolveMainModuleName } from "./entry.ts";
import { readExpoAppConfigSafe } from "./expo-router.ts";

function isExpoManifestRequest(req: IncomingMessage, pathname: string): boolean {
  if (pathname === "/manifest" || pathname === "/index.exp") return true;
  if (pathname !== "/") return false;
  if (req.headers["expo-platform"]) return true;
  const accept = String(req.headers.accept ?? "").toLowerCase();
  return accept.includes("application/expo+json") || accept.includes("multipart/mixed");
}

function parsePlatform(req: IncomingMessage, url: URL): NativePlatform {
  const header = String(req.headers["expo-platform"] ?? "").toLowerCase();
  if (header === "ios" || header === "android") return header;
  const query = (url.searchParams.get("platform") ?? "").toLowerCase();
  if (query === "ios" || query === "android") return query;
  return "ios";
}

type VersionedConfig = {
  readonly version?: string;
  readonly runtimeVersion?: string | { readonly policy?: string };
  readonly buildNumber?: string;
  readonly versionCode?: number;
};

/** Mirrors `Updates.getRuntimeVersionAsync` in `@expo/config-plugins`. Fingerprints exist only in native builds. */
export function resolveRuntimeVersion(root: string, exp: Record<string, unknown>, platform: NativePlatform): string {
  const app = exp as VersionedConfig;
  const native = (exp[platform] ?? {}) as VersionedConfig;
  const configured = native.runtimeVersion ?? app.runtimeVersion;
  if (typeof configured === "string" && configured.length > 0) return configured;
  const policy = typeof configured === "object" ? configured.policy : undefined;
  if (policy === "appVersion" || policy === "nativeVersion") {
    const version = native.version ?? app.version ?? "1.0.0";
    if (policy === "appVersion") return version;
    return `${version}(${platform === "ios" ? (native.buildNumber ?? "1") : (native.versionCode ?? 1)})`;
  }
  if (typeof exp.sdkVersion === "string" && exp.sdkVersion.length > 0) return `exposdk:${exp.sdkVersion}`;
  try {
    const req = createRequire(join(resolve(root), "package.json"));
    const expoPkg = req("expo/package.json") as { version?: string };
    if (expoPkg.version) {
      const major = expoPkg.version.split(".")[0];
      return `exposdk:${major}.0.0`;
    }
  } catch {
    /* fallback */
  }
  return "1.0.0";
}

function encodeMultipartManifest(manifestJson: string): { contentType: string; body: string } {
  const boundary = `vite-native-${randomUUID().replaceAll("-", "")}`;
  const body =
    `--${boundary}\r\n` +
    `Content-Disposition: form-data; name="manifest"\r\n` +
    `Content-Type: application/json; charset=utf-8\r\n\r\n` +
    `${manifestJson}\r\n` +
    `--${boundary}--\r\n`;
  return { contentType: `multipart/mixed; boundary=${boundary}`, body };
}

/**
 * Serves Expo Updates / Expo Go / Expo Dev Client manifests on `/`, `/manifest`, and `/index.exp`
 * while letting browser HTML requests to `/` fall straight through to Vite's web dev server.
 */
export function createExpoManifestMiddleware(
  ctx: DevMiddlewareContext,
): (req: IncomingMessage, res: ServerResponse, next: () => void) => void {
  return (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }
    const parsed = new URL(req.url ?? "/", `http://localhost:${ctx.port}`);
    if (!isExpoManifestRequest(req, parsed.pathname)) {
      next();
      return;
    }

    const platform = parsePlatform(req, parsed);
    const exp = readExpoAppConfigSafe(ctx.root) ?? { name: "app", slug: "app" };
    const slug = typeof exp.slug === "string" && exp.slug ? exp.slug : "app";
    const hostHeader = String(req.headers.host ?? `localhost:${ctx.port}`);
    const proto = (String(req.headers["x-forwarded-proto"] ?? "http").split(",")[0] ?? "http").trim();
    const mainModuleName = resolveMainModuleName(ctx.root, platform);
    const cleanEntry = mainModuleName.replace(/^\/+/, "");
    const bundleUrl = `${proto}://${hostHeader}/${cleanEntry}.bundle?platform=${platform}&dev=true&minify=false`;
    const runtimeVersion = resolveRuntimeVersion(ctx.root, exp, platform);
    const easProjectId = (exp.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;

    const manifest: ExpoUpdatesManifest = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      runtimeVersion,
      launchAsset: {
        key: "bundle",
        contentType: "application/javascript",
        url: bundleUrl,
      },
      assets: [],
      metadata: {},
      extra: {
        ...(easProjectId ? { eas: { projectId: easProjectId } } : {}),
        expoClient: {
          ...exp,
          hostUri: hostHeader,
        },
        expoGo: {
          debuggerHost: hostHeader,
          developer: {
            tool: "expo-cli",
            projectRoot: ctx.root,
          },
          packagerOpts: {
            dev: true,
          },
          mainModuleName: cleanEntry,
        },
        scopeKey: `@anonymous/${slug}-vite-native`,
      },
    };

    const json = JSON.stringify(manifest);
    const accept = String(req.headers.accept ?? "").toLowerCase();
    res.statusCode = 200;
    res.setHeader("expo-protocol-version", "0");
    res.setHeader("expo-sfv-version", "0");
    res.setHeader("cache-control", "private, max-age=0");

    if (accept.includes("multipart/mixed")) {
      const { contentType, body } = encodeMultipartManifest(json);
      res.setHeader("content-type", contentType);
      res.end(req.method === "HEAD" ? undefined : body);
      return;
    }

    const contentType = accept.includes("application/expo+json")
      ? "application/expo+json; charset=utf-8"
      : "application/json; charset=utf-8";
    res.setHeader("content-type", contentType);
    res.end(req.method === "HEAD" ? undefined : json);
  };
}
