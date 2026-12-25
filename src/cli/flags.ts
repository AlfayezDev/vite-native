export function readFlag(args: readonly string[], name: string): string | undefined {
  const at = args.findIndex((arg) => arg === name || arg.startsWith(`${name}=`));
  if (at < 0) return undefined;
  return args[at] === name ? args[at + 1] : args[at]!.slice(name.length + 1);
}

/** Takes `--dev`, `--no-dev`, `--dev false` and `--dev=false`. Gradle and Xcode pass the value as its own argument. */
export function readBoolFlag(args: readonly string[], name: string, defaultValue: boolean): boolean {
  if (args.includes(`--no-${name.slice(2)}`)) return false;
  if (!args.some((arg) => arg === name || arg.startsWith(`${name}=`))) return defaultValue;
  return readFlag(args, name) !== "false";
}
