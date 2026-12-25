import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { NativePlatform, ResolvedNativeOptions } from "../core/adapter.ts";
import { isFile } from "../core/files.ts";
import { hasInstalledPackage, resolveFromApp } from "../core/installed.ts";

const VIRTUAL_METRO_ENTRY_RE = /(?:\.expo[\\/]\.virtual-metro-entry|index\.bundle$)/;

function probeEntryBase(base: string, platform: NativePlatform): string | undefined {
  if (isFile(base)) return base;
  const exts = [
    `.${platform}.tsx`,
    `.${platform}.ts`,
    `.${platform}.jsx`,
    `.${platform}.js`,
    ".native.tsx",
    ".native.ts",
    ".native.jsx",
    ".native.js",
    ".tsx",
    ".ts",
    ".jsx",
    ".js",
    ".mjs",
    ".cjs",
  ];
  for (const ext of exts) {
    if (isFile(base + ext)) return base + ext;
  }
  for (const ext of exts) {
    const idx = join(base, `index${ext}`);
    if (isFile(idx)) return idx;
  }
  return undefined;
}

export type ResolvedAppEntry =
  | { kind: "file"; path: string; mainModuleName: string }
  | { kind: "expo-app-entry"; appComponentPath: string; mainModuleName: string };

function readPackageMain(root: string): string | undefined {
  const pkgPath = join(root, "package.json");
  if (!existsSync(pkgPath)) return undefined;
  const { main } = JSON.parse(readFileSync(pkgPath, "utf8")) as { main?: string };
  return main?.trim() || undefined;
}

/**
 * Looks where Expo and React Native's CLI do: `entryFile`, then `main` in `package.json`, then `index`.
 * `expo/AppEntry` imports `../../App`, which strict pnpm puts elsewhere, so that one leads to the app's own `App`.
 */
export function resolveAppEntry(root: string, platform: NativePlatform, explicitEntry?: string): ResolvedAppEntry {
  const absRoot = resolve(root);

  const trySpecifier = (spec: string): ResolvedAppEntry | undefined => {
    const normalized = spec.replaceAll("\\", "/");
    if (
      normalized === "expo/AppEntry" ||
      normalized === "expo/AppEntry.js" ||
      normalized === "node_modules/expo/AppEntry.js" ||
      normalized.endsWith("/expo/AppEntry.js")
    ) {
      const appFile = probeEntryBase(join(absRoot, "App"), platform);
      if (appFile) return { kind: "expo-app-entry", appComponentPath: appFile, mainModuleName: "index" };
    }
    if (spec.startsWith(".") || isAbsolute(spec) || spec.startsWith("src/") || spec.startsWith("app/")) {
      const hit = probeEntryBase(resolve(absRoot, spec), platform);
      if (hit) {
        const rel = relative(absRoot, hit)
          .replaceAll("\\", "/")
          .replace(/\.[^.]+$/, "");
        return { kind: "file", path: hit, mainModuleName: rel || "index" };
      }
    }
    const resolved = resolveFromApp(absRoot, spec);
    if (resolved) {
      if (resolved.replaceAll("\\", "/").endsWith("/expo/AppEntry.js")) {
        const appFile = probeEntryBase(join(absRoot, "App"), platform);
        if (appFile) return { kind: "expo-app-entry", appComponentPath: appFile, mainModuleName: "index" };
      }
      const rel = relative(absRoot, resolved).replaceAll("\\", "/");
      return {
        kind: "file",
        path: resolved,
        mainModuleName: rel.startsWith("..") ? spec.replace(/\.[^.]+$/, "") : rel.replace(/\.[^.]+$/, ""),
      };
    }
    const direct = probeEntryBase(resolve(absRoot, spec), platform);
    if (direct) {
      return {
        kind: "file",
        path: direct,
        mainModuleName: relative(absRoot, direct)
          .replaceAll("\\", "/")
          .replace(/\.[^.]+$/, ""),
      };
    }
    return undefined;
  };

  if (explicitEntry && !VIRTUAL_METRO_ENTRY_RE.test(explicitEntry)) {
    const hit = trySpecifier(explicitEntry);
    if (hit) return hit;
    throw new Error(`vite-native: could not resolve entry file ${JSON.stringify(explicitEntry)} from ${absRoot}`);
  }

  const pkgMain = readPackageMain(absRoot);
  if (pkgMain) {
    const hit = trySpecifier(pkgMain);
    if (hit) return hit;
  }

  for (const candidate of ["index", "src/index", "App"]) {
    const hit = probeEntryBase(join(absRoot, candidate), platform);
    if (hit) {
      if (candidate === "App" && hasInstalledPackage(absRoot, "expo")) {
        return { kind: "expo-app-entry", appComponentPath: hit, mainModuleName: "index" };
      }
      return { kind: "file", path: hit, mainModuleName: candidate };
    }
  }

  throw new Error(
    `vite-native: could not locate an entry file in ${absRoot}. Set "main" in package.json, pass entryFile, or create index.js / index.ts.`,
  );
}

/** Metro runs these polyfills before the app's own entry. */
export function generateReactNativeVirtualEntry(options: ResolvedNativeOptions): string {
  const entry = resolveAppEntry(options.root, options.platform, options.entryFile);
  const lines: string[] = [
    `require("@react-native/js-polyfills/console.js");`,
    `require("@react-native/js-polyfills/error-guard.js");`,
    `require("react-native/Libraries/Core/InitializeCore.js");`,
  ];

  // Expo 58 and later add this one.
  if (resolveFromApp(options.root, "expo/virtual/streams.js")) {
    lines.push(`require("expo/virtual/streams.js");`);
  }

  if (entry.kind === "expo-app-entry") {
    lines.push(
      `const registerRootComponent = require("expo/src/launch/registerRootComponent").default || require("expo/src/launch/registerRootComponent");`,
      `const AppMod = require(${JSON.stringify(entry.appComponentPath)});`,
      `registerRootComponent(AppMod.default || AppMod);`,
    );
  } else {
    lines.push(`require(${JSON.stringify(entry.path)});`);
  }

  return `${lines.join("\n")}\n`;
}

export function resolveMainModuleName(root: string, platform: NativePlatform, explicitEntry?: string): string {
  try {
    return resolveAppEntry(root, platform, explicitEntry).mainModuleName;
  } catch {
    return "index";
  }
}
