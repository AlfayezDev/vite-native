import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { findHermesc } from "../core/hermes.ts";
import { readReactNativeVersion } from "../core/options.ts";
import { resolveAppEntry } from "../react-native/entry.ts";

export function hasInstalledPackage(projectRoot: string, pkgName: string): boolean {
  try {
    createRequire(join(resolve(projectRoot), "package.json")).resolve(`${pkgName}/package.json`);
    return true;
  } catch {
    return false;
  }
}

export function runDoctor(projectRoot: string): number {
  const absRoot = resolve(projectRoot);
  const req = createRequire(join(absRoot, "package.json"));
  let failures = 0;

  const check = (label: string, fn: () => string) => {
    try {
      console.log(`  [ok]   ${label}: ${fn()}`);
    } catch (error) {
      failures++;
      console.log(`  [fail] ${label}: ${(error as Error).message}`);
    }
  };
  const warn = (label: string, msg: string) => console.log(`  [warn] ${label}: ${msg}`);

  console.log(`vite-native doctor (${absRoot})\n`);

  check("vite", () => {
    const pkg = req("vite/package.json") as { version: string };
    const major = Number(pkg.version.split(".")[0]);
    if (major < 8) throw new Error(`found Vite ${pkg.version}, Vite 8+ is required`);
    return `v${pkg.version}`;
  });
  check("react-native", () => {
    const version = readReactNativeVersion(absRoot);
    if (!version) throw new Error("not installed");
    return `v${version}`;
  });
  check("hermesc", () => findHermesc(absRoot));
  check("entry (android)", () => {
    const e = resolveAppEntry(absRoot, "android");
    return e.kind === "expo-app-entry" ? `expo/AppEntry -> ${e.appComponentPath}` : e.path;
  });

  if (hasInstalledPackage(absRoot, "expo")) {
    console.log("  [ok]   expo: installed");
  } else {
    console.log("  [info] expo: not installed (bare React Native mode)");
  }

  if (!hasInstalledPackage(absRoot, "@babel/core")) {
    warn(
      "@babel/core",
      "not installed — Flow stripping, RN codegen, Worklets, and Hermes loop transforms require `@babel/core`",
    );
  }
  if (!hasInstalledPackage(absRoot, "react-refresh")) {
    warn("react-refresh", "not installed — React Fast Refresh requires `react-refresh` (bundled with Expo)");
  }

  for (const name of ["metro.config.js", "metro.config.cjs", "metro.config.ts"]) {
    const metroPath = join(absRoot, name);
    if (!existsSync(metroPath)) continue;
    const text = readFileSync(metroPath, "utf8");
    if (text.includes("react-native-svg-transformer")) {
      warn(
        name,
        "uses `react-native-svg-transformer` -> add an SVG Vite plugin (e.g. `vite-plugin-svgr`) in `vite.config.ts`",
      );
    }
    if (text.includes("withNativeWind")) {
      warn(name, "uses `withNativeWind` -> NativeWind is not supported yet: it needs Metro");
    }
    if (text.includes("assetExts")) {
      warn(
        name,
        "customizes `resolver.assetExts` -> pass custom extensions via `viteNative({ assetExtensions: [...] })`",
      );
    }
    if (/unstable_conditionNames|resolverMainFields/.test(text)) {
      warn(
        name,
        "customizes which package files are used -> set the same in `viteNative({ resolve: { conditions, mainFields } })`",
      );
    }
  }

  const gradlePath = join(absRoot, "android", "app", "build.gradle");
  if (existsSync(gradlePath)) {
    const text = readFileSync(gradlePath, "utf8");
    if (text.includes("vite-native")) console.log("  [ok]   android/app/build.gradle: wired to vite-native");
    else
      warn(
        "android/app/build.gradle",
        "not wired yet — run `vite-native init` or `npx expo prebuild` with the Expo plugin",
      );
  }
  const xcodeEnvPath = join(absRoot, "ios", ".xcode.env.local");
  if (existsSync(join(absRoot, "ios"))) {
    const text = existsSync(xcodeEnvPath) ? readFileSync(xcodeEnvPath, "utf8") : "";
    if (text.includes("vite-native")) console.log("  [ok]   ios/.xcode.env.local: wired to vite-native");
    else
      warn(
        "ios/.xcode.env.local",
        "not wired yet — run `vite-native init` or `npx expo prebuild` with the Expo plugin",
      );
  }

  return failures > 0 ? 1 : 0;
}
