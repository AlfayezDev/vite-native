#!/usr/bin/env node
import { spawn } from "node:child_process";
import { networkInterfaces } from "node:os";
import { startNativeDevServer } from "../core/dev-server.ts";
import { buildNativeBundle } from "../core/hermes.ts";
import { hasInstalledPackage } from "../core/installed.ts";
import { validatePort } from "../types/config.ts";
import { assertNativePlatform } from "../types/protocol.ts";
import { runBundleCli } from "./bundle.ts";
import { runDoctor } from "./doctor.ts";
import { runExportCli } from "./export.ts";
import { readFlag } from "./flags.ts";
import { runInit } from "./init.ts";
import { launcherArgs, startsOwnServer } from "./launcher-args.ts";

const [command = "dev", ...args] = process.argv.slice(2);
const root = process.cwd();

async function exitAfterFlush(status: number): Promise<never> {
  for (const stream of [process.stdout, process.stderr]) {
    await new Promise<void>((done) => stream.write("", () => done()));
  }
  process.exit(status);
}

function detectLanIp(): string | undefined {
  const nets = networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const addr of list ?? []) {
      if (addr.family === "IPv4" && !addr.internal) return addr.address;
    }
  }
  return undefined;
}

const isLocalHost = (host: string | undefined): boolean =>
  host === "localhost" || host === "127.0.0.1" || host === "::1";

async function startServer(rawArgs: readonly string[]) {
  const rawPort = readFlag(rawArgs, "--port") ?? readFlag(rawArgs, "-p");
  try {
    return await startNativeDevServer({
      root,
      port: rawPort ? validatePort(Number(rawPort), "--port") : 8081,
      host: readFlag(rawArgs, "--host") ?? true,
      entryFile: readFlag(rawArgs, "--entry-file"),
      resetCache: rawArgs.includes("--reset-cache"),
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
    console.error((error as Error).message);
    return await exitAfterFlush(1);
  }
}

function runNativeLauncher(projectRoot: string, platform: "android" | "ios", extraArgs: readonly string[]) {
  const isExpo = hasInstalledPackage(projectRoot, "expo");
  const cliArgs = isExpo ? ["expo", `run:${platform}`] : ["react-native", `run-${platform}`];
  cliArgs.push(...launcherArgs(extraArgs, isExpo));
  const env = { ...process.env };
  const port = readFlag(extraArgs, "--port") ?? readFlag(extraArgs, "-p");
  if (port && port !== "8081") Object.assign(env, { VITE_NATIVE_PORT: port, VITE_NATIVE_LAN_IP: detectLanIp() ?? "" });
  return spawn("npx", cliArgs, { cwd: projectRoot, stdio: "inherit", env });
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
  init       Set up app.json, build.gradle and .xcode.env.local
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
  if (startsOwnServer(args)) {
    const srv = await startServer(args);
    viteServer = srv;
    console.log(`vite-native: dev server listening on ${srv.url}`);
  }
  const child = runNativeLauncher(root, command, args);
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
  const srv = await startServer(args);
  const lanIp = isLocalHost(readFlag(args, "--host")) ? undefined : detectLanIp();
  const isExpo = hasInstalledPackage(root, "expo");
  console.log("\n  vite-native\n");
  console.log(`  Local:   http://localhost:${srv.port}`);
  if (lanIp) {
    console.log(`  Network: http://${lanIp}:${srv.port}`);
    if (isExpo) console.log(`  Expo:    exp://${lanIp}:${srv.port}`);
  }
  console.log(`\n  Shortcuts: [r] reload · [d] dev menu · [c] clear · [q] quit\n`);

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
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (key: string) => {
      if (key === "\u0003" || key === "q") void stop();
      else if (key === "r") {
        console.log("  [vite-native] reloading connected devices...");
        srv.reloadAll();
      } else if (key === "d") {
        console.log("  [vite-native] opening the dev menu...");
        srv.openDevMenu();
      } else if (key === "c") console.clear();
    });
  }
  await new Promise(() => {});
} else {
  throw new Error(`Unknown command: ${command}. Run \`vite-native --help\` for the list.`);
}
