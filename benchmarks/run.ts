import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer as createNetServer } from "node:net";
import { cpus, platform, release, totalmem } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { startNativeDevServer } from "../src/core/dev-server.ts";
import { buildNativeBundle, compileToHermesBytecode, findHermesc } from "../src/core/hermes.ts";
import { parseHmrServerMessage } from "../src/types/protocol.ts";
import { type BenchmarkFixture, type BenchmarkTier, createBenchmarkFixture, repoRoot } from "./fixtures.ts";

type SampleStats = {
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly minMs: number;
  readonly maxMs: number;
  readonly runsMs: readonly number[];
};

type ReleaseBenchResult = {
  readonly cold: { readonly jsBundleMs: number; readonly hermescMs: number; readonly totalMs: number };
  readonly warm: {
    readonly jsBundle: SampleStats;
    readonly hermescMs: number;
    readonly totalP50Ms: number;
  };
  readonly sizes: {
    readonly jsBytes: number;
    readonly hbcBytes: number;
    readonly hbcGzipBytes: number;
    readonly moduleCount?: number;
  };
};

type DevBenchResult = {
  readonly coldBundleMs: number;
  readonly warmBundleMs: number;
  readonly leafHmr: SampleStats;
  readonly utilHmr: SampleStats;
  readonly devBundleModules?: number;
};

type TierBenchResult = {
  readonly tier: BenchmarkTier;
  readonly userModuleCount: number;
  readonly viteNative: {
    readonly release: ReleaseBenchResult;
    readonly dev: DevBenchResult;
    readonly transformStats: {
      readonly totalModules: number;
      readonly flowFiles: number;
      readonly blockScopingFiles: number;
      readonly asyncGenFiles: number;
      readonly staticBlockFiles: number;
      readonly rnImportRewrites: number;
      readonly babelPercent: number;
    };
  };
  readonly metro: {
    readonly release: ReleaseBenchResult;
    readonly dev: {
      readonly coldBundleMs: number;
      readonly warmBundleMs: number;
      readonly leafHmr: SampleStats;
    };
  };
};

type BenchmarkReport = {
  readonly generatedAt: string;
  readonly environment: {
    readonly cpu: string;
    readonly cores: number;
    readonly ramGb: number;
    readonly os: string;
    readonly node: string;
    readonly gitSha: string;
    readonly versions: Readonly<Record<string, string>>;
  };
  readonly tiers: readonly TierBenchResult[];
};

function calcStats(runs: readonly number[]): SampleStats {
  const sorted = [...runs].sort((a, b) => a - b);
  const pick = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * q))] ?? 0;
  return {
    p50Ms: Math.round(pick(0.5)),
    p95Ms: Math.round(pick(0.95)),
    minMs: Math.round(sorted[0] ?? 0),
    maxMs: Math.round(sorted[sorted.length - 1] ?? 0),
    runsMs: runs.map((n) => Math.round(n)),
  };
}

async function freePort(): Promise<number> {
  return await new Promise((res, rej) => {
    const s = createNetServer();
    s.once("error", rej);
    s.listen(0, "127.0.0.1", () => {
      const addr = s.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      s.close(() => res(port));
    });
  });
}

function readPkgVersion(pkgName: string, fromPkg?: string): string {
  try {
    const anchor = fromPkg
      ? createRequire(join(repoRoot, "package.json")).resolve(`${fromPkg}/package.json`)
      : join(repoRoot, "package.json");
    const pkg = createRequire(anchor)(`${pkgName}/package.json`) as { version?: string };
    return pkg.version ?? "unknown";
  } catch {
    return "unknown";
  }
}

function runCommand(cmd: string, args: readonly string[], cwd: string): { ms: number; stdout: string; stderr: string } {
  const t0 = performance.now();
  const res = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, CI: "1", EXPO_NO_TELEMETRY: "1" },
  });
  const ms = performance.now() - t0;
  if (res.status !== 0) {
    throw new Error(`Command failed (${cmd} ${args.join(" ")}) exit=${res.status}:\n${res.stderr}\n${res.stdout}`);
  }
  return { ms, stdout: res.stdout, stderr: res.stderr };
}

