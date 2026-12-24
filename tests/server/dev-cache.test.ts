import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Plugin } from "vite";
import { startNativeDevServer } from "../../src/core/dev-server.ts";
import { PNG_2X2, symlinkWorkspacePackages } from "../support/fixtures.ts";

function createDevCacheFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), "vn-dev-cache-"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "dev-cache-app", private: true }));
  symlinkWorkspacePackages(dir, ["vite"]);
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "assets"), { recursive: true });
  writeFileSync(join(dir, "assets/icon.png"), PNG_2X2);
  writeFileSync(join(dir, "src/Greeting.tsx"), `export const GREETING = "GENERIC_GREETING_V1";\n`);
  writeFileSync(join(dir, "src/util.ts"), `export const UTIL_TAG = "UTIL_TAG_V1";\n`);
  writeFileSync(
    join(dir, "src/index.tsx"),
    `import { GREETING } from "./Greeting";
import { UTIL_TAG } from "./util";
import icon from "../assets/icon.png";
export const output = { GREETING, UTIL_TAG, icon };
`,
  );
  symlinkWorkspacePackages(dir, ["react-native"]);
  return dir;
}

const minimalAdapter = {
  name: "dev-cache-test",
  virtualEntry: () => `require("./src/index.tsx");\n`,
};

