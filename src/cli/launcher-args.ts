const OWN_FLAGS_WITH_VALUE = ["--host", "--entry-file"];

export const startsOwnServer = (args: readonly string[]): boolean =>
  !args.includes("--no-bundler") && !args.includes("--no-packager");

/** The arguments of `vite-native ios|android` to pass on to `expo run:*` or `react-native run-*`. */
export function launcherArgs(args: readonly string[], isExpo: boolean): string[] {
  // Both reject flags they don't know.
  const passed = args.filter(
    (arg, i) =>
      arg !== "--reset-cache" &&
      !OWN_FLAGS_WITH_VALUE.some((flag) => arg === flag || args[i - 1] === flag || arg.startsWith(`${flag}=`)),
  );
  if (!startsOwnServer(args)) return passed;
  if (!isExpo) return [...passed, "--no-packager"];
  // Expo rejects `--port` with `--no-bundler`. With `--port` alone, it reuses the server this project already runs there.
  const hasPort = passed.some((arg) => arg === "-p" || arg === "--port" || arg.startsWith("--port="));
  return hasPort ? passed : [...passed, "--no-bundler"];
}
