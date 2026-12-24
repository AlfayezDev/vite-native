import type { ViteNativeOptions } from "../core/adapter.ts";
import { assertNativePlatform } from "./protocol.ts";

export function validateViteNativeOptions(options: ViteNativeOptions): void {
  assertNativePlatform(options.platform, "vite-native");
  if (options.dev !== undefined && typeof options.dev !== "boolean") {
    throw new Error(`vite-native: \`dev\` must be a boolean, got ${typeof options.dev}`);
  }
  if (
    options.routerImportMode !== undefined &&
    options.routerImportMode !== "sync" &&
    options.routerImportMode !== "lazy"
  ) {
    throw new Error(
      `vite-native: \`routerImportMode\` must be "sync" or "lazy", got ${JSON.stringify(options.routerImportMode)}`,
    );
  }
  if (options.css !== undefined && options.css !== "ignore" && options.css !== "error") {
    throw new Error(`vite-native: \`css\` must be "ignore" or "error", got ${JSON.stringify(options.css)}`);
  }
  if (options.assetExtensions !== undefined && !Array.isArray(options.assetExtensions)) {
    throw new Error("vite-native: `assetExtensions` must be an array of strings");
  }
  if (options.singletons !== undefined && !Array.isArray(options.singletons)) {
    throw new Error("vite-native: `singletons` must be an array of package names");
  }
  for (const key of ["conditions", "mainFields"] as const) {
    if (options.resolve?.[key] !== undefined && !Array.isArray(options.resolve[key])) {
      throw new Error(`vite-native: \`resolve.${key}\` must be an array of strings`);
    }
  }
}

export function validatePort(port: unknown, label = "port"): number {
  if (typeof port !== "number" || !Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`vite-native: ${label} must be an integer between 0 and 65535, got ${JSON.stringify(port)}`);
  }
  return port;
}