function runHermescOnJs(
  projectRoot: string,
  jsPath: string,
  hbcPath: string,
  runs = 3,
): { hermescMs: number; hbcBytes: number; hbcGzipBytes: number } {
  const times: number[] = [];
  let hbcBytes = 0;
  for (let i = 0; i < runs; i++) {
    const compiled = compileToHermesBytecode({
      projectRoot,
      jsPath,
      jsMapJson: undefined,
      hbcPath,
      hbcMapPath: `${hbcPath}.map`,
      optimize: true,
    });
    times.push(compiled.hermescMs);
    hbcBytes = compiled.hbcBytes;
  }
  const hbcGzipBytes = gzipSync(readFileSync(hbcPath)).length;
  return { hermescMs: calcStats(times).p50Ms, hbcBytes, hbcGzipBytes };
}

async function benchViteNativeRelease(
  fixture: BenchmarkFixture,
  warmRuns: number,
): Promise<{
  release: ReleaseBenchResult;
  transformStats: TierBenchResult["viteNative"]["transformStats"];
}> {
  const cliPath = resolve(repoRoot, "dist/node/cli.js");
  const outDir = join(fixture.root, ".bench-out/vite-native");
  mkdirSync(outDir, { recursive: true });
  const jsOut = join(outDir, "index.android.bundle");
  const mapOut = `${jsOut}.map`;
  const hbcOut = join(outDir, "index.android.hbc");
  const assetsOut = join(outDir, "assets");

  // 1. Cold cache isolated child process
  rmSync(fixture.viteCacheDir, { recursive: true, force: true });
  const coldRun = runCommand(
    process.execPath,
    [
      cliPath,
      "bundle",
      "--platform",
      "android",
      "--dev",
      "false",
      "--minify",
      "true",
      "--reset-cache",
      "--bundle-output",
      jsOut,
      "--sourcemap-output",
      mapOut,
      "--assets-dest",
      assetsOut,
    ],
    fixture.root,
  );
  const jsBytes = statSync(jsOut).size;
  const hbcCold = runHermescOnJs(fixture.root, jsOut, hbcOut);

  // 2. Capture exact TransformStats + moduleCount in-process (fresh cold run for accurate Babel counts)
  rmSync(fixture.viteCacheDir, { recursive: true, force: true });
  const inProc = await buildNativeBundle({
    root: fixture.root,
    platform: "android",
    dev: false,
    bytecode: false,
    minify: true,
    loadViteConfig: false,
    outDir: join(outDir, "stats"),
  });
  const ts = inProc.transformStats;
  const totalBabelHits = ts.flowFiles + ts.blockScopingFiles + ts.asyncGenFiles + ts.staticBlockFiles;
  const babelPercent = Number(
    ((Math.min(totalBabelHits, inProc.moduleCount) / Math.max(1, inProc.moduleCount)) * 100).toFixed(1),
  );

  // 3. Warm cache runs (1 warm-up already done by inProc above, then N timed isolated runs)
  const warmRunsMs: number[] = [];
  for (let i = 0; i < warmRuns; i++) {
    const r = runCommand(
      process.execPath,
      [
        cliPath,
        "bundle",
        "--platform",
        "android",
        "--dev",
        "false",
        "--minify",
        "true",
        "--bundle-output",
        jsOut,
        "--sourcemap-output",
        mapOut,
        "--assets-dest",
        assetsOut,
      ],
      fixture.root,
    );
    warmRunsMs.push(r.ms);
  }
  const warmStats = calcStats(warmRunsMs);

  return {
    release: {
      cold: {
        jsBundleMs: Math.round(coldRun.ms),
        hermescMs: Math.round(hbcCold.hermescMs),
        totalMs: Math.round(coldRun.ms + hbcCold.hermescMs),
      },
      warm: {
        jsBundle: warmStats,
        hermescMs: Math.round(hbcCold.hermescMs),
        totalP50Ms: Math.round(warmStats.p50Ms + hbcCold.hermescMs),
      },
      sizes: {
        jsBytes,
        hbcBytes: hbcCold.hbcBytes,
        hbcGzipBytes: hbcCold.hbcGzipBytes,
        moduleCount: inProc.moduleCount,
      },
    },
    transformStats: {
      totalModules: inProc.moduleCount,
      flowFiles: ts.flowFiles,
      blockScopingFiles: ts.blockScopingFiles,
      asyncGenFiles: ts.asyncGenFiles,
      staticBlockFiles: ts.staticBlockFiles,
      rnImportRewrites: ts.rnImportRewrites,
      babelPercent,
    },
  };
}

