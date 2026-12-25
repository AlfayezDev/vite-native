# Performance

Measured with two generated Expo apps and one production app. In short: Fast Refresh and restarting the dev server are much faster than with Metro, the first release bundle takes half the time or less, and Metro is faster at bundling a large app a second time.

To measure on your own machine:

```bash
pnpm build && pnpm bench
```

## A new app

15 files of its own, 513 modules in a release build.

| | Metro | vite-native | |
|---|---:|---:|---|
| Release bundle, without a cache | 3,670 ms | 1,104 ms | 3.3× faster |
| Release bundle, with a cache | 641 ms | 384 ms | 1.7× faster |
| Including `hermesc`, without a cache | 4,494 ms | 2,053 ms | 2.2× faster |
| Including `hermesc`, with a cache | 1,465 ms | 1,333 ms | about the same |
| Dev server and first bundle, without a cache | 3,149 ms | 1,312 ms | 2.4× faster |
| Dev server and first bundle, with a cache | 890 ms | 69 ms | 12.9× faster |
| Fast Refresh | 175 ms | 8 ms | 21.9× faster |
| JavaScript | 859 KB | 698 KB | 18.8% smaller |
| Hermes bytecode | 1,023 KB | 1,038 KB | 1.4% larger |
| Hermes bytecode, gzipped | 457 KB | 468 KB | 2.4% larger |

## A medium app

404 files of its own, 895 modules in a release build.

| | Metro | vite-native | |
|---|---:|---:|---|
| Release bundle, without a cache | 4,088 ms | 1,145 ms | 3.6× faster |
| Release bundle, with a cache | 700 ms | 445 ms | 1.6× faster |
| Including `hermesc`, without a cache | 5,099 ms | 2,373 ms | 2.1× faster |
| Including `hermesc`, with a cache | 1,711 ms | 1,673 ms | about the same |
| Dev server and first bundle, without a cache | 3,362 ms | 1,412 ms | 2.4× faster |
| Dev server and first bundle, with a cache | 918 ms | 102 ms | 9.0× faster |
| Fast Refresh | 172 ms | 11 ms | 15.6× faster |
| JavaScript | 1,025 KB | 769 KB | 25.0% smaller |
| Hermes bytecode | 1,237 KB | 1,230 KB | 0.6% smaller |
| Hermes bytecode, gzipped | 482 KB | 491 KB | 1.9% larger |

## A production app

4,600 modules on Android, with React Compiler, which Expo's template turns on.

| | Metro | vite-native | |
|---|---:|---:|---|
| Release bundle, without a cache | 22.1 s | 10.9 s | 2.0× faster |
| Release bundle, with a cache | 2.4 s | 3.2 s | Metro 1.3× faster |
| Dev server and first bundle, without a cache | 10.2 s | 11.1 s | Metro 1.1× faster |
| Dev server and first bundle, with a cache | 2.7 s | 0.8 s | 3.5× faster |
| Opening the app, release build | 1.35 s | 1.33 s | about the same |
| JavaScript | 12.8 MB | 10.5 MB | 18.3% smaller |
| Hermes bytecode | 17.1 MB | 13.8 MB | 19.2% smaller |

## Where the difference comes from

Metro compiles every file with Babel. `vite-native` compiles yours with Oxc, and only uses Babel for what Oxc cannot do: Flow types, Worklets, React Compiler and a few patterns that Hermes needs rewritten. In both generated apps, that was none of their own files and 465 files of React Native, which are cached after the first build. Going from 15 files to 404 added 40 ms to a release bundle.

Fast Refresh compiles the file you saved and sends it to the app, without going through the rest of the graph.

The dev server keeps compiled files on disk. On the next start it compares modification times and only reads what changed.

Release bundles leave out code that nothing uses, across all modules. Large apps have more of it, so they shrink more.

## Where Metro is as fast or faster

**Bundling a large app again.** Metro reads finished modules from its cache. Rolldown links and minifies the whole app each time.

**Apps with React Compiler.** It is a Babel plugin and runs on every file, so there is less for Oxc to save. `vite-native` spreads the work over up to four threads, which need about 1 GB more memory at their peak. With one thread, the first release bundle above took 25 s. You can set the number with `maxWorkers`.

**Bytecode of small apps.** There is little unused code in them, and `hermesc` turns one large function into slightly more bytecode than Metro's many small ones.

**`hermesc` itself.** Both use the same one, and in small apps it takes longer than bundling. That is why release builds with a cache end up about the same.

## How this was measured

- AMD Ryzen 7 7800X3D, 62 GB of memory, Linux 7.3.10, Node 26.14.0
- React Native 0.89.0, Expo 59.0.6, Vite 8.4.5, Rolldown 1.5.1, `@expo/metro` 58.1.1
- **Generated apps:** both bundlers get the same files, made by [`benchmarks/fixtures.ts`](../benchmarks/fixtures.ts). Each release build runs in a process of its own. Numbers with a cache are the median of five builds, those of `hermesc` of three. Fast Refresh is the median of five edits to a component, from writing the file until the server has sent the update. The raw results are in [`benchmarks/results.json`](../benchmarks/results.json).
- **Production app:** one release build without a cache and three with one, taking turns between the bundlers, and two starts of the dev server each. Opening the app is the time from process start to the first render call on an x86_64 emulator, over 12 launches with Metro and 10 with an earlier version of `vite-native`.

Timings vary from run to run, mostly those without a cache.
