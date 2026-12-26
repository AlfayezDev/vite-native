import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { createBabelPluginResolver, findBabelCore } from "../core/babel.ts";
import { findHermesc } from "../core/hermes.ts";
import { hasInstalledPackage } from "../core/installed.ts";
import { readReactNativeVersion } from "../core/options.ts";
import { resolveAppEntry } from "../react-native/entry.ts";
import { metroScripts } from "./scripts.ts";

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
    const { scripts = {} } = req("./package.json") as { scripts?: Record<string, string> };
    const left = metroScripts(scripts);
    if (left.length > 0) {
      warn("package.json", `scripts that use Metro: ${left.join(", ")}. \`vite-native init\` changes those it can`);
    }
  } else {
    console.log("  [info] expo: not installed");
  }

  if (!findBabelCore(absRoot)) {
    warn("@babel/core", "not installed. React Native's own files need it, because they have Flow types");
  }
  if (!createBabelPluginResolver(absRoot)("react-refresh/babel")) {
    warn("react-refresh", "not installed. Fast Refresh needs it. Expo brings it along");
  }

  for (const name of ["metro.config.js", "metro.config.cjs", "metro.config.ts"]) {
    const metroPath = join(absRoot, name);
    if (!existsSync(metroPath)) continue;
    const text = readFileSync(metroPath, "utf8");
    if (text.includes("react-native-svg-transformer")) {
      warn(
        name,
        "uses `react-native-svg-transformer`. Add an SVG plugin such as `vite-plugin-svgr` to `vite.config.ts` instead",
      );
    }
    for (const [call, library] of [
      ["withNativeWind", "NativeWind"],
      ["withUniwindConfig", "Uniwind"],
    ]) {
      if (text.includes(call!)) warn(name, `uses \`${call}\`. ${library} needs Metro, so it is not supported yet`);
    }
    if (text.includes("assetExts")) {
      warn(name, "sets `resolver.assetExts`. Set `viteNative({ assetExtensions: [...] })` instead");
    }
    if (/unstable_conditionNames|resolverMainFields/.test(text)) {
      warn(
        name,
        "chooses which files of packages are used. Set the same in `viteNative({ resolve: { conditions, mainFields } })`",
      );
    }
  }

  const gradlePath = join(absRoot, "android", "app", "build.gradle");
  if (existsSync(gradlePath)) {
    const text = readFileSync(gradlePath, "utf8");
    if (text.includes("vite-native")) console.log("  [ok]   android/app/build.gradle: uses vite-native");
    else
      warn(
        "android/app/build.gradle",
        "still uses Metro. Run `vite-native init`, or `npx expo prebuild` with the Expo plugin",
      );
  }
  const xcodeEnvPath = join(absRoot, "ios", ".xcode.env.local");
  if (existsSync(join(absRoot, "ios"))) {
    const text = existsSync(xcodeEnvPath) ? readFileSync(xcodeEnvPath, "utf8") : "";
    if (text.includes("vite-native")) console.log("  [ok]   ios/.xcode.env.local: uses vite-native");
    else
      warn(
        "ios/.xcode.env.local",
        "still uses Metro. Run `vite-native init`, or `npx expo prebuild` with the Expo plugin",
      );
  }

  return failures > 0 ? 1 : 0;
}
