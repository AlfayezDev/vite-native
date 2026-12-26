/** Does what the README says in a new Expo app, with this package installed from a tarball. `node scripts/first-run.ts [npm|pnpm|bun] [--gradle]` */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const manager = process.argv.slice(2).find((arg) => !arg.startsWith("-")) ?? "npm";
const packageRoot = resolve(import.meta.dirname, "..");
const work = realpathSync.native(mkdtempSync(join(tmpdir(), "vn-first-run-")));
const app = join(work, "app");
const windows = process.platform === "win32";
/** Windows opens the folder with any capitals, and gives programs the name that was typed. */
const typedApp = windows ? join(work, "APP") : app;
const env = { ...process.env, CI: "1", EXPO_NO_TELEMETRY: "1" };
const runner = { npm: "npx", pnpm: "pnpm exec", bun: "bunx" }[manager]!;
const add = { npm: "npm install --save-dev", pnpm: "pnpm add -D", bun: "bun add -d" }[manager]!;

function run(command: string, cwd: string): string {
  console.log(`\n$ ${command}`);
  const { status, stdout, stderr } = spawnSync(command, { cwd, env, shell: true, encoding: "utf8", maxBuffer: 1e9 });
  const output = `${stdout}${stderr}`;
  console.log(output.split("\n").slice(-25).join("\n"));
  if (status !== 0) throw new Error(`${command} exited with ${status}`);
  return output;
}

function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(`Failed: ${what}`);
  console.log(`  ok  ${what}`);
}

async function until<T>(what: string, attempt: () => Promise<T | undefined>): Promise<T> {
  for (const end = Date.now() + 60_000; Date.now() < end; await new Promise((done) => setTimeout(done, 500))) {
    const value = await attempt().catch(() => undefined);
    if (value !== undefined) return value;
  }
  throw new Error(`Timed out: ${what}`);
}

function stop(child: ChildProcess): void {
  if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  else process.kill(-child.pid!, "SIGTERM");
}

run(`pnpm pack --pack-destination "${work}"`, packageRoot);
const tarball = join(work, readdirSync(work).find((file) => file.endsWith(".tgz"))!);
run("npx --yes create-expo-app@latest app --yes --no-install", work);
if (manager === "pnpm")
  writeFileSync(join(app, "pnpm-workspace.yaml"), "nodeLinker: isolated\nallowBuilds:\n  esbuild: true\n");
run(`${manager} install`, app);
run(`${add} "${tarball}" vite`, app);
run(`${runner} vite-native init`, app);
check(!run(`${runner} vite-native doctor`, app).includes("[fail]"), "doctor finds no problem");

const { scripts } = JSON.parse(readFileSync(join(app, "package.json"), "utf8")) as { scripts: Record<string, string> };
check(scripts.start === "vite-native dev" && scripts.android === "vite-native android", "init changed the scripts");

const port = 8099;
const server = spawn(`${runner} vite-native dev --port ${port}`, {
  cwd: typedApp,
  env,
  shell: true,
  stdio: "inherit",
  detached: !windows,
});
try {
  for (const platform of ["android", "ios"]) {
    const url = await until(`the manifest for ${platform}`, async () => {
      const headers = { "expo-platform": platform, accept: "application/expo+json" };
      const manifest = (await (await fetch(`http://127.0.0.1:${port}/`, { headers })).json()) as {
        launchAsset: { url: string };
      };
      return manifest.launchAsset.url;
    });
    const bundle = await fetch(url);
    const code = await bundle.text();
    check(bundle.status === 200 && code.length > 1e6, `the dev bundle for ${platform}: ${code.length} bytes`);
    const map = await fetch(url.replace(".bundle?", ".map?"));
    const { sections } = (await map.json()) as { sections: { map: { sources: string[] } }[] };
    const sources = sections.flatMap((section) => section.map.sources);
    check(
      sources.some((source) => /src[\\/]app[\\/]index\.tsx$/.test(source)),
      "its source map has the app's files",
    );
    const spellings = new Map([...new Set(sources)].map((source) => [source.toLowerCase(), source]));
    const twice = [...new Set(sources)].filter((source) => spellings.get(source.toLowerCase()) !== source);
    check(twice.length === 0, `no file is loaded twice ${twice.slice(0, 5)}`);
  }
  const messages: string[] = [];
  const socket = new WebSocket(`ws://127.0.0.1:${port}/__vite_native_hmr?platform=android`);
  socket.addEventListener("message", ({ data }) => messages.push(String(data)));
  const received = (text: string) =>
    until(text, async () => messages.find((message) => message.includes('"type":"update"') && message.includes(text)));
  await until("the connection for updates", async () => messages[0]);
  const home = join(app, "src/app/index.tsx");
  writeFileSync(
    home,
    readFileSync(home, "utf8").replace("export default", 'export const EDIT = "edited";\nexport default'),
  );
  await received("edited");
  check(!messages.some((message) => message.includes('"type":"reload"')), "an edit reaches the app without a reload");
  writeFileSync(join(app, "src/app/added.tsx"), 'export default function Added() {\n  return "new route";\n}\n');
  await received("new route");
  check(
    messages.some((message) => message.includes("./added.tsx")),
    "a new route reaches the app",
  );
  socket.close();
} finally {
  stop(server);
}

for (const platform of ["android", "ios"]) {
  const file = join(work, `${platform}.hbc`);
  run(
    `${runner} vite-native bundle --platform ${platform} --dev false --entry-file node_modules/expo-router/entry.js --bundle-output "${file}"`,
    typedApp,
  );
  check(
    readFileSync(file).readUInt32LE(0) === 0x03bc1fc6,
    `Hermes bytecode for ${platform}: ${statSync(file).size} bytes`,
  );
}
run(`${runner} vite-native export`, app);
check(statSync(join(app, "dist/metadata.json")).isFile(), "export writes an update");

run(`${runner} expo prebuild --platform android --no-install`, app);
if (process.argv.includes("--gradle")) {
  // CI has no device, which Expo's CLI says after it has started, or it gives up on a slow `adb`.
  const { stdout, stderr } = spawnSync(`${runner} vite-native android --no-bundler`, {
    cwd: app,
    env,
    shell: true,
    encoding: "utf8",
  });
  console.log(stdout + stderr);
  check(
    /no (android )?(connected )?(device|emulator)|ADB device discovery/i.test(stdout + stderr),
    "vite-native android starts Expo's CLI",
  );
  const gradlew = windows ? ".\\gradlew.bat" : "./gradlew";
  const output = run(`${gradlew} :app:createBundleReleaseJsAndAssets --console=plain`, join(app, "android"));
  check(/vite-native bundle \(android/.test(output), "Gradle bundles with vite-native");
}
console.log(`\nThe first run works with ${manager} on ${process.platform}`);
