import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AnyMap, originalPositionFor } from "@jridgewell/trace-mapping";
import { startNativeDevServer } from "../../src/core/dev-server.ts";
import {
  type ExpoUpdatesManifest,
  type HmrServerMessage,
  type LogLevel,
  type MessageSocketRpc,
  parseHmrServerMessage,
  type SymbolicateResponse,
} from "../../src/types/protocol.ts";
import { PNG_2X2, symlinkWorkspacePackages } from "../support/fixtures.ts";

function createFixtureApp(): string {
  const dir = mkdtempSync(join(tmpdir(), "vn-dev-protocol-"));
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "rn-expo-fixture", private: true, main: "expo/AppEntry.js" }),
  );
  writeFileSync(
    join(dir, "app.json"),
    JSON.stringify({ expo: { name: "FixtureApp", slug: "fixture-app", sdkVersion: "59.0.0" } }),
  );
  symlinkWorkspacePackages(dir, ["react", "react-native", "@react-native", "expo", "react-refresh", "ws", "vite"]);

  mkdirSync(join(dir, "assets"), { recursive: true });
  writeFileSync(join(dir, "assets/logo@2x.png"), PNG_2X2);
  writeFileSync(join(dir, "assets/plat-icon.png"), PNG_2X2);
  writeFileSync(join(dir, "assets/plat-icon.android.png"), Buffer.concat([PNG_2X2, Buffer.from("ANDROID")]));

  mkdirSync(join(dir, "app"), { recursive: true });
  writeFileSync(
    join(dir, "app/index.tsx"),
    `export default function HomeRoute() { return <div>HOME_ROUTE_V1</div>; }\n`,
  );

  mkdirSync(join(dir, "src"), { recursive: true });
  writeFileSync(join(dir, "src/platform-tag.android.ts"), `export const PLATFORM_TAG = "ANDROID_ONLY_MARKER";\n`);
  writeFileSync(join(dir, "src/platform-tag.ios.ts"), `export const PLATFORM_TAG = "IOS_ONLY_MARKER";\n`);
  writeFileSync(
    join(dir, "src/Greeting.tsx"),
    `import { PLATFORM_TAG } from "./platform-tag";
import logo from "../assets/logo.png";

export const MARKER = "GREETING_V1";
export function Greeting() {
  return <span>{PLATFORM_TAG}:{MARKER}:{logo}</span>;
}
`,
  );
  writeFileSync(
    join(dir, "App.tsx"),
    `import { Greeting } from "./src/Greeting";
const routesCtx = require.context(process.env.EXPO_ROUTER_APP_ROOT, true, /^\\.\\/.*\\.tsx$/);

export default function App() {
  const keys = routesCtx.keys();
  return <Greeting data-routes={keys.join(",")} />;
}
`,
  );
  return dir;
}

