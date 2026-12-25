import { networkInterfaces } from "node:os";
import { type NativeDevServerHandle, startNativeDevServer } from "../core/dev-server.ts";
import { hasInstalledPackage } from "../core/installed.ts";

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

export function detectLanIp(): string | undefined {
  const nets = networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const addr of list ?? []) {
      if (addr.family === "IPv4" && !addr.internal) return addr.address;
    }
  }
  return undefined;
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

/** Runs the dev server until it is stopped, with its shortcuts in the terminal. */
export async function runDev(options: DevOptions): Promise<never> {
  const srv = await startServer(options);
  const lanIp = isLocalHost(options.host) ? undefined : detectLanIp();
  console.log("\n  vite-native\n");
  console.log(`  Local:   http://localhost:${srv.port}`);
  if (lanIp) {
    console.log(`  Network: http://${lanIp}:${srv.port}`);
    if (hasInstalledPackage(options.root, "expo")) console.log(`  Expo:    exp://${lanIp}:${srv.port}`);
  }
  console.log(`\n  Shortcuts: [r] reload · [d] dev menu · [c] clear · [q] quit\n`);

  const stop = async () => {
    await srv.close();
    process.exit(0);
  };
  process.once("SIGINT", () => {
    void stop();
  });
  process.once("SIGTERM", () => {
    void stop();
  });
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (key: string) => {
      if (key === "\u0003" || key === "q") void stop();
      else if (key === "r") {
        console.log("  [vite-native] reloading connected devices...");
        srv.reloadAll();
      } else if (key === "d") {
        console.log("  [vite-native] opening the dev menu...");
        srv.openDevMenu();
      } else if (key === "c") console.clear();
    });
  }
  return await new Promise<never>(() => {});
}
