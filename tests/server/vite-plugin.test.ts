import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as createViteServer } from "vite";
import { withViteSafeErrorCapture } from "../../src/core/options.ts";
import { viteNative } from "../../src/plugins/vite.ts";
import { freePort, symlinkWorkspacePackages } from "../support/fixtures.ts";

function createUniversalFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), "vn-universal-vite-"));
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "universal-fixture", private: true, type: "module" }),
  );
  writeFileSync(join(dir, "index.html"), `<!doctype html><html><body><h1>WEB_SPA_OK</h1></body></html>`);
  symlinkWorkspacePackages(dir, ["react", "react-native", "@react-native", "expo", "react-refresh", "ws", "vite"]);
  writeFileSync(join(dir, "index.ios.tsx"), `export const NATIVE_TAG = "SIDECAR_IOS_OK";\n`);
  writeFileSync(join(dir, "index.android.tsx"), `export const NATIVE_TAG = "SIDECAR_ANDROID_OK";\n`);
  return dir;
}

describe("Server: viteNative() Vite 8 Plugin (dual-port sidecar & shared-port modes)", () => {
  test("serves Web HTML on Vite port AND React Native iOS/Android bundles on sidecar native port", async () => {
    const root = createUniversalFixture();
    const webPort = await freePort();
    const nativePort = await freePort();

    const server = await withViteSafeErrorCapture(() =>
      createViteServer({
        root,
        configFile: false,
        logLevel: "silent",
        server: { port: webPort, host: "127.0.0.1", strictPort: true },
        plugins: [viteNative({ port: nativePort, host: "127.0.0.1", devMiddleware: false })],
      }),
    );

    try {
      await server.listen();
      await new Promise((r) => setTimeout(r, 80));

      const webRes = await fetch(`http://127.0.0.1:${webPort}/`, { headers: { accept: "text/html" } });
      expect(webRes.status).toBe(200);
      expect(await webRes.text()).toContain("WEB_SPA_OK");

      const statusRes = await fetch(`http://127.0.0.1:${nativePort}/status`);
      expect(statusRes.status).toBe(200);
      expect(await statusRes.text()).toBe("packager-status:running");

      const [androidBundle, iosBundle] = await Promise.all([
        fetch(`http://127.0.0.1:${nativePort}/index.bundle?platform=android&dev=true`).then((r) => r.text()),
        fetch(`http://127.0.0.1:${nativePort}/index.bundle?platform=ios&dev=true`).then((r) => r.text()),
      ]);
      expect(androidBundle).toContain("SIDECAR_ANDROID_OK");
      expect(androidBundle).not.toContain("SIDECAR_IOS_OK");
      expect(iosBundle).toContain("SIDECAR_IOS_OK");
      expect(iosBundle).not.toContain("SIDECAR_ANDROID_OK");
    } finally {
      await server.close();
      rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);

  test("serves Web HTML AND React Native / Expo protocol on a single shared port (`port: 'shared'`)", async () => {
    const root = createUniversalFixture();
    const sharedPort = await freePort();

    const server = await withViteSafeErrorCapture(() =>
      createViteServer({
        root,
        configFile: false,
        logLevel: "silent",
        server: { port: sharedPort, host: "127.0.0.1", strictPort: true },
        plugins: [viteNative({ port: "shared", devMiddleware: false })],
      }),
    );

    try {
      await server.listen();
      const webRes = await fetch(`http://127.0.0.1:${sharedPort}/`, { headers: { accept: "text/html" } });
      expect(webRes.status).toBe(200);
      expect(await webRes.text()).toContain("WEB_SPA_OK");

      const expoRes = await fetch(`http://127.0.0.1:${sharedPort}/`, {
        headers: { "expo-platform": "ios", accept: "application/expo+json" },
      });
      expect(expoRes.status).toBe(200);
      expect(expoRes.headers.get("expo-protocol-version")).toBe("0");

      const bundle = await fetch(`http://127.0.0.1:${sharedPort}/index.bundle?platform=ios&dev=true`).then((r) =>
        r.text(),
      );
      expect(bundle).toContain("SIDECAR_IOS_OK");
    } finally {
      await server.close();
      rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);
});