describe("Server: Vite 8 Native Dev Server (RN + Expo Go Manifest + Typed WS HMR + /message)", () => {
  test("serves /status, Expo Go manifests, isolated iOS/Android bundles, assets, symbolication, typed HMR & /message", async () => {
    const root = createFixtureApp();
    const deviceLogs: Array<{ platform: string; level: LogLevel; args: readonly string[] }> = [];
    const srv = await startNativeDevServer({
      root,
      port: 0,
      host: "127.0.0.1",
      devMiddleware: false,
      onDeviceLog(platform, level, args) {
        deviceLogs.push({ platform, level, args });
      },
    });

    try {
      const statusRes = await fetch(`${srv.url}/status`);
      expect(statusRes.status).toBe(200);
      expect(await statusRes.text()).toBe("packager-status:running");

      const mpRes = await fetch(`${srv.url}/`, {
        headers: { "expo-platform": "android", accept: "multipart/mixed, application/expo+json" },
      });
      expect(mpRes.status).toBe(200);
      expect(mpRes.headers.get("expo-protocol-version")).toBe("0");
      expect(mpRes.headers.get("content-type")).toContain("multipart/mixed; boundary=");
      const mpText = await mpRes.text();
      expect(mpText).toContain(`name="manifest"`);
      expect(mpText).toContain(`.bundle?platform=android&dev=true`);
      expect(mpText).toContain(`"slug":"fixture-app"`);

      const jsonManifestRes = await fetch(`${srv.url}/`, {
        headers: { "expo-platform": "ios", accept: "application/expo+json" },
      });
      expect(jsonManifestRes.status).toBe(200);
      const manifestObj = (await jsonManifestRes.json()) as ExpoUpdatesManifest;
      expect(manifestObj.launchAsset.url).toContain("platform=ios");
      expect(manifestObj.extra.expoGo.mainModuleName).toBe("index");

      const browserRes = await fetch(`${srv.url}/`, { headers: { accept: "text/html" } });
      expect(browserRes.headers.get("expo-protocol-version")).toBeNull();

      const [androidRes, iosRes] = await Promise.all([
        fetch(`${srv.url}/index.bundle?platform=android&dev=true`),
        fetch(`${srv.url}/.expo/.virtual-metro-entry.bundle?platform=ios&dev=true`),
      ]);
      expect(androidRes.status).toBe(200);
      expect(iosRes.status).toBe(200);
      const [androidCode, iosCode] = await Promise.all([androidRes.text(), iosRes.text()]);

      expect(androidCode).toContain("ANDROID_ONLY_MARKER");
      expect(androidCode).not.toContain("IOS_ONLY_MARKER");
      expect(iosCode).toContain("IOS_ONLY_MARKER");
      expect(iosCode).not.toContain("ANDROID_ONLY_MARKER");
      expect(androidCode).toContain("InitializeCore.js");
      expect(androidCode).toContain("__vite_native_hmr");
      expect(androidCode).not.toContain("metro-runtime/src/modules/HMRClient");
      expect(androidCode).toContain(`$RefreshReg$(`);
      expect(androidCode).toContain("HOME_ROUTE_V1");

      const assetRes = await fetch(`${srv.url}/assets/assets/logo.png?platform=android`);
      expect(assetRes.status).toBe(200);
      expect(Buffer.from(await assetRes.arrayBuffer()).equals(PNG_2X2)).toBe(true);

      const expoAssetRes = await fetch(`${srv.url}/assets?unstable_path=assets/plat-icon.png&platform=android`);
      expect(expoAssetRes.status).toBe(200);
      expect(Buffer.from(await expoAssetRes.arrayBuffer()).toString("latin1")).toContain("ANDROID");

      const markerIdx = androidCode.indexOf("GREETING_V1");
      expect(markerIdx).toBeGreaterThan(0);
      const markerLine = androidCode.slice(0, markerIdx).split("\n").length;
      const markerCol = markerIdx - (androidCode.lastIndexOf("\n", markerIdx) + 1);

      const mapRes = await fetch(`${srv.url}/index.bundle.map?platform=android`);
      expect(mapRes.status).toBe(200);
      const mapJson = (await mapRes.json()) as { version: number; sections?: unknown[] };
      expect(mapJson.version).toBe(3);
      expect(mapJson.sections!.length).toBeGreaterThan(5);
      const mapped = originalPositionFor(new AnyMap(mapJson as Parameters<typeof AnyMap>[0]), {
        line: markerLine,
        column: markerCol,
      });
      expect(mapped.source ?? "").toContain("Greeting.tsx");

      const symRes = await fetch(`${srv.url}/symbolicate?platform=android`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stack: [
            { file: `${srv.url}/index.bundle`, lineNumber: markerLine, column: markerCol, methodName: "Greeting" },
          ],
        }),
      });
      expect(symRes.status).toBe(200);
      const symBody = (await symRes.json()) as SymbolicateResponse;
      expect(symBody.stack[0]?.file ?? "").toContain("Greeting.tsx");

      // Bad /symbolicate payload returns 400 cleanly via runtime validator
      const badSymRes = await fetch(`${srv.url}/symbolicate?platform=android`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "not-valid-json",
      });
      expect(badSymRes.status).toBe(400);

      // Typed WebSocket HMR assertions through `parseHmrServerMessage`
      const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/__vite_native_hmr?platform=android`);
      const msgs: HmrServerMessage[] = [];
      const waiters: Array<(msg: HmrServerMessage) => void> = [];
      const nextMsg = (timeoutMs = 5000): Promise<HmrServerMessage> => {
        if (msgs.length > 0) return Promise.resolve(msgs.shift()!);
        return new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error("Timed out waiting for HMR WS message")), timeoutMs);
          waiters.push((m) => {
            clearTimeout(timer);
            res(m);
          });
        });
      };
      ws.addEventListener("message", (ev) => {
        const parsed = parseHmrServerMessage(String(ev.data));
        expect(parsed).not.toBeNull();
        const waiter = waiters.shift();
        if (waiter) waiter(parsed!);
        else msgs.push(parsed!);
      });

      expect((await nextMsg()).type).toBe("connected");

      ws.send(JSON.stringify({ type: "log", level: "info", data: ["hello-rn"] }));
      await new Promise((r) => setTimeout(r, 80));
      expect(deviceLogs).toEqual([{ platform: "android", level: "info", args: ["hello-rn"] }]);

      const greetingId = resolve(root, "src/Greeting.tsx");
      writeFileSync(
        greetingId,
        `import { PLATFORM_TAG } from "./platform-tag";
import logo from "../assets/logo.png";

export const MARKER = "GREETING_V2_HMR";
export function Greeting() {
  return <span>{PLATFORM_TAG}:{MARKER}:{logo}</span>;
}
`,
      );
      const update = await nextMsg();
      expect(update.type).toBe("update");
      if (update.type === "update") {
        expect(update.changedIds).toContain(greetingId);
        expect(update.modules.some((m) => m.id === greetingId && m.code.includes("GREETING_V2_HMR"))).toBe(true);
      }

      await new Promise((r) => setTimeout(r, 150));
      writeFileSync(
        join(root, "app/settings.tsx"),
        `export default function SettingsRoute() { return <div>SETTINGS_HOT_ADDED</div>; }\n`,
      );
      const routePatch = await nextMsg();
      expect(routePatch.type).toBe("update");
      if (routePatch.type === "update") {
        expect(
          routePatch.modules.some(
            (m) => m.id.startsWith("\0vite-native:context:") && m.code.includes("./settings.tsx"),
          ),
        ).toBe(true);
        expect(routePatch.modules.some((m) => m.code.includes("SETTINGS_HOT_ADDED"))).toBe(true);
      }

      const msgWs = new WebSocket(`ws://127.0.0.1:${srv.port}/message`);
      const rpcMsgs: MessageSocketRpc[] = [];
      await new Promise<void>((res) => {
        msgWs.addEventListener("open", () => res());
      });
      msgWs.addEventListener("message", (ev) => {
        rpcMsgs.push(JSON.parse(String(ev.data)) as MessageSocketRpc);
      });
      srv.reloadAll();
      srv.openDevMenu();
      await new Promise((r) => setTimeout(r, 100));
      expect(rpcMsgs.map((m) => m.method)).toEqual(["reload", "devMenu"]);

      msgWs.close();
      ws.close();
    } finally {
      await srv.close();
      rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);
});
