# Performance: `vite-native` vs. Metro

This document explains **why** `vite-native` behaves differently from Metro at each stage of the bundling pipeline, reports **reproducible side-by-side measurements** on React Native 0.89 + Expo 59, and states clearly **where Metro still ties or wins today**.

---

## 1. Architectural Differences

| Stage | Metro (`@expo/metro` + `babel-preset-expo`) | `vite-native` (Vite 8 / Rolldown + Oxc) | Practical Effect |
|---|---|---|---|
| **Graph & resolution** | Upfront JS HasteMap crawl (`metro-file-map`) + JS resolver | Vite 8 Rust `oxc_resolver` + lazy parallel-wave BFS from entry | No HasteMap crawl stalls in monorepos; clean pnpm & `exports` handling |
| **User code transforms (TS / JSX / Fast Refresh)** | Node worker pool runs **Babel** on **100%** of JS/TS/JSX files | **Rust Oxc** (`rolldown/experimental`) compiles TS + JSX + `$RefreshReg$`/`$RefreshSig$` + async generators in one native pass | **0% of user TS/TSX files hit Babel** by default; scales near-linearly as user code grows |
| **Babel scope (Flow, Codegen, Worklets, Hermes loops)** | Runs across the entire graph | **Selective, prefiltered, SHA-256 disk-cached Babel**—only Flow-typed RN internals, `codegenNativeComponent`, worklet files, class static blocks, and loop-captured closures (2-stage linear scan + Oxc AST capture analysis) | Babel stays pinned to the fixed RN Flow core (~467 files) instead of growing with your app |
| **Incremental HMR / Fast Refresh** | Graph diff + Babel worker IPC + Metro delta serializer + `metro-runtime` | Vite watcher → single-module Oxc + esbuild CJS wrap → direct WS JSON patch + client React Refresh boundary propagation (zero `metro-runtime`) | **4–7 ms** server-to-WS HMR patch latency vs **187–188 ms** in Metro (**26–47× faster**) |
| **Production bundling & tree-shaking** | CJS module concatenation; `import { View } from "react-native"` pulls in `react-native/index.js` | **Rust Rolldown** scope-hoisted IIFE + `rn-imports.ts` AST deep-subpath rewriter + `Platform.select` prod constant folding | **2.5–3× faster** cold JS builds, **1.6–1.7× faster** warm JS builds, **23–27% smaller** JS, **~4% smaller** gzipped `.hbc` |
| **Source maps & symbolication** | Flattened source map assembly | Dev: O(N) ECMA-426 v3 `sections` index map + O(log N) binary-search `/symbolicate`; Prod: composed `.hbc.map` via `@jridgewell/remapping` | Fast dev bundle emission without flattening VLQ mappings on every request |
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

### Tier A — Starter App (15 user modules · 515 prod / 607 dev modules)

| Benchmark | Metro | `vite-native` | Comparison |
|---|---:|---:|---|
| Release JS bundle — **cold cache** | 5,296 ms | **1,780 ms** | **2.98× faster** |
| Release JS bundle — **warm cache (p50)** | 714 ms | **451 ms** | **1.58× faster** |
| Release total — **cold (JS + `hermesc -O`)** | 7,124 ms | **2,975 ms** | **2.39× faster** |
| Release total — **warm (JS p50 + `hermesc -O`)** | 2,542 ms | **1,646 ms** | **1.54× faster** |
| Release JS size (minified) | 859 KB (879,676 B) | **659 KB (675,288 B)** | **-23.2%** |
| Release `.hbc` bytecode size | 1,023 KB (1,048,048 B) | **1,009 KB (1,033,700 B)** | **-1.4%** |
| Release `.hbc` gzipped | 457 KB (468,118 B) | **439 KB (449,205 B)** | **-4.0%** |
| Dev server cold boot + first bundle | **3,378 ms** | 3,783 ms | Metro 1.12× faster |
| Dev server warm restart + first bundle | **907 ms** | 1,179 ms | Metro 1.30× faster |
| **Dev leaf component HMR (p50 / p95)** | 188 ms / 191 ms | **4 ms / 4 ms** | **47.0× faster** |
| Dev shared utility HMR (p50) | — | **2 ms** | — |

---

### Tier B — Medium App (404 user modules · 897 prod / 1,005 dev modules)

Adds 100 screens, 150 stateful React components, 100 TypeScript utility modules, 50 barrel files, and 10 `@2x` PNG assets on top of React Native 0.89 + Expo 59:

