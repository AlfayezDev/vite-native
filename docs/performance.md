# Performance: `vite-native` vs. Metro

This document explains **why** `vite-native` behaves differently from Metro at each stage of the bundling pipeline, reports **reproducible side-by-side measurements** on React Native 0.89 + Expo 59, and states clearly **where Metro still ties or wins today**.

---

## 1. Architectural Differences

| Stage | Metro (`@expo/metro` + `babel-preset-expo`) | `vite-native` (Vite 8 / Rolldown + Oxc) | Practical Effect |
|---|---|---|---|
| **Graph & resolution** | Upfront JS HasteMap crawl (`metro-file-map`) + JS resolver | Vite 8 Rust `oxc_resolver` + lazy parallel-wave BFS from entry | No HasteMap crawl stalls in monorepos; clean pnpm & `exports` handling |
| **User code transforms (TS / JSX / Fast Refresh)** | Node worker pool runs **Babel** on **100%** of JS/TS/JSX files | **Rust Oxc** (`rolldown/experimental`) compiles TS + JSX + `$RefreshReg$`/`$RefreshSig$` + async generators in one native pass | **0% of user TS/TSX files hit Babel** unless React Compiler is on; scales near-linearly as user code grows |
| **Babel scope (Flow, Codegen, Worklets, Hermes loops)** | Runs across the entire graph | **Selective, prefiltered, SHA-256 disk-cached Babel**—only Flow-typed RN internals, `codegenNativeComponent`, worklet files, class static blocks, and loop-captured closures (2-stage linear scan + Oxc AST capture analysis) | Babel stays pinned to the fixed RN Flow core (~467 files) instead of growing with your app |
| **Incremental HMR / Fast Refresh** | Graph diff + Babel worker IPC + Metro delta serializer + `metro-runtime` | Vite watcher → single-module Oxc + parallel async esbuild CJS wrap → direct WS JSON patch + client React Refresh boundary propagation (zero `metro-runtime`) | **7–14 ms** server-to-WS HMR patch latency vs **166–192 ms** in Metro (**13–27× faster**) |
| **Warm dev server restart** | `metro-file-map` crawl + `FileStore` CJS disk cache | Binary V8 persistent dev CJS cache (`.vite-native/cache/dev-cjs-*.v8`) with stat/hash + directory-`mtime` resolution validation and lazy sidecar source maps (`.maps.v8`) | **76–148 ms** warm dev boot vs **890–1,170 ms** in Metro (**6–12× faster**) |
| **Production bundling & tree-shaking** | CJS module concatenation; `import { View } from "react-native"` pulls in `react-native/index.js` | **Rust Rolldown** scope-hoisted IIFE + `rn-imports.ts` AST deep-subpath rewriter + `Platform.select` prod constant folding | About **2–3× faster** cold JS builds without React Compiler, warm builds about the same, **16–21% smaller** minified JS. `.hbc` is a few percent larger on small apps and smaller on large ones |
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

### Tier A — Starter App (15 user modules · 516 prod / 608 dev modules)

| Benchmark | Metro | `vite-native` | Comparison |
|---|---:|---:|---|
| Release JS bundle, cold | 4,531 ms | 1,523 ms | **3.0× faster** |
| Release JS bundle, warm (p50) | 695 ms | 557 ms | about the same |
| Release total with `hermesc -O`, cold | 5,995 ms | 2,732 ms | **2.2× faster** |
| Release total with `hermesc -O`, warm | 2,159 ms | 1,766 ms | about the same |
| Release JS size (minified) | 859 KB | 722 KB | -16.0% |
| Release `.hbc` size | 1,023 KB | 1,098 KB | +7.3% |
| Release `.hbc` size, gzipped | 457 KB | 480 KB | +4.9% |
| Dev server, cold start + first bundle | 3,717 ms | 2,123 ms | **1.8× faster** |
| Dev server, warm start + first bundle | 890 ms | 78 ms | **11.4× faster** |
| Fast Refresh, leaf component (p50) | 189 ms | 10 ms | **18.9× faster** |

---

### Tier B — Medium App (404 user modules · 898 prod / 1,006 dev modules)

Adds 100 screens, 150 stateful React components, 100 TypeScript utility modules, 50 barrel files, and 10 `@2x` PNG assets on top of React Native 0.89 + Expo 59:

