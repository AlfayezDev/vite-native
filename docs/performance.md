# Performance: `vite-native` vs. Metro

This document explains **why** `vite-native` behaves differently from Metro at each stage of the bundling pipeline, reports **reproducible side-by-side measurements** on React Native 0.89 + Expo 59, and states clearly **where Metro still ties or wins today**.

---

## 1. Architectural Differences

| Stage | Metro (`@expo/metro` + `babel-preset-expo`) | `vite-native` (Vite 8 / Rolldown + Oxc) | Practical Effect |
|---|---|---|---|
| **Graph & resolution** | Upfront JS HasteMap crawl (`metro-file-map`) + JS resolver | Vite 8 Rust `oxc_resolver` + lazy parallel-wave BFS from entry | No HasteMap crawl stalls in monorepos; clean pnpm & `exports` handling |
| **User code transforms (TS / JSX / Fast Refresh)** | Node worker pool runs **Babel** on **100%** of JS/TS/JSX files | **Rust Oxc** (`rolldown/experimental`) compiles TS + JSX + `$RefreshReg$`/`$RefreshSig$` + async generators in one native pass | **0% of user TS/TSX files hit Babel** by default; scales near-linearly as user code grows |
| **Babel scope (Flow, Codegen, Worklets, Hermes loops)** | Runs across the entire graph | **Selective, prefiltered, SHA-256 disk-cached Babel**—only Flow-typed RN internals, `codegenNativeComponent`, worklet files, class static blocks, and loop-captured closures (2-stage linear scan + Oxc AST capture analysis) | Babel stays pinned to the fixed RN Flow core (~467 files) instead of growing with your app |
| **Incremental HMR / Fast Refresh** | Graph diff + Babel worker IPC + Metro delta serializer + `metro-runtime` | Vite watcher → single-module Oxc + parallel async esbuild CJS wrap → direct WS JSON patch + client React Refresh boundary propagation (zero `metro-runtime`) | **9–10 ms** server-to-WS HMR patch latency vs **183–188 ms** in Metro (**19–20× faster**) |
| **Warm dev server restart** | `metro-file-map` crawl + `FileStore` CJS disk cache | Binary V8 persistent dev CJS cache (`.vite-native/cache/dev-cjs-*.v8`) with stat/hash + directory-`mtime` resolution validation and lazy sidecar source maps (`.maps.v8`) | **74–123 ms** warm dev boot vs **873–932 ms** in Metro (**7.6–11.8× faster**) |
| **Production bundling & tree-shaking** | CJS module concatenation; `import { View } from "react-native"` pulls in `react-native/index.js` | **Rust Rolldown** scope-hoisted IIFE + `rn-imports.ts` AST deep-subpath rewriter + `Platform.select` prod constant folding | **2.5–3.1× faster** cold JS builds, **1.4× faster** warm JS builds, **16–21% smaller** minified JS (and up to ~30% smaller `.hbc` on large multi-thousand-module apps) |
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
| Release JS bundle — **cold cache** | 4,659 ms | **1,495 ms** | **3.12× faster** |
| Release JS bundle — **warm cache (p50)** | 632 ms | **450 ms** | **1.40× faster** |
| Release total — **cold (JS + `hermesc -O`)** | 6,257 ms | **3,579 ms** | **1.75× faster** |
| Release total — **warm (JS p50 + `hermesc -O`)** | **2,230 ms** | 2,534 ms | Metro 1.14× faster (`hermesc` floor) |
| Release JS size (minified) | 859 KB (879,676 B) | **721 KB (737,803 B)** | **-16.1%** |
| Release `.hbc` bytecode size | **1,023 KB (1,048,048 B)** | 1,106 KB (1,132,256 B) | +8.0% on minimal RN core |
| Release `.hbc` gzipped | **457 KB (468,118 B)** | 483 KB (494,870 B) | +5.7% |
| Dev server cold boot + first bundle | 3,056 ms | **2,026 ms** | **1.51× faster** |
| **Dev server warm restart + first bundle** | 873 ms | **74 ms** | **11.8× faster** |
| **Dev leaf component HMR (p50 / p95)** | 183 ms / 188 ms | **9 ms / 10 ms** | **20.3× faster** |
| Dev shared utility HMR (p50) | — | **6 ms** | — |

