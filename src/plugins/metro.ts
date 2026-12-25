type ResolveRequest = (context: { resolveRequest: ResolveRequest }, name: string, platform: string | null) => unknown;
type MetroConfig = { resolver?: { resolveRequest?: ResolveRequest | null } };

/** Stops Metro from bundling Android and iOS, for apps that only use it for web. Goes around the finished config. */
export function webOnly<Config>(config: Config): Config {
  // Metro also takes a function or a promise.
  if (typeof config === "function") return ((...args: unknown[]) => webOnly(config(...args))) as Config;
  if (config instanceof Promise) return config.then(webOnly) as Config;

  // EAS Build bundles with Metro before every build, even when Gradle and Xcode don't use the result.
  if (process.argv.includes("--eager")) return config;

  const { resolver } = config as MetroConfig;
  const next = resolver?.resolveRequest;
  const resolveRequest: ResolveRequest = (context, name, platform) => {
    if (platform === "android" || platform === "ios") throw new Error(explain(platform));
    return (next ?? context.resolveRequest)(context, name, platform);
  };
  return { ...config, resolver: { ...resolver, resolveRequest } };
}

function explain(platform: string): string {
  const fix = process.argv.includes("export:embed")
    ? "Run `npx vite-native init` and `npx expo prebuild`, so that Gradle and Xcode use it."
    : "Run `npx vite-native dev`, `android`, `ios` or `export` instead.";
  return `This app bundles ${platform} with vite-native, not with Metro. ${fix} To go back to Metro, remove \`webOnly\` from metro.config.js.`;
}
