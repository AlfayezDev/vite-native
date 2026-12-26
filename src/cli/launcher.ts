import { type ChildProcess, execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { NativePlatform } from "../core/adapter.ts";
import { hasInstalledPackage, resolveFromApp } from "../core/installed.ts";
import { readExpoConfig } from "../react-native/expo-router.ts";
import { readFlag } from "./flags.ts";

const run = promisify(execFile);

type OpenOnDevice = () => Promise<void>;

const OWN_FLAGS_WITH_VALUE = ["--host", "--entry-file"];

export const startsOwnServer = (args: readonly string[]): boolean =>
  !args.includes("--no-bundler") && !args.includes("--no-packager");

/** The arguments of `vite-native ios|android` to pass on to `expo run:*` or `react-native run-*`. */
export function launcherArgs(args: readonly string[], isExpo: boolean): string[] {
  // Both reject flags they don't know.
  const passed = args.filter(
    (arg, i) =>
      arg !== "--reset-cache" &&
      !OWN_FLAGS_WITH_VALUE.some((flag) => arg === flag || args[i - 1] === flag || arg.startsWith(`${flag}=`)),
  );
  if (!startsOwnServer(args)) return passed;
  if (!isExpo) return [...passed, "--no-packager"];
  // Expo rejects `--port` with `--no-bundler`. With `--port` alone, it reuses the server this project already runs there.
  const hasPort = passed.some((arg) => arg === "-p" || arg === "--port" || arg.startsWith("--port="));
  return hasPort ? passed : [...passed, "--no-bundler"];
}

/** The address that a phone in the same network reaches. Expo's CLI finds it the same way, so Docker or a VPN does not get in between. */
export async function detectLanIp(): Promise<string | undefined> {
  const override = process.env.REACT_NATIVE_PACKAGER_HOSTNAME?.trim();
  if (override) return override;
  // It has no export for `import`.
  const { lanNetwork } = createRequire(import.meta.url)("lan-network") as typeof import("lan-network");
  const { address, internal } = await lanNetwork();
  return internal ? undefined : address;
}

/** The app's own CLI, without npx: Windows cannot spawn that, and npm refuses to run in a project that asks for pnpm. */
export function nativeCli(root: string, isExpo: boolean): string {
  const [name, bin] = isExpo ? ["expo", "bin/cli"] : ["react-native", "cli.js"];
  const manifest = resolveFromApp(root, `${name}/package.json`);
  if (!manifest) throw new Error(`vite-native: ${name} is not installed`);
  return join(dirname(manifest), bin!);
}

/** Builds the app with Expo's CLI or React Native's, and opens it. */
export async function runNativeLauncher(
  root: string,
  platform: NativePlatform,
  args: readonly string[],
): Promise<ChildProcess> {
  const isExpo = hasInstalledPackage(root, "expo");
  const command = isExpo ? `run:${platform}` : `run-${platform}`;
  const env = { ...process.env };
  const port = readFlag(args, "--port") ?? readFlag(args, "-p");
  if (port && port !== "8081") {
    Object.assign(env, { VITE_NATIVE_PORT: port, VITE_NATIVE_LAN_IP: (await detectLanIp()) ?? "" });
  }
  const cliArgs = [nativeCli(root, isExpo), command, ...launcherArgs(args, isExpo)];
  return spawn(process.execPath, cliArgs, { cwd: root, stdio: "inherit", env });
}

/** The link that opens an Expo app with this dev server: in its development build, or else in Expo Go. */
export function expoLink(root: string, host: string): string | undefined {
  if (!hasInstalledPackage(root, "expo")) return undefined;
  if (!hasInstalledPackage(root, "expo-dev-client")) return `exp://${host}`;
  // The scheme that the config plugin of expo-dev-client adds to the app.
  const slug = String(readExpoConfig(root)?.slug ?? "").replace(/[^A-Za-z0-9+\-.]/g, "");
  return `exp+${slug.toLowerCase()}://expo-development-client/?url=${encodeURIComponent(`http://${host}`)}`;
}

function findAdb(): string {
  const home = homedir();
  const sdks = [
    process.env.ANDROID_HOME,
    join(home, "Library/Android/sdk"),
    join(home, "Android/Sdk"),
    join(home, "AppData/Local/Android/Sdk"),
  ];
  const adb = process.platform === "win32" ? "adb.exe" : "adb";
  return sdks.map((sdk) => join(sdk ?? "", "platform-tools", adb)).find(existsSync) ?? adb;
}

async function androidDevices(link: string, port: number): Promise<OpenOnDevice[]> {
  const adb = findAdb();
  const { stdout } = await run(adb, ["devices"]);
  return [...stdout.matchAll(/^(\S+)\tdevice$/gm)].map(([, device = ""]) => async () => {
    await run(adb, ["-s", device, "reverse", `tcp:${port}`, `tcp:${port}`]);
    const start = await run(adb, ["-s", device, "shell", `am start -a android.intent.action.VIEW -d '${link}'`]);
    if (/Error/.test(start.stdout + start.stderr)) throw new Error(start.stderr);
  });
}

async function iosSimulators(root: string, link: string): Promise<OpenOnDevice[]> {
  const simctl = (...args: string[]) => run("xcrun", ["simctl", ...args]);
  const { ios } = (readExpoConfig(root) ?? {}) as { ios?: { bundleIdentifier?: string } };
  const appId = link.startsWith("exp:") ? "host.exp.Exponent" : ios?.bundleIdentifier;
  const { stdout } = await simctl("list", "devices", "booted");
  return [...stdout.matchAll(/\(([\dA-F-]{36})\) \(Booted\)/g)].map(([, device = ""]) => async () => {
    if (appId) {
      await simctl("get_app_container", device, appId);
      // iOS asks before it opens a link in an app, unless this says that it may.
      const key = `com.apple.CoreSimulator.CoreSimulatorBridge-->${link.split(":")[0]}`;
      await simctl("spawn", device, "defaults", "write", "com.apple.launchservices.schemeapproval", key, appId);
    }
    await simctl("openurl", device, link);
  });
}

/** Opens the app on the first device or simulator that has it. React Native's CLI builds it too, as it does with Metro. */
export async function openApp(root: string, platform: NativePlatform, port: number): Promise<void> {
  const link = expoLink(root, `localhost:${port}`);
  if (!link) {
    await runNativeLauncher(root, platform, ["--port", String(port)]);
    return;
  }
  const fail = (reason: string) =>
    console.log(`  [vite-native] ${reason}. \`vite-native ${platform}\` builds the app and opens it`);
  try {
    const devices = await (platform === "android" ? androidDevices(link, port) : iosSimulators(root, link));
    if (devices.length === 0)
      return fail(`no ${platform === "android" ? "Android device" : "iOS simulator"} is running`);
    for (const open of devices) {
      const opened = await open().then(
        () => true,
        () => false,
      );
      if (opened) return;
    }
    fail("the app is not installed yet");
  } catch {
    fail(`could not find ${platform === "android" ? "adb, which comes with the Android SDK" : "Xcode"}`);
  }
}
