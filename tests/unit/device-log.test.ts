import { describe, expect, test } from "bun:test";
import { stripVTControlCharacters } from "node:util";
import { createDeviceLogger } from "../../src/core/device-log.ts";

function createCapture(timeoutMs?: number) {
  const lines: string[] = [];
  const logger = createDeviceLogger("ios", (line) => lines.push(stripVTControlCharacters(line)), timeoutMs);
  return { lines, logger };
}

describe("device logs in the terminal", () => {
  test("formats arguments and drops %c styles", () => {
    const { lines, logger } = createCapture();
    logger.log("log", ["%cevent", "color: gray", '{"type":"focus"}']);
    logger.log("warn", ["100% slow", "%s"]);
    logger.log("error", ["Oops\n"]);
    logger.log("trace", ["here"]);
    expect(lines).toEqual([
      ' LOG  [ios] event {"type":"focus"}',
      " WARN  [ios] 100% slow %s",
      " ERROR  [ios] Oops",
      " LOG  [ios] here",
    ]);
  });

  test("indents groups and hides collapsed ones", () => {
    const { lines, logger } = createCapture();
    logger.log("group", ["Cart"]);
    logger.log("log", ["one item"]);
    logger.log("groupCollapsed", ["details"]);
    logger.log("group", ["nested"]);
    logger.log("error", ["hidden"]);
    logger.log("groupEnd", []);
    logger.log("groupEnd", []);
    logger.log("log", ["still in Cart"]);
    logger.log("groupEnd", []);
    logger.log("groupEnd", []);
    logger.log("log", ["done"]);
    expect(lines).toEqual([
      " GROUP  [ios] Cart",
      " LOG    [ios] one item",
      " LOG    [ios] still in Cart",
      " LOG  [ios] done",
    ]);
  });

  test("a collapsed group left open does not silence the app", async () => {
    const { lines, logger } = createCapture(10);
    logger.log("groupCollapsed", ["never closed"]);
    logger.log("log", ["swallowed"]);
    await new Promise((resolve) => setTimeout(resolve, 40));
    logger.log("log", ["visible"]);
    expect(lines).toEqual([
      " WARN  [ios] Expected `console.groupEnd` to be called after `console.groupCollapsed`.",
      " LOG  [ios] visible",
    ]);

    logger.log("groupCollapsed", ["cut off by a reload"]);
    logger.reset();
    logger.log("log", ["after reload"]);
    expect(lines.at(-1)).toBe(" LOG  [ios] after reload");
  });
});
