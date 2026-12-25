import { resolve } from "node:path";
import { runBundleCli } from "../cli/bundle.ts";
import { runDev } from "../cli/dev.ts";
import { validatePort } from "../types/config.ts";

export type RnCliConfig = { readonly root?: string };

export type RnCliStartArgs = {
  readonly port?: number;
  readonly host?: string;
  readonly resetCache?: boolean;
};

export type RnCliBundleArgs = Readonly<Record<string, string | number | boolean | undefined>>;

const projectRoot = (config: RnCliConfig) => resolve(config?.root ?? process.cwd());

export async function runRnCliStart(
  _argv: readonly string[],
  config: RnCliConfig,
  { port, host, resetCache }: RnCliStartArgs,
): Promise<void> {
  await runDev({
    root: projectRoot(config),
    port: port === undefined ? undefined : validatePort(port, "--port"),
    host,
    resetCache,
  });
}

export async function runRnCliBundle(
  _argv: readonly string[],
  config: RnCliConfig,
  args: RnCliBundleArgs,
): Promise<void> {
  const flags = Object.entries(args).flatMap(([name, value]) => {
    const flag = `--${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
    if (value === undefined) return [];
    return value === true ? [flag] : [`${flag}=${value}`];
  });
  await runBundleCli(projectRoot(config), flags);
}