---

### Tier B — Medium App (404 user modules · 898 prod / 1,006 dev modules)

Adds 100 screens, 150 stateful React components, 100 TypeScript utility modules, 50 barrel files, and 10 `@2x` PNG assets on top of React Native 0.89 + Expo 59:

| Benchmark | Metro | `vite-native` | Comparison |
|---|---:|---:|---|
| Release JS bundle — **cold cache** | 3,985 ms | **1,625 ms** | **2.45× faster** |
| Release JS bundle — **warm cache (p50)** | 710 ms | **505 ms** | **1.41× faster** |
| Release total — **cold (JS + `hermesc -O`)** | 5,103 ms | **3,055 ms** | **1.67× faster** |
| Release total — **warm (JS p50 + `hermesc -O`)** | **1,828 ms** | 1,935 ms | ~tie (`hermesc` floor) |
| Release JS size (minified) | 1,025 KB (1,049,553 B) | **807 KB (826,852 B)** | **-21.2%** |
| Release `.hbc` bytecode size | **1,237 KB (1,266,916 B)** | 1,294 KB (1,325,224 B) | +4.6% on minimal RN core |
| Release `.hbc` gzipped | **482 KB (493,216 B)** | 506 KB (518,342 B) | +5.1% |
| Dev server cold boot + first bundle | 3,546 ms | **2,245 ms** | **1.58× faster** |
| **Dev server warm restart + first bundle** | 932 ms | **123 ms** | **7.58× faster** |
| **Dev leaf component HMR (p50 / p95)** | 188 ms / 202 ms | **10 ms / 12 ms** | **18.8× faster** |
| Dev shared utility HMR (p50) | — | **8 ms** | — |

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

Because `react-native`'s 467 Flow files are a **fixed one-time constant** cached on disk by SHA-256, adding 389 user TypeScript/TSX modules barely moved `vite-native`'s release JS bundle time (cold JS grew only +130 ms; warm JS grew only +55 ms) while dev HMR stayed at **9–10 ms** and warm dev server restarts stayed at **74–123 ms**.

---

## 4. Honest Tradeoffs & Where Metro Ties or Wins Today

1. **`hermesc` bytecode size & time on tiny starter apps:**
   - Both Metro and `vite-native` invoke the exact same `hermesc -O` binary at the end of a release build, and `hermesc` accounts for ~65–75% of total warm release build time on both bundlers.
   - On minimal starter fixtures (where ~90% of bundled code is React Native core + `expo/virtual/streams.js` and almost nothing is dead code), `vite-native` produces **16–21% smaller minified JS**, while `hermesc -O` on the single-scope IIFE emits ~5–8% more `.hbc` bytes than on Metro's per-module `__d(...)` functions.
   - On large real-world apps with barrel exports and third-party libraries (thousands of modules), Rolldown's cross-module tree-shaking removes hundreds of unused modules and significantly shrinks both JS and `.hbc` bytecode (by ~30% in multi-thousand-module testing).

2. **Apps where every user file invokes Babel:**
   - Enabling `worklets: { all: true }`, broad `babel.plugins`, or React Compiler across every file shifts cold transform work back into Babel. Keep `worklets: "auto"` (selective prefilter) and narrow `babel.include` regexes so most files stay on the Rust Oxc path.

3. **OTA (`eas update` / `expo export`):**
   - Local & EAS native builds use `vite-native` automatically via Gradle/Xcode. Expo's `eas update` / `expo export` still invokes Metro internally unless paired with a custom OTA script calling `vite-native build`.
