import { resolve } from "node:path";
import { startNativeDevServer } from "../core/dev-server.ts";
import { buildNativeBundle } from "../core/hermes.ts";
import { validatePort } from "../types/config.ts";
import { assertNativePlatform } from "../types/protocol.ts";

export type RnCliConfig = { readonly root?: string };

export type RnCliStartArgs = {
  readonly port?: number;
  readonly host?: string;
  readonly resetCache?: boolean;
};

export type RnCliBundleArgs = {
  readonly entryFile?: string;
  readonly platform?: string;
  readonly dev?: boolean;
  readonly minify?: boolean;
  readonly bundleOutput?: string;
  readonly sourcemapOutput?: string;
  readonly assetsDest?: string;
  readonly bytecode?: boolean;
  readonly resetCache?: boolean;
};

export async function runRnCliStart(
  _argv: readonly string[],
  config: RnCliConfig,
  args: RnCliStartArgs,
): Promise<void> {
  const root = resolve(config?.root ?? process.cwd());
  const port = args.port !== undefined ? validatePort(args.port, "--port") : 8081;
  const srv = await startNativeDevServer({
    root,
    port,
    host: args.host ?? true,
    resetCache: Boolean(args.resetCache),
  });
  console.log(`vite-native (Vite 8 · Rolldown + Hermes)\n  ready on ${srv.url}`);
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
  await new Promise(() => {});
}

export async function runRnCliBundle(
  _argv: readonly string[],
  config: RnCliConfig,
  args: RnCliBundleArgs,
): Promise<void> {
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
    resetCache: Boolean(args.resetCache),
  });
  console.log(
    `vite-native bundle -> ${result.bundlePath} (${result.moduleCount} modules, ${Math.round(result.totalMs)}ms)`,
  );
}
