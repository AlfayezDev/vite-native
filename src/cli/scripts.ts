type Scripts = Readonly<Record<string, string>>;

const RUNNER = String.raw`(?:(?:npx|bunx|yarn|bun|pnpm|pnpm exec)\s+)?`;
const VARIABLES = String.raw`(?:cross-env\s+)?(?:\w+=\S*\s+)*`;
const EXPO_COMMAND = new RegExp(`^(${VARIABLES}${RUNNER})expo\\s+(start|run:android|run:ios)(?:\\s+(.*))?$`);
const NATIVE_BY_METRO = /(?:^|[\s/])expo\s+(?:start|run:\w+|export(?::embed)?)\b/;
const WEB = /\s(?:--web|-w)\b|(?:--platform|-p)[\s=]+web\b/;
const NATIVE = /\b(?:android|ios|all)\b/;

const DROPPED = new Set(["--dev-client", "-d", "--go", "-g", "--lan"]);
const PLATFORM: Scripts = { "--android": "android", "-a": "android", "--ios": "ios", "-i": "ios" };

/** What `expo start` with these flags is in `vite-native`, or nothing if a flag has no counterpart. */
function convertStart(flags: string): string[] | undefined {
  const args = flags.split(/\s+/).filter(Boolean);
  const kept: string[] = [];
  let command = "dev";
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (DROPPED.has(arg)) continue;
    if (PLATFORM[arg] && command === "dev") command = PLATFORM[arg];
    else if (arg === "--clear" || arg === "-c") kept.push("--reset-cache");
    else if (arg === "--localhost") kept.push("--host", "localhost");
    else if ((arg === "--port" || arg === "-p") && args[i + 1]) kept.push("--port", args[++i]!);
    else return undefined;
  }
  return [command, ...kept];
}

function convert(command: string): string {
  const [, prefix = "", name, flags = ""] = EXPO_COMMAND.exec(command) ?? [];
  // Variables such as EXPO_UNSTABLE_ATLAS change what Expo's CLI does.
  if (!name || /\bEXPO_(?!PUBLIC_)/.test(prefix)) return command;
  const converted = name === "start" ? convertStart(flags) : [name.slice("run:".length), flags].filter(Boolean);
  return converted ? `${prefix}vite-native ${converted.join(" ")}` : command;
}

/** Replaces `expo start` and `expo run:*` in the scripts of package.json. */
export function convertScripts(scripts: Scripts): Record<string, string> {
  return Object.fromEntries(
    Object.entries(scripts).map(([name, script]) => [
      name,
      script
        .split(/(\s*(?:&&|\|\||;)\s*)/)
        .map(convert)
        .join(""),
    ]),
  );
}

const usesMetro = (command: string) => NATIVE_BY_METRO.test(command) && (NATIVE.test(command) || !WEB.test(command));

/** The scripts that bundle Android or iOS with Metro. */
export function metroScripts(scripts: Scripts): string[] {
  return Object.entries(scripts)
    .filter(([, script]) => script.split(/&&|\|\||;/).some(usesMetro))
    .map(([name]) => name);
}