function benchMetroRelease(fixture: BenchmarkFixture, warmRuns: number): ReleaseBenchResult {
  const expoBin = createRequire(join(repoRoot, "package.json")).resolve("expo/bin/cli");
  const outDir = join(fixture.root, ".bench-out/metro");
  mkdirSync(outDir, { recursive: true });
  const jsOut = join(outDir, "index.android.bundle");
  const mapOut = `${jsOut}.map`;
  const hbcOut = join(outDir, "index.android.hbc");
  const assetsOut = join(outDir, "assets");

  // 1. Cold cache
  rmSync(fixture.metroCacheDir, { recursive: true, force: true });
  const coldRun = runCommand(
    process.execPath,
    [
      expoBin,
      "export:embed",
      "--platform",
      "android",
      "--dev",
      "false",
      "--minify",
      "true",
      "--reset-cache",
      "--entry-file",
      "index.js",
      "--bundle-output",
      jsOut,
      "--sourcemap-output",
      mapOut,
      "--assets-dest",
      assetsOut,
    ],
    fixture.root,
  );
  const jsBytes = statSync(jsOut).size;
  const hbcCold = runHermescOnJs(fixture.root, jsOut, hbcOut);

  // 2. Warm cache (cache now populated by coldRun; 1 warmup + N timed)
  runCommand(
    process.execPath,
    [
      expoBin,
      "export:embed",
      "--platform",
      "android",
      "--dev",
      "false",
      "--minify",
      "true",
      "--entry-file",
      "index.js",
      "--bundle-output",
      jsOut,
      "--sourcemap-output",
      mapOut,
      "--assets-dest",
      assetsOut,
    ],
    fixture.root,
  );

  const warmRunsMs: number[] = [];
  for (let i = 0; i < warmRuns; i++) {
    const r = runCommand(
      process.execPath,
      [
        expoBin,
        "export:embed",
        "--platform",
        "android",
        "--dev",
        "false",
        "--minify",
        "true",
        "--entry-file",
        "index.js",
        "--bundle-output",
        jsOut,
        "--sourcemap-output",
        mapOut,
        "--assets-dest",
        assetsOut,
      ],
      fixture.root,
    );
    warmRunsMs.push(r.ms);
  }
  const warmStats = calcStats(warmRunsMs);

  return {
    cold: {
      jsBundleMs: Math.round(coldRun.ms),
      hermescMs: Math.round(hbcCold.hermescMs),
      totalMs: Math.round(coldRun.ms + hbcCold.hermescMs),
    },
    warm: {
      jsBundle: warmStats,
      hermescMs: Math.round(hbcCold.hermescMs),
      totalP50Ms: Math.round(warmStats.p50Ms + hbcCold.hermescMs),
    },
    sizes: {
      jsBytes,
      hbcBytes: hbcCold.hbcBytes,
      hbcGzipBytes: hbcCold.hbcGzipBytes,
    },
  };
}

