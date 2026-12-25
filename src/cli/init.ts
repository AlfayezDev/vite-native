import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { applyGradleViteBundler, applyXcodeViteEnv, PACKAGE_NAME } from "../plugins/expo.ts";

export function runInit(projectRoot: string, args: readonly string[] = []): number {
  const absRoot = resolve(projectRoot);
  const actions: string[] = [];

  const appJsonPath = join(absRoot, "app.json");
  if (existsSync(appJsonPath)) {
    try {
      const json = JSON.parse(readFileSync(appJsonPath, "utf8")) as { expo?: { plugins?: unknown[] } };
      if (json.expo) {
        const plugins = Array.isArray(json.expo.plugins) ? json.expo.plugins : [];
        const hasPlugin = plugins.some((p) => p === PACKAGE_NAME || (Array.isArray(p) && p[0] === PACKAGE_NAME));
        if (!hasPlugin) {
          json.expo.plugins = [...plugins, PACKAGE_NAME];
          writeFileSync(appJsonPath, `${JSON.stringify(json, null, 2)}\n`);
          actions.push(`Added "${PACKAGE_NAME}" to app.json expo.plugins`);
        }
      }
    } catch {
      /* skip non-standard app.json */
    }
  }

  const gradlePath = join(absRoot, "android", "app", "build.gradle");
  if (existsSync(gradlePath)) {
    const before = readFileSync(gradlePath, "utf8");
    const after = applyGradleViteBundler(before, true);
    if (after !== before) {
      writeFileSync(gradlePath, after);
      actions.push("Patched android/app/build.gradle react { cliFile, bundleCommand }");
    }
  }

  const iosDir = join(absRoot, "ios");
  if (existsSync(iosDir)) {
    const envPath = join(iosDir, ".xcode.env.local");
    const before = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
    const after = applyXcodeViteEnv(before, true);
    if (after !== before) {
      writeFileSync(envPath, after);
      actions.push("Updated ios/.xcode.env.local (CLI_PATH, BUNDLE_COMMAND)");
    }
  }

  const hasViteConfig = ["vite.config.ts", "vite.config.mts", "vite.config.js", "vite.config.mjs"].some((f) =>
    existsSync(join(absRoot, f)),
  );
  if (!hasViteConfig && args.includes("--vite-config")) {
    writeFileSync(
      join(absRoot, "vite.config.ts"),
      `import { defineConfig } from "vite";\nimport { viteNative } from "${PACKAGE_NAME}/vite";\n\nexport default defineConfig({\n  plugins: [viteNative()],\n});\n`,
    );
    actions.push("Created vite.config.ts");
  }

  if (actions.length === 0) {
    console.log("vite-native init: project is already configured (nothing changed).");
  } else {
    for (const line of actions) console.log(`  + ${line}`);
  }
  return 0;
}
