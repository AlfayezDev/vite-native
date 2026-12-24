# Performance: `vite-native` vs. Metro

This document explains **why** `vite-native` behaves differently from Metro at each stage of the bundling pipeline, reports **reproducible side-by-side measurements** on React Native 0.89 + Expo 59, and states clearly **where Metro still ties or wins today**.

---

## 1. Architectural Differences

| Stage | Metro (`@expo/metro` + `babel-preset-expo`) | `vite-native` (Vite 8 / Rolldown + Oxc) | Practical Effect |
|---|---|---|---|
| **Graph & resolution** | Upfront JS HasteMap crawl (`metro-file-map`) + JS resolver | Vite 8 Rust `oxc_resolver` + lazy parallel crawl from the entry | No HasteMap crawl stalls in monorepos; clean pnpm & `exports` handling |
| **User code transforms (TS / JSX / Fast Refresh)** | Node worker pool runs **Babel** on **100%** of JS/TS/JSX files | **Rust Oxc** (`rolldown/experimental`) compiles TS + JSX + `$RefreshReg$`/`$RefreshSig$` + async generators in one native pass | **0% of user TS/TSX files hit Babel** unless React Compiler is on; scales near-linearly as user code grows |
| **Babel scope (Flow, Codegen, Worklets, Hermes loops)** | Runs across the entire graph | **Selective, prefiltered, SHA-256 disk-cached Babel**—only Flow-typed RN internals, `codegenNativeComponent`, worklet files, class static blocks, and loop-captured closures (2-stage linear scan + Oxc AST capture analysis) | Babel stays pinned to the fixed RN Flow core (~465 files) instead of growing with your app |
| **Incremental HMR / Fast Refresh** | Graph diff + Babel worker IPC + Metro delta serializer + `metro-runtime` | Vite watcher → single-module Oxc + parallel async esbuild CJS wrap → direct WS JSON patch + client React Refresh boundary propagation (zero `metro-runtime`) | **7–11 ms** server-to-WS HMR patch latency vs **172–175 ms** in Metro (**15–22× faster**) |
| **Warm dev server restart** | `metro-file-map` crawl + `FileStore` CJS disk cache | Binary V8 persistent dev CJS cache (`.vite-native/cache/dev-cjs-*.v8`) with stat/hash + directory-`mtime` resolution validation and lazy sidecar source maps (`.maps.v8`) | **69–102 ms** warm dev boot vs **890–918 ms** in Metro (**9–13× faster**) |
| **Production bundling & tree-shaking** | CJS module concatenation; `import { View } from "react-native"` pulls in `react-native/index.js` | **Rust Rolldown** scope-hoisted IIFE + `rn-imports.ts` AST deep-subpath rewriter + `Platform.select` prod constant folding | About **2–3× faster** cold JS builds, warm builds faster on small apps and slower on large ones, **18–25% smaller** minified JS. `.hbc` is about the same size on small apps and smaller on large ones |
| **Source maps & symbolication** | Flattened source map assembly | Dev: lazy ECMA-426 v3 `sections` index map (serialized only on `.map` fetch) + lazy per-module `TraceMap` binary-search `/symbolicate`; Prod: composed `.hbc.map` via `@jridgewell/remapping` | Zero source-map serialization cost on `/index.bundle` requests |
| **Universal Web + Native** | Separate Metro server/config alongside Vite web | Single Vite 8 process via Environment API (`ios`, `android`, `client` web) sharing one watcher & config | Lower memory footprint & single config in web + mobile repos |

---

## 2. Measured Benchmarks (Reproducible)

Run the exact benchmark suite yourself with:

```bash
pnpm build && pnpm bench
```

Raw machine-readable output is committed at [`benchmarks/results.json`](../benchmarks/results.json).

### Test Environment

- **Hardware:** AMD Ryzen 7 7800X3D (8C / 16T), 62 GB RAM
- **OS & Runtime:** Linux `7.3.10`, Node `v26.14.0`
- **Stack:** `vite-native@0.1.0`, `vite@8.4.5`, `rolldown@1.5.1`, `react-native@0.89.0`, `expo@59.0.6`, `@expo/metro@58.1.1`, `babel-preset-expo@59.0.5`, identical `hermesc` binary
- **Methodology:** Sequential isolated child processes for release builds (cold = all caches deleted + `--reset-cache`; warm = 1 warm-up + 5 timed runs reporting p50 median; `hermesc -O` reported as 3-run median). Dev HMR measures end-to-end file-write-to-WS-update latency over 5 edits. Both bundlers run against the exact same generated Expo + RN 0.89 fixture trees (`benchmarks/fixtures.ts`).

---

### Tier A — Starter App (15 user modules · 513 prod / 608 dev modules)

| Benchmark | Metro | `vite-native` | Comparison |
|---|---:|---:|---|
| Release JS bundle, cold | 3,670 ms | 1,104 ms | **3.3× faster** |
| Release JS bundle, warm (p50) | 641 ms | 384 ms | **1.7× faster** |
| Release total with `hermesc -O`, cold | 4,494 ms | 2,053 ms | **2.2× faster** |
| Release total with `hermesc -O`, warm | 1,465 ms | 1,333 ms | about the same |
| Release JS size (minified) | 859 KB | 698 KB | -18.8% |
| Release `.hbc` size | 1,023 KB | 1,038 KB | +1.4% |
| Release `.hbc` size, gzipped | 457 KB | 468 KB | +2.4% |
| Dev server, cold start + first bundle | 3,149 ms | 1,312 ms | **2.4× faster** |
| Dev server, warm start + first bundle | 890 ms | 69 ms | **12.9× faster** |
| Fast Refresh, leaf component (p50) | 175 ms | 8 ms | **21.9× faster** |

