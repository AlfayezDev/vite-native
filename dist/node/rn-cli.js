import {
  startNativeDevServer
} from "./chunks/chunk-WJ3LPNZF.js";
import {
  buildNativeBundle
} from "./chunks/chunk-G4SLGEVW.js";
import {
  validatePort
} from "./chunks/chunk-4M3FS5S4.js";
import {
  assertNativePlatform
} from "./chunks/chunk-E73TPFPB.js";
import "./chunks/chunk-PVV2QCUA.js";

// src/plugins/rn-cli.ts
import { resolve } from "node:path";
async function runRnCliStart(_argv, config, args) {
  const root = resolve(config?.root ?? process.cwd());
  const port = args.port !== void 0 ? validatePort(args.port, "--port") : 8081;
  const srv = await startNativeDevServer({
    root,
    port,
    host: args.host ?? true,
    resetCache: Boolean(args.resetCache)
  });
  console.log(`vite-native (Vite 8 · Rolldown + Hermes)
  ready on ${srv.url}`);
  const stop = async () => {
    await srv.close();
    process.exit(0);
  };
  process.once("SIGINT", () => {
    void stop();
  });
  process.once("SIGTERM", () => {
    void stop();
  });
  await new Promise(() => {
  });
}
async function runRnCliBundle(_argv, config, args) {
  const root = resolve(config?.root ?? process.cwd());
  const platform = assertNativePlatform(args.platform ?? "android", "vite-bundle");
  const dev = Boolean(args.dev);
  const bytecode = args.bytecode ?? args.bundleOutput?.endsWith(".hbc") ?? false;
  const result = await buildNativeBundle({
    root,
    platform,
    dev,
    minify: args.minify ?? !dev,
    bytecode,
    entryFile: args.entryFile,
    bundleOutput: args.bundleOutput,
    sourcemapOutput: args.sourcemapOutput,
    assetsDest: args.assetsDest,
    resetCache: Boolean(args.resetCache)
  });
  console.log(
    `vite-native bundle -> ${result.bundlePath} (${result.moduleCount} modules, ${Math.round(result.totalMs)}ms)`
  );
}
export {
  runRnCliBundle,
  runRnCliStart
};