describe("Dev CJS persistent disk cache", () => {
  test("cold -> warm restart produces byte-identical bundle, preserves assets & lazy maps, invalidates edits & new platform siblings", async () => {
    const root = createDevCacheFixture();
    try {
      // 1. Cold server boot: builds from scratch and flushes `.v8` + `.maps.v8` on close.
      let coldBundle = "";
      let coldMisses = 0;
      let firstCachePath = "";
      let firstMapsPath = "";
      let firstFingerprint = "";
      const s1 = await startNativeDevServer({
        root,
        port: 0,
        host: "127.0.0.1",
        platforms: ["android"],
        devMiddleware: false,
        loadViteConfig: false,
        adapter: minimalAdapter,
      });
      try {
        coldBundle = await (await fetch(`${s1.url}/index.bundle?platform=android&dev=true`)).text();
        const b1 = s1.bundlerFor("android");
        expect(b1.diskCache.hitCount).toBe(0);
        expect(b1.diskCache.missCount).toBeGreaterThanOrEqual(3);
        expect(b1.assets.size).toBe(1);
        expect(coldBundle).toContain("GENERIC_GREETING_V1");
        expect(coldBundle).toContain("UTIL_TAG_V1");
        coldMisses = b1.diskCache.missCount;
        firstCachePath = b1.diskCache.cachePath;
        firstMapsPath = b1.diskCache.mapsPath;
        firstFingerprint = b1.diskCache.fingerprint;
      } finally {
        await s1.close();
      }

      expect(existsSync(firstCachePath)).toBe(true);
      expect(existsSync(firstMapsPath)).toBe(true);

      // 2. Warm server restart: 100% cache hit, byte-for-byte identical bundle, assets re-registered, lazy maps work.
      const s2 = await startNativeDevServer({
        root,
        port: 0,
        host: "127.0.0.1",
        platforms: ["android"],
        devMiddleware: false,
        loadViteConfig: false,
        adapter: minimalAdapter,
      });
      try {
        const warmBundle = await (await fetch(`${s2.url}/index.bundle?platform=android&dev=true`)).text();
        const b2 = s2.bundlerFor("android");
        expect(b2.diskCache.hitCount).toBe(coldMisses);
        expect(b2.diskCache.missCount).toBe(0);
        expect(b2.assets.size).toBe(1);
        expect(warmBundle).toBe(coldBundle);

        const mapRes = await fetch(`${s2.url}/index.bundle.map?platform=android`);
        expect(mapRes.status).toBe(200);
        const mapJson = (await mapRes.json()) as { sections?: unknown[] };
        expect(mapJson.sections?.length).toBeGreaterThanOrEqual(3);

        const symRes = await fetch(`${s2.url}/symbolicate?platform=android`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            stack: [{ file: "http://localhost:8081/index.bundle", lineNumber: 20, column: 0, methodName: "test" }],
          }),
        });
        expect(symRes.status).toBe(200);
      } finally {
        await s2.close();
      }

      // 3. Edit one file between restarts: only that file recompiles, all others hit cache.
      writeFileSync(join(root, "src/util.ts"), `export const UTIL_TAG = "UTIL_TAG_V2_UPDATED";\n`);
      const s3 = await startNativeDevServer({
        root,
        port: 0,
        host: "127.0.0.1",
        platforms: ["android"],
        devMiddleware: false,
        loadViteConfig: false,
        adapter: minimalAdapter,
      });
      try {
        const editedBundle = await (await fetch(`${s3.url}/index.bundle?platform=android&dev=true`)).text();
        const b3 = s3.bundlerFor("android");
        expect(b3.diskCache.hitCount).toBe(coldMisses - 1);
        expect(b3.diskCache.missCount).toBe(1);
        expect(editedBundle).toContain("UTIL_TAG_V2_UPDATED");
      } finally {
        await s3.close();
      }

      // 4. Add a new platform-specific sibling `Greeting.android.tsx` while server is stopped:
      // `dirMtimes` detects the directory change and re-resolves `./Greeting` to `Greeting.android.tsx`.
      await new Promise((r) => setTimeout(r, 25));
      writeFileSync(join(root, "src/Greeting.android.tsx"), `export const GREETING = "ANDROID_OVERRIDE_V1";\n`);
      const s4 = await startNativeDevServer({
        root,
        port: 0,
        host: "127.0.0.1",
        platforms: ["android"],
        devMiddleware: false,
        loadViteConfig: false,
        adapter: minimalAdapter,
      });
      try {
        const overrideBundle = await (await fetch(`${s4.url}/index.bundle?platform=android&dev=true`)).text();
        expect(overrideBundle).toContain("ANDROID_OVERRIDE_V1");
        expect(overrideBundle).not.toContain("GENERIC_GREETING_V1");
      } finally {
        await s4.close();
      }

      // 5. Modifying package.json changes fingerprint and prunes stale cache files.
      writeFileSync(join(root, "package.json"), JSON.stringify({ name: "dev-cache-app", version: "2.0.0" }));
      const s5 = await startNativeDevServer({
        root,
        port: 0,
        host: "127.0.0.1",
        platforms: ["android"],
        devMiddleware: false,
        loadViteConfig: false,
        adapter: minimalAdapter,
      });
      try {
        await (await fetch(`${s5.url}/index.bundle?platform=android&dev=true`)).text();
        const b5 = s5.bundlerFor("android");
        expect(b5.diskCache.fingerprint).not.toBe(firstFingerprint);
      } finally {
        await s5.close();
      }

      const remaining = readdirSync(join(root, ".vite-native/cache")).filter((f) => f.startsWith("dev-cjs-android-"));
      expect(remaining.length).toBe(2); // new .v8 + .maps.v8 only (old fingerprint pruned)
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 60_000);

  test("a module whose plugin also reads another file is compiled again when that file changes", async () => {
    const root = createDevCacheFixture();
    const tokens = join(root, "src/tokens.txt");
    writeFileSync(tokens, "first");
    const readsTokens: Plugin = {
      name: "reads-tokens",
      transform(code, id) {
        if (!id.endsWith("util.ts")) return null;
        this.addWatchFile(tokens);
        return { code: code.replace("UTIL_TAG_V1", readFileSync(tokens, "utf8")), map: null };
      },
    };
    const options = {
      root,
      port: 0,
      host: "127.0.0.1",
      platforms: ["android"] as const,
      devMiddleware: false,
      loadViteConfig: { plugins: [readsTokens] },
      adapter: minimalAdapter,
    };
    try {
      const first = await startNativeDevServer(options);
      try {
        await first.server.watcher.close();
        const bundler = first.bundlerFor("android");
        expect((await bundler.buildBundle()).code).toContain(`UTIL_TAG = "first"`);
        writeFileSync(tokens, "second");
        const patch = await bundler.handleFileEvent("change", tokens);
        expect(patch?.modules.map((m) => m.code).join()).toContain(`UTIL_TAG = "second"`);
      } finally {
        await first.close();
      }
      writeFileSync(tokens, "third");
      const second = await startNativeDevServer(options);
      try {
        const bundler = second.bundlerFor("android");
        expect((await bundler.buildBundle()).code).toContain(`UTIL_TAG = "third"`);
        expect(bundler.diskCache.hitCount).toBeGreaterThan(0);
      } finally {
        await second.close();
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