async function benchViteNativeDev(fixture: BenchmarkFixture, hmrRuns: number): Promise<DevBenchResult> {
  // 1. Cold cache boot + first bundle
  rmSync(fixture.viteCacheDir, { recursive: true, force: true });
  const tCold0 = performance.now();
  const coldSrv = await startNativeDevServer({
    root: fixture.root,
    port: 0,
    host: "127.0.0.1",
    devMiddleware: false,
    loadViteConfig: false,
  });
  let devBundleModules = 0;
  try {
    const res = await fetch(`${coldSrv.url}/index.bundle?platform=android&dev=true`);
    if (!res.ok) throw new Error(`vite-native cold dev bundle failed: ${res.status}`);
    await res.text();
    devBundleModules = coldSrv.bundlerFor("android").options
      ? (await coldSrv.bundlerFor("android").buildBundle()).moduleCount
      : 0;
  } finally {
    await coldSrv.close();
  }
  const coldBundleMs = Math.round(performance.now() - tCold0);

  // 2. Warm cache boot + first bundle + incremental HMR edits
  const tWarm0 = performance.now();
  const srv = await startNativeDevServer({
    root: fixture.root,
    port: 0,
    host: "127.0.0.1",
    devMiddleware: false,
    loadViteConfig: false,
  });
  let warmBundleMs = 0;
  const leafRuns: number[] = [];
  const utilRuns: number[] = [];

  try {
    const res = await fetch(`${srv.url}/index.bundle?platform=android&dev=true`);
    if (!res.ok) throw new Error(`vite-native warm dev bundle failed: ${res.status}`);
    await res.text();
    warmBundleMs = Math.round(performance.now() - tWarm0);

    const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/__vite_native_hmr?platform=android`);
    const queued: string[] = [];
    const waiters: Array<(msg: string) => void> = [];
    ws.addEventListener("message", (ev) => {
      const raw = String(ev.data);
      const waiter = waiters.shift();
      if (waiter) waiter(raw);
      else queued.push(raw);
    });
    const nextMsg = () => {
      if (queued.length > 0) return Promise.resolve(queued.shift()!);
      return new Promise<string>((resolveMsg, rejectMsg) => {
        const timer = setTimeout(() => rejectMsg(new Error("vite-native HMR timeout")), 10_000);
        waiters.push((raw) => {
          clearTimeout(timer);
          resolveMsg(raw);
        });
      });
    };

    const hello = parseHmrServerMessage(await nextMsg());
    if (hello?.type !== "connected") throw new Error("Expected connected frame");

    const origLeaf = readFileSync(fixture.leafComponentPath, "utf8");
    for (let i = 0; i < hmrRuns; i++) {
      await new Promise((r) => setTimeout(r, 150));
      const t0 = performance.now();
      writeFileSync(fixture.leafComponentPath, origLeaf.replace("LEAF_V1", `LEAF_EDIT_${i}`));
      const frame = parseHmrServerMessage(await nextMsg());
      const dt = performance.now() - t0;
      if (frame?.type !== "update") throw new Error(`Expected update, got ${frame?.type}`);
      leafRuns.push(dt);
    }
    await new Promise((r) => setTimeout(r, 150));
    writeFileSync(fixture.leafComponentPath, origLeaf);
    await nextMsg();

    const origUtil = readFileSync(fixture.sharedUtilPath, "utf8");
    for (let i = 0; i < hmrRuns; i++) {
      await new Promise((r) => setTimeout(r, 150));
      const t0 = performance.now();
      writeFileSync(fixture.sharedUtilPath, origUtil.replace("BENCH_TITLE_V1", `BENCH_TITLE_EDIT_${i}`));
      const frame = parseHmrServerMessage(await nextMsg());
      const dt = performance.now() - t0;
      if (frame?.type !== "update") throw new Error(`Expected update, got ${frame?.type}`);
      utilRuns.push(dt);
    }
    await new Promise((r) => setTimeout(r, 150));
    writeFileSync(fixture.sharedUtilPath, origUtil);
    await nextMsg();
    ws.close();
  } finally {
    await srv.close();
  }

  return {
    coldBundleMs,
    warmBundleMs,
    leafHmr: calcStats(leafRuns),
    utilHmr: calcStats(utilRuns),
    devBundleModules,
  };
}

async function benchMetroDev(fixture: BenchmarkFixture, hmrRuns: number): Promise<TierBenchResult["metro"]["dev"]> {
  const expoBin = createRequire(join(repoRoot, "package.json")).resolve("expo/bin/cli");

  const startAndFetch = async (
    clearCache: boolean,
  ): Promise<{
    bundleMs: number;
    leafHmr?: SampleStats;
  }> => {
    if (clearCache) rmSync(fixture.metroCacheDir, { recursive: true, force: true });
    const port = await freePort();
    const t0 = performance.now();
    const stderrChunks: string[] = [];
    const child = spawn(
      process.execPath,
      [expoBin, "start", "--port", String(port), ...(clearCache ? ["--clear"] : [])],
      {
        cwd: fixture.root,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, EXPO_NO_TELEMETRY: "1", EXPO_NO_TYPESCRIPT_SETUP: "1", EXPO_NO_DOCTOR: "1" },
      },
    );
    child.stderr.on("data", (d: Buffer) => stderrChunks.push(d.toString("utf8")));
    child.stdout.on("data", (d: Buffer) => stderrChunks.push(d.toString("utf8")));

    const stopChild = async () => {
      if (child.exitCode === null) {
        child.kill("SIGTERM");
        await new Promise<void>((resolveExit) => {
          const timer = setTimeout(() => {
            child.kill("SIGKILL");
            resolveExit();
          }, 3000);
          child.once("exit", () => {
            clearTimeout(timer);
            resolveExit();
          });
        });
      }
    };

    try {
      // Wait for `/status`
      const deadline = Date.now() + 60_000;
      while (Date.now() < deadline) {
        try {
          const res = await fetch(`http://127.0.0.1:${port}/status`);
          if (res.ok && (await res.text()).includes("packager-status:running")) break;
        } catch {
          /* retry */
        }
        await new Promise((r) => setTimeout(r, 150));
      }

      const bundleUrl = `http://127.0.0.1:${port}/index.bundle?platform=android&dev=true&minify=false`;
      let bundleRes: Response;
      try {
        bundleRes = await fetch(bundleUrl);
      } catch (err) {
        throw new Error(`Metro dev fetch failed (${String(err)}):\n${stderrChunks.join("")}`);
      }
      if (!bundleRes.ok) {
        throw new Error(
          `Metro dev bundle failed (${bundleRes.status}): ${(await bundleRes.text()).slice(0, 300)}\n${stderrChunks.join("")}`,
        );
      }
      await bundleRes.text();
      const bundleMs = Math.round(performance.now() - t0);

      if (clearCache) {
        return { bundleMs };
      }

      // Measure Metro incremental HMR via `/hot` WebSocket
      const ws = new WebSocket(`ws://127.0.0.1:${port}/hot`);
      await new Promise<void>((resolveOpen, rejectOpen) => {
        const timer = setTimeout(() => rejectOpen(new Error("Metro WS open timeout")), 10_000);
        ws.addEventListener("open", () => {
          clearTimeout(timer);
          resolveOpen();
        });
      });

      const queuedMetro: string[] = [];
      const waiters: Array<(type: string) => void> = [];
      ws.addEventListener("message", (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as { type?: string };
          if (parsed.type === "update-done" || parsed.type === "error") {
            const waiter = waiters.shift();
            if (waiter) waiter(parsed.type);
            else queuedMetro.push(parsed.type);
          }
        } catch {
          /* ignore */
        }
      });
      const waitUpdateDone = () => {
        if (queuedMetro.length > 0) return Promise.resolve(queuedMetro.shift()!);
        return new Promise<string>((resolveDone, rejectDone) => {
          const timer = setTimeout(() => rejectDone(new Error("Metro HMR timeout")), 15_000);
          waiters.push((t) => {
            clearTimeout(timer);
            resolveDone(t);
          });
        });
      };

      ws.send(JSON.stringify({ type: "register-entrypoints", entryPoints: [bundleUrl] }));
      await waitUpdateDone(); // initial sync

      const origLeaf = readFileSync(fixture.leafComponentPath, "utf8");
      const leafRuns: number[] = [];
      for (let i = 0; i < hmrRuns; i++) {
        await new Promise((r) => setTimeout(r, 200));
        const tEdit = performance.now();
        writeFileSync(fixture.leafComponentPath, origLeaf.replace("LEAF_V1", `METRO_EDIT_${i}`));
        const resType = await waitUpdateDone();
        const dt = performance.now() - tEdit;
        if (resType !== "update-done") throw new Error(`Metro HMR returned ${resType}`);
        leafRuns.push(dt);
      }
      await new Promise((r) => setTimeout(r, 200));
      writeFileSync(fixture.leafComponentPath, origLeaf);
      await waitUpdateDone();
      ws.close();

      return { bundleMs, leafHmr: calcStats(leafRuns) };
    } finally {
      await stopChild();
    }
  };

  const cold = await startAndFetch(true);
  const warm = await startAndFetch(false);
  return {
    coldBundleMs: cold.bundleMs,
    warmBundleMs: warm.bundleMs,
    leafHmr: warm.leafHmr ?? calcStats([]),
  };
}

