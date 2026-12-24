import { format, styleText } from "node:util";
import type { LogLevel } from "../types/protocol.ts";
import type { NativePlatform } from "./adapter.ts";

const COLLAPSED_TIMEOUT_MS = 3000;

const TAGS: Partial<Record<LogLevel, { readonly text: string; readonly color: "red" | "yellow" | "white" }>> = {
  error: { text: "ERROR", color: "red" },
  warn: { text: "WARN", color: "yellow" },
  info: { text: "INFO", color: "white" },
  debug: { text: "DEBUG", color: "white" },
  group: { text: "GROUP", color: "white" },
};

/** Prints device logs the way Metro does: `%c` styles are dropped, groups indent, collapsed groups stay hidden. */
export function createDeviceLogger(
  platform: NativePlatform,
  print: (line: string) => void = console.log,
  collapsedTimeoutMs = COLLAPSED_TIMEOUT_MS,
): { log(level: LogLevel, data: readonly string[]): void; reset(): void } {
  const groups: LogLevel[] = [];
  let guard: NodeJS.Timeout | undefined;

  const write = (level: LogLevel, text: string): void => {
    const tag = TAGS[level] ?? { text: "LOG", color: "white" };
    const label = styleText(["inverse", tag.color, "bold"], ` ${tag.text} `);
    print(`${label} ${"  ".repeat(groups.length)}[${platform}] ${text}`);
  };
  const reset = (): void => {
    clearTimeout(guard);
    groups.length = 0;
  };

  return {
    reset,
    log(level, data) {
      if (level === "groupEnd") {
        groups.pop();
        if (groups.length === 0) clearTimeout(guard);
        return;
      }
      if (level === "groupCollapsed") {
        groups.push(level);
        clearTimeout(guard);
        // Without this, an app that never calls `console.groupEnd` would silence every later log.
        guard = setTimeout(() => {
          if (!groups.includes("groupCollapsed")) return;
          reset();
          write("warn", "Expected `console.groupEnd` to be called after `console.groupCollapsed`.");
        }, collapsedTimeoutMs);
        guard.unref();
        return;
      }
      if (!groups.includes("groupCollapsed")) write(level, format(...data).trimEnd());
      if (level === "group") groups.push(level);
    },
  };
}
