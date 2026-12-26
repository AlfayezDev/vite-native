import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { AnyMap, originalPositionFor } from "@jridgewell/trace-mapping";
import { isServing } from "../../src/cli/dev.ts";
import { startNativeDevServer } from "../../src/core/dev-server.ts";
import { slashed } from "../../src/core/files.ts";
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
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vn-dev-مشروع-")));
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

describe("Server: the dev server", () => {
  test("answers what React Native and Expo ask, and sends edits, reloads and errors", async () => {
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

      process.env.REACT_EDITOR = "no-such-editor --wait";
      await fetch(`${srv.url}/open-stack-frame`, {
        method: "POST",
        body: JSON.stringify({ file: "src/Greeting.tsx", lineNumber: 1 }),
      });
      delete process.env.REACT_EDITOR;
      expect((await fetch(`${srv.url}/status`)).status).toBe(200);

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

      const badSymRes = await fetch(`${srv.url}/symbolicate?platform=android`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "not-valid-json",
      });
      expect(badSymRes.status).toBe(400);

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

      const greetingId = slashed(resolve(root, "src/Greeting.tsx"));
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
        const patch = update.modules.find((m) => m.id === greetingId)!;
        expect(patch.code).toContain("GREETING_V2_HMR");

        // Frames in edited code map to the source, from the frame alone: RN sends no `?platform=`.
        const before = patch.code.slice(0, patch.code.indexOf("GREETING_V2_HMR"));
        const line = before.split("\n").length + 1;
        const column = before.length - (before.lastIndexOf("\n") + 1);
        const file = `${srv.url}${patch.url}`;
        const editedRes = await fetch(`${srv.url}/symbolicate`, {
          method: "POST",
          body: JSON.stringify({ stack: [{ file, lineNumber: line, column, methodName: "Greeting" }] }),
        });
        const { stack, codeFrame } = (await editedRes.json()) as SymbolicateResponse;
        const [frame] = stack;
        expect(codeFrame?.content).toContain("GREETING_V2_HMR");
        expect([codeFrame?.fileName, codeFrame?.location.row]).toEqual([greetingId, 4]);
        expect([frame?.file, frame?.lineNumber, frame?.methodName]).toEqual([greetingId, 4, "Greeting"]);

        const patchMap = (await (await fetch(file.replace("?", ".map?"))).json()) as Parameters<typeof AnyMap>[0];
        expect(originalPositionFor(new AnyMap(patchMap), { line, column }).line).toBe(4);

        deviceLogs.length = 0;
        const trace = `Error: x\n    at Greeting (${file}:${line}:${column + 1})\n    at apply (native)`;
        ws.send(JSON.stringify({ type: "log", level: "error", data: [trace] }));
        await new Promise((r) => setTimeout(r, 80));
        expect(deviceLogs[0]?.args[0]).toMatch(/^Error: x\n {4}at Greeting \(src\/Greeting\.tsx:4:\d+\)$/);
      }

      // Edited images reach the running app, and deleting one that is still imported is an error.
      const logoPath = join(root, "assets/logo@2x.png");
      const logoId = `\0vite-native:asset:${join(root, "assets/logo.png")}`;
      writeFileSync(logoPath, Buffer.concat([PNG_2X2, Buffer.from("EDITED")]));
      const imageUpdate = await nextMsg();
      expect(imageUpdate.type === "update" && imageUpdate.changedIds).toEqual([logoId]);
      expect(imageUpdate.type === "update" && imageUpdate.inverseDeps[logoId]).toContain(greetingId);
      // Under Bun, the watcher misses a deletion right after a change.
      await new Promise((r) => setTimeout(r, 50));
      rmSync(logoPath);
      expect((await nextMsg()).type).toBe("error");
      writeFileSync(logoPath, PNG_2X2);
      expect((await nextMsg()).type).toBe("update");

      await new Promise((r) => setTimeout(r, 150));
      const valid = readFileSync(greetingId, "utf8");
      writeFileSync(greetingId, valid.replace("{MARKER}", "{MARKER"));
      const broken = await nextMsg();
      expect(broken.type).toBe("error");
      if (broken.type === "error") {
        // The format React Native's LogBox recognizes as a syntax error (`parseLogBoxLog.js`).
        const logBoxFormat = /^(?:SyntaxError: |ReferenceError: )(.*): (.*) \((\d+):(\d+)\)\n\n([\s\S]+)/;
        const [, brokenFile = "", , brokenLine, , frame] =
          logBoxFormat.exec(stripVTControlCharacters(broken.message)) ?? [];
        expect([slashed(brokenFile), brokenLine]).toEqual([greetingId, "6"]);
        expect(frame).toContain("> 6 |   return <span>");
      }
      // A reload must report the error, not serve the last version that compiled.
      const bundleUrl = `${srv.url}/index.bundle?platform=android`;
      const brokenBundle = await fetch(bundleUrl);
      expect(brokenBundle.status).toBe(500);
      const body = (await brokenBundle.json()) as Record<string, unknown> & { errors: { lineNumber: number }[] };
      expect(body.errors[0]?.lineNumber).toBe(6);
      // Without all three, Android shows the raw JSON.
      expect([slashed(String(body.filename)), body.lineNumber, typeof body.column]).toEqual([greetingId, 6, "number"]);
      await new Promise((r) => setTimeout(r, 150));
      writeFileSync(greetingId, valid);
      expect((await nextMsg()).type).toBe("update");
      expect((await fetch(bundleUrl)).status).toBe(200);

      // An update after an error brings every file that the app does not have yet.
      const panelId = slashed(join(root, "src/Panel.tsx"));
      const partId = slashed(join(root, "src/part.ts"));
      writeFileSync(partId, "export const PART = ;\n");
      writeFileSync(panelId, `import { PART } from "./part";\nexport const PANEL = PART;\n`);
      await new Promise((r) => setTimeout(r, 150));
      writeFileSync(greetingId, `import "./Panel";\n${valid}`);
      expect((await nextMsg()).type).toBe("error");
      await new Promise((r) => setTimeout(r, 150));
      writeFileSync(partId, "export const PART = 1;\n");
      const recovered = await nextMsg();
      expect(recovered.type === "update" && [...recovered.changedIds].sort()).toEqual(
        [greetingId, panelId, partId].sort(),
      );
      await new Promise((r) => setTimeout(r, 150));
      writeFileSync(greetingId, valid);
      expect((await nextMsg()).type).toBe("update");

      // Deleting an imported file is an error in its importer, and creating it again recovers.
      const tagId = slashed(join(root, "src/platform-tag.android.ts"));
      const tagSource = readFileSync(tagId, "utf8");
      await new Promise((r) => setTimeout(r, 50));
      rmSync(tagId);
      const missing = await nextMsg();
      expect(missing.type === "error" && missing.message).toContain("platform-tag");
      writeFileSync(tagId, tagSource.replace("ANDROID_ONLY_MARKER", "ANDROID_MARKER_2"));
      const restored = await nextMsg();
      expect(restored.type === "update" && restored.changedIds).toContain(greetingId);
      expect(restored.type === "update" && restored.changedIds).toContain(tagId);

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

      const taken = await startNativeDevServer({ root, port: srv.port, loadViteConfig: false }).then(
        () => "started",
        (error: Error) => error.message,
      );
      expect(taken).toContain(`port ${srv.port} is already in use`);
      expect(await isServing({ root, port: srv.port })).toBe(true);
      expect(await isServing({ root: tmpdir(), port: srv.port })).toBe(false);
    } finally {
      await srv.close();
      rmSync(root, { recursive: true, force: true });
    }
    expect(await isServing({ root, port: srv.port })).toBe(false);
  }, 120_000);
});