async function main(): Promise<void> {
  if (!existsSync(resolve(repoRoot, "dist/node/cli.js"))) {
    throw new Error("Run `pnpm build` before `pnpm bench` so dist/node/cli.js is up to date.");
  }
  const warmRuns = Number(process.env.BENCH_RUNS ?? 5);
  const hmrRuns = Number(process.env.BENCH_HMR_RUNS ?? 5);
  const tiersToRun: BenchmarkTier[] = process.argv.includes("--starter-only") ? ["starter"] : ["starter", "medium"];

  const gitSha =
    spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).stdout.trim() || "unknown";
  const hermescPath = findHermesc(repoRoot);
  const hermesOut = spawnSync(hermescPath, ["--version"], { encoding: "utf8" }).stdout;
  const hermesVer =
    hermesOut
      .split("\n")
      .find((line) => /hermes|bytecode/i.test(line))
      ?.trim() ?? "unknown";

  const results: TierBenchResult[] = [];
  for (const tier of tiersToRun) {
    console.log(`\n=== Tier: ${tier} ===`);
    const fixture = createBenchmarkFixture(tier);
    try {
      console.log(`  fixture: ${fixture.userModuleCount} user modules (${fixture.root})`);
      console.log("  [1/4] vite-native release (cold + warm + hermesc)...");
      const vnRelease = await benchViteNativeRelease(fixture, warmRuns);
      console.log(
        `        cold=${vnRelease.release.cold.totalMs}ms (js=${vnRelease.release.cold.jsBundleMs}ms, hbc=${vnRelease.release.cold.hermescMs}ms) | warm p50=${vnRelease.release.warm.totalP50Ms}ms (js=${vnRelease.release.warm.jsBundle.p50Ms}ms) | hbc=${(vnRelease.release.sizes.hbcBytes / 1024).toFixed(0)} KB`,
      );

      console.log("  [2/4] Metro release (cold + warm + hermesc)...");
      const metroRelease = benchMetroRelease(fixture, warmRuns);
      console.log(
        `        cold=${metroRelease.cold.totalMs}ms (js=${metroRelease.cold.jsBundleMs}ms, hbc=${metroRelease.cold.hermescMs}ms) | warm p50=${metroRelease.warm.totalP50Ms}ms (js=${metroRelease.warm.jsBundle.p50Ms}ms) | hbc=${(metroRelease.sizes.hbcBytes / 1024).toFixed(0)} KB`,
      );

      console.log("  [3/4] vite-native dev (cold + warm + HMR)...");
      const vnDev = await benchViteNativeDev(fixture, hmrRuns);
      console.log(
        `        cold=${vnDev.coldBundleMs}ms | warm=${vnDev.warmBundleMs}ms | leaf HMR p50=${vnDev.leafHmr.p50Ms}ms | util HMR p50=${vnDev.utilHmr.p50Ms}ms`,
      );

      console.log("  [4/4] Metro dev (cold + warm + HMR)...");
      const metroDev = await benchMetroDev(fixture, hmrRuns);
      console.log(
        `        cold=${metroDev.coldBundleMs}ms | warm=${metroDev.warmBundleMs}ms | leaf HMR p50=${metroDev.leafHmr.p50Ms}ms`,
      );

      results.push({
        tier,
        userModuleCount: fixture.userModuleCount,
        viteNative: {
          release: vnRelease.release,
          dev: vnDev,
          transformStats: vnRelease.transformStats,
        },
        metro: {
          release: metroRelease,
          dev: metroDev,
        },
      });
    } finally {
      fixture.cleanup();
    }
  }

  const cpuList = cpus();
  const report: BenchmarkReport = {
    generatedAt: new Date().toISOString(),
    environment: {
      cpu: cpuList[0]?.model ?? "unknown",
      cores: cpuList.length,
      ramGb: Math.round(totalmem() / 1024 ** 3),
      os: `${platform()} ${release()}`,
      node: process.version,
      gitSha,
      versions: {
        "vite-native": readPkgVersion("."),
        vite: readPkgVersion("vite"),
        rolldown: readPkgVersion("rolldown", "vite"),
        "react-native": readPkgVersion("react-native"),
        expo: readPkgVersion("expo"),
        "@expo/metro": readPkgVersion("@expo/metro", "expo"),
        "babel-preset-expo": readPkgVersion("babel-preset-expo", "expo"),
        hermesc: hermesVer,
      },
    },
    tiers: results,
  };

  const outPath = resolve(repoRoot, "benchmarks/results.json");
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\nWrote ${outPath}`);
}

await main();