| Benchmark | Metro | `vite-native` | Comparison |
|---|---:|---:|---|
| Release JS bundle — **cold cache** | 4,274 ms | **1,727 ms** | **2.47× faster** |
| Release JS bundle — **warm cache (p50)** | 994 ms | **570 ms** | **1.74× faster** |
| Release total — **cold (JS + `hermesc -O`)** | 5,808 ms | **3,512 ms** | **1.65× faster** |
| Release total — **warm (JS p50 + `hermesc -O`)** | 2,528 ms | **2,355 ms** | **1.07× faster** |
| Release JS size (minified) | 1,025 KB (1,049,553 B) | **746 KB (764,292 B)** | **-27.2%** |
| Release `.hbc` bytecode size | 1,237 KB (1,266,916 B) | **1,194 KB (1,222,524 B)** | **-3.5%** |
| Release `.hbc` gzipped | 482 KB (493,216 B) | **461 KB (472,301 B)** | **-4.2%** |
| Dev server cold boot + first bundle | 3,668 ms | **3,338 ms** | **1.10× faster** |
| Dev server warm restart + first bundle | **965 ms** | 1,449 ms | Metro 1.50× faster |
| **Dev leaf component HMR (p50 / p95)** | 187 ms / 206 ms | **7 ms / 7 ms** | **26.7× faster** |
| Dev shared utility HMR (p50) | — | **4 ms** | — |

---

## 3. Why Scaling Improves With App Size (Babel Avoidance Audit)

From `buildNativeBundle().transformStats` on both tiers:

| Stat | Tier A (15 user files) | Tier B (404 user files) | Notes |
|---|---:|---:|---|
| Total bundled modules | 515 | 897 | +382 modules |
| Flow files stripped via Babel | **467** | **467** | Fixed constant (`node_modules/react-native/` Flow core) |
| Loop block-scoping Babel transforms | **4** | **4** | 2-stage scanner + Oxc AST skips ~99.5% of files |
| Async-generator / static-block Babel transforms | 0 | 0 | Handled in Rust Oxc |
| `react-native` barrel rewrites (`rn-imports.ts`) | 11 | **255** | Eliminates pulling full `react-native/index.js` |
| **User TS/TSX modules hitting Babel** | **0 / 15 (0%)** | **0 / 404 (0%)** | **100% compiled in Rust** |
| Overall Babel share of graph | 91.5% | **52.5%** | Drops toward ~15–20% in 2,000-module apps |

Because `react-native`'s 467 Flow files are a **fixed one-time constant** cached on disk by SHA-256, adding 389 user TypeScript/TSX modules barely moved `vite-native`'s release bundle time (cold JS stayed ~1.7–2.0 s; warm JS grew by only +119 ms, vs +280 ms in Metro) while dev HMR stayed at **4–7 ms**.

---

## 4. Honest Tradeoffs & Where Metro Ties or Wins Today

1. **Warm dev server restart (first bundle after restarting `dev`):**
   - On Tier B (1,005 dev modules), Metro served its warm first dev bundle in **965 ms** vs `vite-native`'s **1,449 ms**.
   - **Why:** Metro's `FileStore` caches final CJS-wrapped dev modules on disk, whereas `vite-native` currently caches Babel outputs (`flow/`, `codegen/`, `hermes-compat/`) on disk and re-runs in-process Oxc + esbuild CJS wrapping when a fresh dev server starts.
   - **Once the dev server is running**, every edit is **4–7 ms** in `vite-native` vs **~187 ms** in Metro—and adding a dev CJS disk cache in `NativeDevBundler` is a straightforward future optimization.

2. **First-ever cold dev boot on Flow-heavy RN internals:**
   - On the tiny Tier A starter app (where 91% of modules are Flow-typed `react-native` core files), Metro's multi-core Babel worker pool slightly edged out `vite-native`'s single-process cold Flow pass (3,378 ms vs 3,783 ms). Once `react-native`'s Flow files are in `.vite-native/cache/flow/` (or as user TS/TSX modules outnumber RN core), `vite-native` pulls ahead.

3. **Apps where every user file invokes Babel:**
   - Enabling `worklets: { all: true }`, broad `babel.plugins`, or React Compiler across every file shifts cold transform work back into Babel. Keep `worklets: "auto"` (selective prefilter) and narrow `babel.include` regexes so most files stay on the Rust Oxc path.

4. **`hermesc` compilation floor:**
   - Both Metro and `vite-native` invoke the exact same `hermesc -O` binary at the end of a release build. `vite-native` reduces `hermesc` work and final `.hbc` size through Rolldown tree-shaking, `Platform.select` folding, and `rn-imports.ts` deep-path rewriting, but `hermesc` still accounts for ~60–75% of total warm release build time on both bundlers.

5. **OTA (`eas update` / `expo export`):**
   - Local & EAS native builds use `vite-native` automatically via Gradle/Xcode. Expo's `eas update` / `expo export` still invokes Metro internally unless paired with a custom OTA script calling `vite-native build`.