---

### Tier B — Medium App (404 user modules · 895 prod / 1,006 dev modules)

Adds 100 screens, 150 stateful React components, 100 TypeScript utility modules, 50 barrel files, and 10 `@2x` PNG assets on top of React Native 0.89 + Expo 59:

| Benchmark | Metro | `vite-native` | Comparison |
|---|---:|---:|---|
| Release JS bundle, cold | 4,088 ms | 1,145 ms | **3.6× faster** |
| Release JS bundle, warm (p50) | 700 ms | 445 ms | **1.6× faster** |
| Release total with `hermesc -O`, cold | 5,099 ms | 2,373 ms | **2.1× faster** |
| Release total with `hermesc -O`, warm | 1,711 ms | 1,673 ms | about the same |
| Release JS size (minified) | 1,025 KB | 769 KB | -25.0% |
| Release `.hbc` size | 1,237 KB | 1,230 KB | -0.6% |
| Release `.hbc` size, gzipped | 482 KB | 491 KB | +1.9% |
| Dev server, cold start + first bundle | 3,362 ms | 1,412 ms | **2.4× faster** |
| Dev server, warm start + first bundle | 918 ms | 102 ms | **9.0× faster** |
| Fast Refresh, leaf component (p50) | 172 ms | 11 ms | **15.6× faster** |

Timings vary between runs, mostly those of cold starts and warm release bundles.

### A large production app (4,600 modules, Android)

React Compiler, which Expo's default template turns on, runs Babel on every file of the app in both bundlers. That is most of the work in a first build, and `vite-native` spreads it over up to four threads:

| React Compiler on in both | Metro | `vite-native` | Comparison |
|---|---:|---:|---|
| Release JS bundle, cold | 22.1 s | 10.9 s | **2.0× faster** |
| Release JS bundle, warm | 2.4 s | 3.2 s | Metro 1.3× faster |
| Release JS size (minified) | 12.8 MB | 10.5 MB | -18.3% |
| Release `.hbc` size | 17.1 MB | 13.8 MB | -19.2% |
| App start, release build | 1.35 s | 1.33 s | about the same |
| Dev server, cold start + first bundle | 10.2 s | 11.1 s | Metro 1.1× faster |
| Dev server, warm start + first bundle | 2.7 s | 0.8 s | **3.5× faster** |

These are one cold and three warm release builds, alternating between the bundlers, and two of each dev start. App start runs from process start until the app's first render call, with 12 and 10 launches of the same APK holding each bundle on an x86_64 emulator. That measurement is from an earlier version of `vite-native`.

---

## 3. Why Scaling Improves With App Size (Babel Avoidance Audit)

From `buildNativeBundle().transformStats` on both tiers:

| Stat | Tier A (15 user files) | Tier B (404 user files) | Notes |
|---|---:|---:|---|
| Total bundled modules | 513 | 895 | +382 modules |
| Flow files stripped via Babel | **465** | **465** | Fixed constant (`node_modules/react-native/` Flow core) |
| Loop block-scoping Babel transforms | **4** | **4** | 2-stage scanner + Oxc AST skips ~99.5% of files |
| Async-generator / static-block Babel transforms | 0 | 0 | Handled in Rust Oxc |
| `react-native` barrel rewrites (`rn-imports.ts`) | 11 | **255** | Eliminates pulling full `react-native/index.js` |
| **User TS/TSX modules hitting Babel** | **0 / 15 (0%)** | **0 / 404 (0%)** | **100% compiled in Rust** |
| Overall Babel share of graph | 91.4% | **52.4%** | Drops toward ~10–15% in multi-thousand-module apps |

Because `react-native`'s 465 Flow files are a **fixed one-time constant** cached on disk by SHA-256, adding 389 user TypeScript/TSX modules added about 40 ms to `vite-native`'s cold release JS bundle, and dev HMR stayed under 15 ms.

---

## 4. Honest Tradeoffs & Where Metro Ties or Wins Today

1. **`hermesc` bytecode size & time on tiny starter apps:**
   - Both Metro and `vite-native` invoke the exact same `hermesc -O` binary at the end of a release build, and `hermesc` accounts for ~65–75% of total warm release build time on both bundlers.
   - On minimal starter fixtures (where ~90% of bundled code is React Native core + `expo/virtual/streams.js` and almost nothing is dead code), `vite-native` produces **19–25% smaller minified JS**, while `hermesc -O` on the single-scope IIFE emits ~1% more `.hbc` bytes than on Metro's per-module `__d(...)` functions.
   - On large real-world apps with barrel exports and third-party libraries (thousands of modules), Rolldown's cross-module tree-shaking removes unused modules: `.hbc` was 19% smaller on the 4,600-module app above.

2. **Repeat release builds of large apps:**
   - Metro reads finished modules from its cache, while Rolldown links and minifies the whole app again: 3.2 s against 2.4 s on the app above.

3. **Apps where every user file invokes Babel, including any app with React Compiler on:**
   - Babel runs in up to four worker threads when many files need it, which takes about 1 GB more memory at its peak. `maxWorkers` or `--max-workers` changes the limit. With one worker, the cold build above took 25 s.
   - A plugin option that holds a function keeps its files on the main thread, except React Compiler's `sources`.
   - Keep `worklets: "auto"` (selective prefilter) and `babel.include` narrow, so most files stay on the Rust Oxc path.

4. **OTA (`eas update` / `expo export`):**
   - Native builds use `vite-native` through Gradle and Xcode. `eas update` and `expo export` still bundle with Metro unless you run `vite-native export` first and publish with `eas update --skip-bundler`.