| Benchmark | Metro | `vite-native` | Comparison |
|---|---:|---:|---|
| Release JS bundle, cold | 4,573 ms | 1,777 ms | **2.6× faster** |
| Release JS bundle, warm (p50) | 710 ms | 579 ms | about the same |
| Release total with `hermesc -O`, cold | 6,113 ms | 3,295 ms | **1.9× faster** |
| Release total with `hermesc -O`, warm | 2,250 ms | 2,097 ms | about the same |
| Release JS size (minified) | 1,025 KB | 809 KB | -21.1% |
| Release `.hbc` size | 1,237 KB | 1,282 KB | +3.6% |
| Release `.hbc` size, gzipped | 482 KB | 501 KB | +4.0% |
| Dev server, cold start + first bundle | 3,696 ms | 2,376 ms | **1.6× faster** |
| Dev server, warm start + first bundle | 923 ms | 121 ms | **7.6× faster** |
| Fast Refresh, leaf component (p50) | 186 ms | 14 ms | **13.3× faster** |

Timings vary between runs. Over four runs of this tier, the cold JS bundle took 1,777–2,039 ms against 4,573–6,075 ms for Metro, and the warm one 579–849 ms against 710–793 ms, so treat warm release builds as a tie. The table shows the second of those runs.

### A large production app (4,600 modules, Android)

React Compiler runs Babel on every file of the app, in both bundlers. Expo's default template turns it on, and it removes the cold-build advantage:

| Release build, React Compiler on in both | Metro | `vite-native` | Comparison |
|---|---:|---:|---|
| JS bundle, cold | 39.1 s | 40.0 s | about the same |
| JS bundle, warm | 2.9 s | 6.3 s | Metro 2.2× faster |
| JS size (minified) | 12.8 MB | 12.2 MB | -4.9% |
| `.hbc` size | 17.1 MB | 15.0 MB | -12.6% |

---

## 3. Why Scaling Improves With App Size (Babel Avoidance Audit)

From `buildNativeBundle().transformStats` on both tiers:

| Stat | Tier A (15 user files) | Tier B (404 user files) | Notes |
|---|---:|---:|---|
| Total bundled modules | 516 | 898 | +382 modules |
| Flow files stripped via Babel | **467** | **467** | Fixed constant (`node_modules/react-native/` Flow core) |
| Loop block-scoping Babel transforms | **4** | **4** | 2-stage scanner + Oxc AST skips ~99.5% of files |
| Async-generator / static-block Babel transforms | 0 | 0 | Handled in Rust Oxc |
| `react-native` barrel rewrites (`rn-imports.ts`) | 11 | **255** | Eliminates pulling full `react-native/index.js` |
| **User TS/TSX modules hitting Babel** | **0 / 15 (0%)** | **0 / 404 (0%)** | **100% compiled in Rust** |
| Overall Babel share of graph | 91.3% | **52.4%** | Drops toward ~10–15% in multi-thousand-module apps |

Because `react-native`'s 467 Flow files are a **fixed one-time constant** cached on disk by SHA-256, adding 389 user TypeScript/TSX modules added about 250 ms to `vite-native`'s cold release JS bundle, and dev HMR stayed under 15 ms.

---

## 4. Honest Tradeoffs & Where Metro Ties or Wins Today

1. **`hermesc` bytecode size & time on tiny starter apps:**
   - Both Metro and `vite-native` invoke the exact same `hermesc -O` binary at the end of a release build, and `hermesc` accounts for ~65–75% of total warm release build time on both bundlers.
   - On minimal starter fixtures (where ~90% of bundled code is React Native core + `expo/virtual/streams.js` and almost nothing is dead code), `vite-native` produces **16–21% smaller minified JS**, while `hermesc -O` on the single-scope IIFE emits ~5–8% more `.hbc` bytes than on Metro's per-module `__d(...)` functions.
   - On large real-world apps with barrel exports and third-party libraries (thousands of modules), Rolldown's cross-module tree-shaking removes unused modules: `.hbc` was 12.6% smaller on the 4,600-module app above.

2. **Apps where every user file invokes Babel, including any app with React Compiler on:**
   - Cold release builds take about as long as Metro's, and warm ones are slower on large apps (6.3 s against 2.9 s above).
   - Enabling `worklets: { all: true }`, broad `babel.plugins`, or React Compiler across every file shifts cold transform work back into Babel. Keep `worklets: "auto"` (selective prefilter) and narrow `babel.include` regexes so most files stay on the Rust Oxc path.

3. **OTA (`eas update` / `expo export`):**
   - Native builds use `vite-native` through Gradle and Xcode. `eas update` and `expo export` still bundle with Metro unless you run `vite-native export` first and publish with `eas update --skip-bundler`.
