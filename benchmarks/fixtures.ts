import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const repoRoot = resolve(import.meta.dirname, "..");

const PNG_2X2 = Buffer.from(
  "89504e470d0a1a0a0000000d494844520000000200000002080600000072b60d240000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

export type BenchmarkTier = "starter" | "medium";

export type BenchmarkFixture = {
  readonly tier: BenchmarkTier;
  readonly root: string;
  readonly metroCacheDir: string;
  readonly viteCacheDir: string;
  readonly leafComponentPath: string;
  readonly sharedUtilPath: string;
  readonly appRoutesDir: string;
  readonly userModuleCount: number;
  cleanup(): void;
};

function resolvePkgDir(anchor: string, pkgName: string): string | undefined {
  try {
    return dirname(createRequire(anchor).resolve(`${pkgName}/package.json`));
  } catch {
    return undefined;
  }
}

function linkBenchmarkNodeModules(targetDir: string): void {
  const nm = join(targetDir, "node_modules");
  mkdirSync(nm, { recursive: true });
  const repoNm = join(repoRoot, "node_modules");

  // Link every top-level entry from repo node_modules (including `.pnpm`, scopes, and packages)
  for (const entry of readdirSync(repoNm)) {
    if (entry === ".bin") continue;
    try {
      symlinkSync(join(repoNm, entry), join(nm, entry));
    } catch {
      /* ignore existing */
    }
  }

  // Expose Expo's transitive Metro/Babel packages directly at top-level so Metro & Babel resolve them cleanly under pnpm.
  const expoPkg = createRequire(join(repoRoot, "package.json")).resolve("expo/package.json");
  const extras = ["babel-preset-expo", "@expo/metro-config", "@expo/metro", "@expo/cli", "metro-cache"];
  for (const pkg of extras) {
    const target = resolvePkgDir(expoPkg, pkg);
    if (!target) continue;
    const dest = join(nm, pkg);
    if (existsSync(dest)) continue;
    mkdirSync(dirname(dest), { recursive: true });
    try {
      symlinkSync(target, dest);
    } catch {
      /* ignore */
    }
  }
}

/**
 * Generates an apples-to-apples Expo + React Native 0.89 fixture runnable by BOTH
 * Metro (`expo export:embed` / `@expo/metro`) and `vite-native`.
 */
export function createBenchmarkFixture(tier: BenchmarkTier): BenchmarkFixture {
  const root = mkdtempSync(join(tmpdir(), `vn-bench-${tier}-`));
  const metroCacheDir = join(root, ".metro-cache");
  const viteCacheDir = join(root, ".vite-native", "cache");

  writeFileSync(
    join(root, "package.json"),
    JSON.stringify(
      {
        name: `bench-${tier}`,
        private: true,
        main: "index.js",
      },
      null,
      2,
    ),
  );

  writeFileSync(
    join(root, "app.json"),
    JSON.stringify(
      {
        expo: {
          name: `Bench${tier}`,
          slug: `bench-${tier}`,
          sdkVersion: "59.0.0",
        },
      },
      null,
      2,
    ),
  );

  writeFileSync(
    join(root, "babel.config.js"),
    `module.exports = function (api) {\n  api.cache(true);\n  return { presets: ["babel-preset-expo"] };\n};\n`,
  );

  const expoPkg = createRequire(join(repoRoot, "package.json")).resolve("expo/package.json");
  const metroCachePath = createRequire(expoPkg).resolve("@expo/metro/metro-cache");

  // Use an isolated per-fixture FileStore cache so cold/warm measurements are deterministic and never leak to /tmp.
  writeFileSync(
    join(root, "metro.config.js"),
    `const { getDefaultConfig } = require("expo/metro-config");
const { FileStore } = require(${JSON.stringify(metroCachePath)});
const config = getDefaultConfig(__dirname);
config.cacheStores = [new FileStore({ root: ${JSON.stringify(metroCacheDir)} })];
config.watchFolders = [${JSON.stringify(join(repoRoot, "node_modules"))}];
config.resolver.unstable_enableSymlinks = true;
module.exports = config;
`,
  );

  linkBenchmarkNodeModules(root);
  writeFileSync(
    join(root, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, jsx: "react-jsx" } }, null, 2),
  );
  // Satisfy Expo CLI's startup TypeScript check without requiring extra devDeps.
  if (!existsSync(join(root, "node_modules", "@types", "react"))) {
    mkdirSync(join(root, "node_modules", "@types", "react"), { recursive: true });
    writeFileSync(
      join(root, "node_modules", "@types", "react", "package.json"),
      JSON.stringify({ name: "@types/react", version: "19.3.0" }),
    );
  }

  mkdirSync(join(root, "assets"), { recursive: true });
  mkdirSync(join(root, "src", "components"), { recursive: true });
  mkdirSync(join(root, "src", "utils"), { recursive: true });
  mkdirSync(join(root, "src", "screens"), { recursive: true });
  mkdirSync(join(root, "app"), { recursive: true });

  const assetCount = tier === "starter" ? 2 : 10;
  for (let i = 0; i < assetCount; i++) {
    writeFileSync(join(root, "assets", `img${i}@2x.png`), PNG_2X2);
  }

  let userModuleCount = 0;

  // Shared utility module (also used as HMR propagation target)
  const sharedUtilPath = join(root, "src", "utils", "shared.ts");
  writeFileSync(
    sharedUtilPath,
    `export const APP_TITLE = "BENCH_TITLE_V1";
export function formatBadge(index: number, label: string): string {
  return \`#\${index}-\${label}-\${APP_TITLE}\`;
}
`,
  );
  userModuleCount++;

  // Leaf component (also used as HMR leaf component target)
  const leafComponentPath = join(root, "src", "components", "LeafBanner.tsx");
  writeFileSync(
    leafComponentPath,
    `import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { formatBadge } from "../utils/shared";

const styles = StyleSheet.create({
  box: { padding: Platform.select({ ios: 14, android: 12, default: 10 }), borderRadius: 8 },
  text: { fontSize: 16, fontWeight: "600" },
});

export function LeafBanner({ index = 0 }: { index?: number }) {
  const [count, setCount] = useState(0);
  return (
    <View style={styles.box}>
      <Pressable onPress={() => setCount((c) => c + 1)}>
        <Text style={styles.text}>{formatBadge(index, "LEAF_V1")}: {count}</Text>
      </Pressable>
    </View>
  );
}
`,
  );
  userModuleCount++;

  const utilCount = tier === "starter" ? 3 : 100;
  const compCount = tier === "starter" ? 4 : 150;
  const screenCount = tier === "starter" ? 3 : 100;
  const barrelCount = tier === "starter" ? 1 : 50;

  for (let i = 0; i < utilCount; i++) {
    writeFileSync(
      join(root, "src", "utils", `u${i}.ts`),
      `import { formatBadge } from "./shared";
export interface Metric${i} { id: number; label: string; score: number; }
export function computeMetric${i}(seed: number): Metric${i} {
  const score = (seed * ${(i % 17) + 3} + ${i}) % 1000;
  return { id: ${i}, label: formatBadge(${i}, "M" + score), score };
}
`,
    );
    userModuleCount++;
  }

  for (let i = 0; i < compCount; i++) {
    const utilIdx = i % utilCount;
    const assetIdx = i % assetCount;
    writeFileSync(
      join(root, "src", "components", `Card${i}.tsx`),
      `import { useMemo, useState } from "react";
import { Image, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { computeMetric${utilIdx} } from "../utils/u${utilIdx}";
const icon${i} = require("../../assets/img${assetIdx}.png");

const s = StyleSheet.create({
  card: { padding: Platform.select({ ios: 12, android: 8, default: 10 }), marginBottom: 6 },
  title: { fontSize: 14 },
});

export function Card${i}({ seed = ${i} }: { seed?: number }) {
  const [clicks, setClicks] = useState(0);
  const metric = useMemo(() => computeMetric${utilIdx}(seed + clicks), [seed, clicks]);
  return (
    <View style={s.card}>
      <Image source={icon${i}} />
      <Pressable onPress={() => setClicks((c) => c + 1)}>
        <Text style={s.title}>{metric.label} ({metric.score})</Text>
      </Pressable>
    </View>
  );
}
`,
    );
    userModuleCount++;
  }

  for (let i = 0; i < barrelCount; i++) {
    const c1 = (i * 3) % compCount;
    const c2 = (i * 3 + 1) % compCount;
    const c3 = (i * 3 + 2) % compCount;
    const lines = new Set([
      `export { Card${c1} } from "../components/Card${c1}";`,
      `export { Card${c2} } from "../components/Card${c2}";`,
      `export { Card${c3} } from "../components/Card${c3}";`,
    ]);
    writeFileSync(join(root, "src", "screens", `barrel${i}.ts`), `${[...lines].join("\n")}\n`);
    userModuleCount++;
  }

  for (let i = 0; i < screenCount; i++) {
    const bIdx = i % barrelCount;
    const c1 = (bIdx * 3) % compCount;
    const c2 = (bIdx * 3 + 1) % compCount;
    writeFileSync(
      join(root, "app", `screen${i}.tsx`),
      `import { ScrollView, View } from "react-native";
import { LeafBanner } from "../src/components/LeafBanner";
import { Card${c1}, Card${c2} } from "../src/screens/barrel${bIdx}";

export default function Screen${i}() {
  return (
    <ScrollView>
      <View>
        <LeafBanner index={${i}} />
        <Card${c1} seed={${i}} />
        <Card${c2} seed={${i + 1}} />
      </View>
    </ScrollView>
  );
}
`,
    );
    userModuleCount++;
  }

  const screenImports = Array.from(
    { length: screenCount },
    (_, i) => `import Screen${i} from "./app/screen${i}";`,
  ).join("\n");
  const screenRefs = Array.from({ length: screenCount }, (_, i) => `Screen${i}`).join(", ");

  writeFileSync(
    join(root, "App.tsx"),
    `import { View } from "react-native";
import { LeafBanner } from "./src/components/LeafBanner";
${screenImports}

export const SCREENS = [${screenRefs}];

export default function App() {
  const First = SCREENS[0]!;
  return (
    <View>
      <LeafBanner index={0} />
      <First />
    </View>
  );
}
`,
  );
  userModuleCount++;

  writeFileSync(
    join(root, "index.js"),
    `import { AppRegistry } from "react-native";
import App from "./App";
AppRegistry.registerComponent("main", () => App);
`,
  );
  userModuleCount++;

  return {
    tier,
    root,
    metroCacheDir,
    viteCacheDir,
    leafComponentPath,
    sharedUtilPath,
    appRoutesDir: join(root, "app"),
    userModuleCount,
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}
