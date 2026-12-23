import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { NativePlatform, ResolvedNativeOptions } from "../core/adapter.ts";

const VIRTUAL_METRO_ENTRY_RE = /(?:\.expo[\\/]\.virtual-metro-entry|index\.bundle$)/;

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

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
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { main?: unknown };
    return typeof pkg.main === "string" && pkg.main.trim().length > 0 ? pkg.main.trim() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Resolves the React Native / Expo entry file matching `@expo/config/paths` and RN CLI order:
 * explicit `entryFile` -> `package.json` `main` -> `index.<platform>` -> `index.native` -> `index`.
 * Detects `expo/AppEntry` and maps directly to `<root>/App` so strict pnpm / monorepo layouts never break `../../App`.
 */
export function resolveAppEntry(root: string, platform: NativePlatform, explicitEntry?: string): ResolvedAppEntry {
  const absRoot = resolve(root);
  const req = createRequire(join(absRoot, "package.json"));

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
    try {
      const resolved = req.resolve(spec);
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
    } catch {
      /* fall through */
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
      if (candidate === "App") {
        // Bare `App.tsx` with `expo` installed uses `registerRootComponent`.
        try {
          req.resolve("expo/package.json");
          return { kind: "expo-app-entry", appComponentPath: hit, mainModuleName: "index" };
        } catch {
          /* plain file entry */
        }
      }
      return { kind: "file", path: hit, mainModuleName: candidate };
    }
  }

  throw new Error(
    `vite-native: could not locate an entry file in ${absRoot}. Set "main" in package.json, pass entryFile, or create index.js / index.ts.`,
  );
}

function tryResolveOptional(root: string, specifier: string): string | undefined {
  try {
    return createRequire(join(resolve(root), "package.json")).resolve(specifier);
  } catch {
    return undefined;
  }
}

/**
 * Generates the virtual React Native entry module:
 * 1. `@react-native/js-polyfills` (console + error-guard)
 * 2. `react-native/Libraries/Core/InitializeCore.js` (installs timers, fetch, LogBox, AppRegistry, `global.__ReactRefresh`)
 * 3. Expo runtime polyfills when installed (`expo/virtual/streams.js` for `ReadableStream`, `expo/build/winter`)
 * 4. User app entry (`index.js`, `expo-router/entry`, or pnpm-safe `expo/AppEntry`)
 */
export function generateReactNativeVirtualEntry(options: ResolvedNativeOptions): string {
  const entry = resolveAppEntry(options.root, options.platform, options.entryFile);
  const lines: string[] = [
    `require("@react-native/js-polyfills/console.js");`,
    `require("@react-native/js-polyfills/error-guard.js");`,
    `require("react-native/Libraries/Core/InitializeCore.js");`,
  ];

  // Expo 58+ expects `expo/virtual/streams.js` (ReadableStream/WritableStream) and `expo/build/winter`
  // before user modules run (in Metro these are injected by `@expo/metro-config`).
  if (tryResolveOptional(options.root, "expo/virtual/streams.js")) {
    lines.push(`require("expo/virtual/streams.js");`);
  }
  if (tryResolveOptional(options.root, "expo/build/winter")) {
    lines.push(`require("expo/build/winter");`);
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

export function resolvePackageRootSafe(projectRoot: string, pkgName: string): string | undefined {
  try {
    return dirname(createRequire(join(resolve(projectRoot), "package.json")).resolve(`${pkgName}/package.json`));
  } catch {
    return undefined;
  }
}
