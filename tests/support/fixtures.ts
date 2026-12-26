import { mkdirSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer as createNetServer } from "node:net";
import { join, resolve } from "node:path";
import type { RolldownFn } from "../../src/types/rolldown.ts";

/** Metro cannot follow the links of these fixtures there, and there is no `sh` for made-up tools. */
export const onWindows = process.platform === "win32";

export const repoRoot = resolve(import.meta.dirname, "../..");

export const PNG_2X2 = Buffer.from(
  "89504e470d0a1a0a0000000d494844520000000200000002080600000072b60d240000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

export const HERMES_MAGIC = Buffer.from([0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f]);

export function symlinkWorkspacePackages(targetDir: string, packages: readonly string[]): void {
  const nm = join(targetDir, "node_modules");
  mkdirSync(nm, { recursive: true });
  for (const pkg of packages) {
    try {
      symlinkSync(resolve(repoRoot, "node_modules", pkg), join(nm, pkg));
    } catch {
      /* optional in some layouts */
    }
  }
}

export async function freePort(): Promise<number> {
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

export function loadRolldownForTest(): RolldownFn {
  const vitePkg = createRequire(import.meta.url).resolve("vite/package.json");
  const mod = createRequire(vitePkg)("rolldown") as { rolldown: RolldownFn };
  return mod.rolldown;
}
