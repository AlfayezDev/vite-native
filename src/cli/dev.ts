import { renderUnicodeCompact } from "uqr";
import { type NativeDevServerHandle, startNativeDevServer } from "../core/dev-server.ts";
import { detectLanIp, expoLink, openApp } from "./launcher.ts";

export type DevOptions = {
  readonly root: string;
  readonly port?: number;
  readonly host?: string;
  readonly entryFile?: string;
  readonly resetCache?: boolean;
};

export async function exitAfterFlush(status: number): Promise<never> {
  for (const stream of [process.stdout, process.stderr]) {
    await new Promise<void>((done) => stream.write("", () => done()));
  }
  process.exit(status);
}

const isLocalHost = (host: string | undefined): boolean =>
  host === "localhost" || host === "127.0.0.1" || host === "::1";

/** Whether vite-native already serves this app on the port, for example from another terminal. */
export async function isServing({ root, port = 8081 }: DevOptions): Promise<boolean> {
  try {
    const { headers } = await fetch(`http://localhost:${port}/status`, { signal: AbortSignal.timeout(2000) });
    return headers.get("server") === "vite-native" && headers.get("x-react-native-project-root") === encodeURI(root);
  } catch {
    return false;
  }
}

export async function startServer({ port = 8081, host, ...options }: DevOptions): Promise<NativeDevServerHandle> {
  try {
    return await startNativeDevServer({ ...options, port, host: host ?? true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
    console.error((error as Error).message);
    return await exitAfterFlush(1);
  }
}

async function openDevTools(url: string): Promise<void> {
  const { status } = await fetch(`${url}/open-debugger`, { method: "POST" });
  if (status === 404) console.log("  [vite-native] no app is connected");
}

/** Runs the dev server until it is stopped, with its shortcuts in the terminal. */
export async function runDev(options: DevOptions): Promise<never> {
  const { root } = options;
  const srv = await startServer(options);
  const { port } = srv;
  const lanIp = isLocalHost(options.host) ? undefined : await detectLanIp();
  const link = lanIp && expoLink(root, `${lanIp}:${port}`);

  const printIntro = () => {
    console.log("\n  vite-native\n");
    // White on black in every theme, because some cameras cannot read the inverse.
    if (link && process.stdout.isTTY) {
      const lines = renderUnicodeCompact(link, { border: 2 }).split("\n");
      console.log(`${lines.map((line) => `  \u001b[97;40m${line}\u001b[0m`).join("\n")}\n`);
    }
    console.log(`  Local:   http://localhost:${port}`);
    if (lanIp) console.log(`  Network: http://${lanIp}:${port}`);
    if (link) console.log(`  Expo:    ${link}`);
    console.log("\n  [a] Android · [i] iOS · [j] DevTools · [r] reload · [d] dev menu · [c] clear · [q] quit\n");
  };
  printIntro();

  const stop = async () => {
    await srv.close();
    process.exit(0);
  };
  process.once("SIGINT", () => void stop());
  process.once("SIGTERM", () => void stop());
  if (process.stdin.isTTY) {
    const shortcuts: Record<string, [log: string, action: () => unknown]> = {
      a: ["opening the app on Android...", () => openApp(root, "android", port)],
      i: ["opening the app on iOS...", () => openApp(root, "ios", port)],
      j: ["opening React Native DevTools...", () => openDevTools(`http://localhost:${port}`)],
      r: ["reloading connected devices...", srv.reloadAll],
      d: ["opening the dev menu...", srv.openDevMenu],
    };
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (key: string) => {
      const [log, action] = shortcuts[key] ?? [];
      if (key === "\u0003" || key === "q") void stop();
      else if (key === "c") {
        console.clear();
        printIntro();
      } else if (action) {
        console.log(`  [vite-native] ${log}`);
        void action();
      }
    });
  }
  return await new Promise<never>(() => {});
}
