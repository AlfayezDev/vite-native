import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { build } from "esbuild";

const packageRoot = resolve(import.meta.dirname, "..");
const outDir = join(packageRoot, "dist/node");
const typesDir = join(packageRoot, "dist/types");

type Entry = { name: string; source: string; format: "cjs" | "esm" };

const entries: readonly Entry[] = [
  { name: "index", source: "src/index.ts", format: "esm" },
  { name: "cli", source: "src/cli/index.ts", format: "esm" },
  { name: "vite-plugin", source: "src/plugins/vite.ts", format: "esm" },
  { name: "expo-plugin", source: "src/plugins/expo.ts", format: "cjs" },
  { name: "expo-updates-hook", source: "src/plugins/expo-updates-hook.ts", format: "cjs" },
  { name: "server", source: "src/core/dev-server.ts", format: "esm" },
  { name: "bundler", source: "src/core/hermes.ts", format: "esm" },
  { name: "adapter", source: "src/core/adapter.ts", format: "esm" },
  { name: "protocol", source: "src/types/protocol.ts", format: "esm" },
  { name: "babel-worker", source: "src/core/babel-worker.ts", format: "esm" },
  { name: "metro", source: "src/plugins/metro.ts", format: "cjs" },
  { name: "commands", source: "src/plugins/commands.ts", format: "cjs" },
  { name: "rn-cli", source: "src/plugins/rn-cli.ts", format: "esm" },
];

const executables = new Set(["cli.js"]);

const cjsMeta = {
  banner: { js: '"use strict";\nvar __importMetaUrl = require("node:url").pathToFileURL(__filename).href;' },
  define: {
    "import.meta.url": "__importMetaUrl",
    "import.meta.dirname": "__dirname",
    "import.meta.filename": "__filename",
  },
};

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

for (const format of ["cjs", "esm"] as const) {
  const group = entries.filter((e) => e.format === format);
  const result = await build({
    absWorkingDir: packageRoot,
    entryPoints: Object.fromEntries(group.map((e) => [e.name, e.source])),
    outdir: "dist/node",
    outExtension: { ".js": format === "cjs" ? ".cjs" : ".js" },
    write: false,
    bundle: true,
    packages: "external",
    external: ["./rn-cli.js"],
    platform: "node",
    format,
    splitting: format === "esm",
    chunkNames: "chunks/[name]-[hash]",
    target: "node22",
    charset: "utf8",
    legalComments: "none",
    logLevel: "warning",
    ...(format === "cjs" ? cjsMeta : {}),
  });
  for (const file of result.outputFiles) {
    const rel = relative(outDir, file.path);
    const dest = join(outDir, rel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, file.text);
    if (executables.has(rel)) chmodSync(dest, 0o755);
    console.log(`dist/node/${rel}  ${Buffer.byteLength(file.text)} bytes`);
  }
}

rmSync(typesDir, { recursive: true, force: true });
const tscBin = join(packageRoot, "node_modules", ".bin", "tsc");
const tsc = spawnSync(tscBin, ["-p", "tsconfig.types.json"], { cwd: packageRoot, stdio: "inherit" });
if (tsc.status !== 0) {
  process.exit(tsc.status ?? 1);
}

const specifierRe = /((?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["'])(\.\.?\/[^"']*?)\.ts(["'])/g;
let dtsCount = 0;
for (const entry of readdirSync(typesDir, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith(".d.ts")) continue;
  const full = join(entry.parentPath, entry.name);
  const prev = readFileSync(full, "utf8");
  const next = prev.replace(specifierRe, "$1$2.js$3");
  if (next !== prev) writeFileSync(full, next);
  dtsCount++;
}
console.log(`dist/types/  ${dtsCount} files`);
