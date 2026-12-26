#!/usr/bin/env node
import { appRoot } from "../core/files.ts";
import { buildNativeBundle } from "../core/hermes.ts";
import { validatePort } from "../types/config.ts";
import { assertNativePlatform } from "../types/protocol.ts";
import { runBundleCli } from "./bundle.ts";
import { type DevOptions, exitAfterFlush, isServing, runDev, startServer } from "./dev.ts";
import { runDoctor } from "./doctor.ts";
import { runExportCli } from "./export.ts";
import { readFlag } from "./flags.ts";
import { runInit } from "./init.ts";
import { runNativeLauncher, startsOwnServer } from "./launcher.ts";

const [command = "dev", ...args] = process.argv.slice(2);
const root = appRoot();

function devOptions(rawArgs: readonly string[]): DevOptions {
  const port = readFlag(rawArgs, "--port") ?? readFlag(rawArgs, "-p");
  return {
    root,
    port: port ? validatePort(Number(port), "--port") : undefined,
    host: readFlag(rawArgs, "--host"),
    entryFile: readFlag(rawArgs, "--entry-file"),
    resetCache: rawArgs.includes("--reset-cache"),
  };
}

const wantsHelp = args.includes("--help") || args.includes("-h");
if (["help", "--help", "-h"].includes(command) || (wantsHelp && command !== "bundle" && command !== "export")) {
  console.log(`Usage: vite-native <command> [options]

  dev        Start the dev server on port 8081, for Android, iOS, Expo Go and development builds
  android    Start the dev server, then build and open the Android app
  ios        Start the dev server, then build and open the iOS app
  bundle     Bundle the app. Gradle and Xcode run this for release builds
  build      Bundle the app to Hermes bytecode, without Gradle or Xcode
  export     Export an update for expo-updates
  init       Set up the app, and make its own commands use vite-native
  doctor     Check the versions and the setup of the app`);
  await exitAfterFlush(0);
}

if (command === "bundle") {
  await exitAfterFlush(await runBundleCli(root, args));
}

if (command === "export") {
  await exitAfterFlush(await runExportCli(root, args));
}

if (command === "init") {
  await exitAfterFlush(runInit(root, args));
}

if (command === "doctor") {
  await exitAfterFlush(runDoctor(root));
}

if (command === "build") {
  const platform = assertNativePlatform(readFlag(args, "--platform") ?? "android", "vite-native build");
  const result = await buildNativeBundle({
    root,
    platform,
    dev: args.includes("--dev"),
    bytecode: !args.includes("--no-bytecode"),
    entryFile: readFlag(args, "--entry-file"),
    outDir: readFlag(args, "--out-dir"),
    report: args.includes("--report"),
    keepJs: args.includes("--keep-js"),
    resetCache: args.includes("--reset-cache"),
  });
  const sizeMB = ((args.includes("--no-bytecode") ? result.jsBytes : result.hbcBytes) / 1_048_576).toFixed(2);
  console.log(
    `vite-native build (${platform} · ${sizeMB} MB · ${result.moduleCount} modules · ${result.assetCount} assets · ${Math.round(result.totalMs)}ms) -> ${result.bundlePath}`,
  );
  await exitAfterFlush(0);
}

if (command === "android" || command === "ios") {
  let viteServer: { close(): Promise<void> } | undefined;
  const options = devOptions(args);
  if (startsOwnServer(args) && (await isServing(options))) {
    console.log("vite-native: the dev server of this app is already running. Its logs stay in the other window");
  } else if (startsOwnServer(args)) {
    const srv = await startServer(options);
    viteServer = srv;
    console.log(`vite-native: dev server listening on ${srv.url}`);
  }
  const child = await runNativeLauncher(root, command, args);
  const stop = () => {
    child.kill("SIGINT");
    void viteServer?.close();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", () => {
    child.kill("SIGTERM");
    void viteServer?.close();
  });
  child.once("error", (error) => {
    console.error(error);
    void viteServer?.close();
    process.exitCode = 1;
  });
  child.once("exit", (code) => {
    process.exitCode = code ?? 1;
    if (code !== 0) void viteServer?.close();
  });
} else if (command === "dev" || command === "start") {
  await runDev(devOptions(args));
} else {
  throw new Error(`Unknown command: ${command}. Run \`vite-native --help\` for the list.`);
}
