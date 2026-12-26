import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detectLanIp, expoLink, nativeCli, openApp } from "../../src/cli/launcher.ts";
import { onWindows, symlinkWorkspacePackages } from "../support/fixtures.ts";

const LINK = "exp+myapp2://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8090";

describe("Unit: opening the app from the dev server", () => {
  let root: string;
  let lines: string[];
  const { log } = console;
  const { ANDROID_HOME, PATH } = process.env;
  const calls = () => readFileSync(join(root, "calls"), "utf8").trim().split("\n");
  const tool = (path: string, script: string) => {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), `#!/bin/sh\necho "$@" >> "${root}/calls"\n${script}\n`);
    chmodSync(join(root, path), 0o755);
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "vn-open-"));
    symlinkWorkspacePackages(root, ["expo"]);
    writeFileSync(join(root, "package.json"), `{ "name": "app" }`);
    writeFileSync(
      join(root, "app.json"),
      JSON.stringify({ expo: { name: "My App", slug: "My App_2", ios: { bundleIdentifier: "dev.example.app" } } }),
    );
    mkdirSync(join(root, "node_modules/expo-dev-client"), { recursive: true });
    writeFileSync(join(root, "node_modules/expo-dev-client/package.json"), `{ "name": "expo-dev-client" }`);
    process.env.ANDROID_HOME = join(root, "sdk");
    process.env.PATH = `${join(root, "bin")}:${PATH}`;
    lines = [];
    console.log = (line: string) => void lines.push(line);
  });
  afterEach(() => {
    console.log = log;
    process.env.PATH = PATH;
    if (ANDROID_HOME === undefined) delete process.env.ANDROID_HOME;
    else process.env.ANDROID_HOME = ANDROID_HOME;
    rmSync(root, { recursive: true, force: true });
  });

  test("the link is for the development build if the app has one, and for Expo Go otherwise", () => {
    expect(expoLink(root, "localhost:8090")).toBe(LINK);
    const other = mkdtempSync(join(tmpdir(), "vn-open-go-"));
    symlinkWorkspacePackages(other, ["expo"]);
    expect(expoLink(other, "10.0.0.2:8081")).toBe("exp://10.0.0.2:8081");
    rmSync(other, { recursive: true });
    expect(expoLink(tmpdir(), "10.0.0.2:8081")).toBe(undefined);
  });

  test("the app's own CLI starts it, and the address can be set", async () => {
    expect(readFileSync(nativeCli(root, true), "utf8")).toContain("@expo/cli");
    expect(() => nativeCli(root, false)).toThrow("react-native is not installed");
    process.env.REACT_NATIVE_PACKAGER_HOSTNAME = "10.0.0.7";
    expect(await detectLanIp()).toBe("10.0.0.7");
    delete process.env.REACT_NATIVE_PACKAGER_HOSTNAME;
  });

  test.skipIf(onWindows)(
    "Android: the first device that has the app opens it, and reaches the server through its own port",
    async () => {
      tool(
        "sdk/platform-tools/adb",
        `case "$*" in
        devices) printf 'List of devices attached\\nphone\\tdevice\\nlocked\\tunauthorized\\nemulator-5554\\tdevice\\nother\\tdevice\\n' ;;
        *phone*am*) echo "Error: Activity not started, unable to resolve Intent" ;;
      esac`,
      );
      await openApp(root, "android", 8090);
      expect(calls()).toEqual([
        "devices",
        "-s phone reverse tcp:8090 tcp:8090",
        `-s phone shell am start -a android.intent.action.VIEW -d '${LINK}'`,
        "-s emulator-5554 reverse tcp:8090 tcp:8090",
        `-s emulator-5554 shell am start -a android.intent.action.VIEW -d '${LINK}'`,
      ]);
      expect(lines).toEqual([]);
    },
  );

  test.skipIf(onWindows)("iOS: the first simulator that has the app opens it, without asking", async () => {
    const [ipad, iphone] = ["1", "2"].map((digit) => `${digit.repeat(8)}-AAAA-BBBB-CCCC-${digit.repeat(12)}`);
    tool(
      "bin/xcrun",
      `case "$*" in
        *list*) printf '    iPad (10th generation) (${ipad}) (Booted) \\n    iPhone 17 (${iphone}) (Booted) \\n' ;;
        *get_app_container*${ipad}*) exit 2 ;;
      esac`,
    );
    await openApp(root, "ios", 8090);
    expect(calls()).toEqual([
      "simctl list devices booted",
      `simctl get_app_container ${ipad} dev.example.app`,
      `simctl get_app_container ${iphone} dev.example.app`,
      `simctl spawn ${iphone} defaults write com.apple.launchservices.schemeapproval com.apple.CoreSimulator.CoreSimulatorBridge-->exp+myapp2 dev.example.app`,
      `simctl openurl ${iphone} ${LINK}`,
    ]);
    expect(lines).toEqual([]);
  });

  test.skipIf(onWindows)("it says why nothing opened", async () => {
    tool("sdk/platform-tools/adb", "echo List of devices attached");
    await openApp(root, "android", 8090);
    expect(lines.pop()).toContain("no Android device is running. `vite-native android` builds the app");

    tool(
      "bin/xcrun",
      `case "$*" in *list*) echo "x (11111111-AAAA-BBBB-CCCC-111111111111) (Booted)" ;; *) exit 2 ;; esac`,
    );
    await openApp(root, "ios", 8090);
    expect(lines.pop()).toContain("the app is not installed yet");

    tool("bin/xcrun", "exit 72");
    await openApp(root, "ios", 8090);
    expect(lines.pop()).toContain("could not find Xcode");
  });
});
