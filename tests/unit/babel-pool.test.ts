import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transformWithBabel } from "../../src/core/babel-pool.ts";
import { resolveNativeOptions } from "../../src/core/options.ts";
import { onWindows, repoRoot } from "../support/fixtures.ts";

const PLUGIN = `const { threadId, isMainThread } = require("node:worker_threads");
const { env } = process; // Bun replaces \`process.env.NODE_ENV\` in the source.
module.exports = ({ types: t }, options) => ({ visitor: { Identifier(path, state) {
  const { name } = path.node;
  if (name === "THREAD") path.replaceWith(t.numericLiteral(isMainThread ? 0 : threadId));
  if (name === "BROKEN") throw path.buildCodeFrameError("no BROKEN allowed");
  if (name === "FATAL" && !isMainThread) process.exit(1);
  if (name === "NODE_ENV") path.replaceWith(t.stringLiteral(String(env.NODE_ENV)));
  if (name === "CALLED") path.replaceWith(t.stringLiteral(options.call()));
} } });`;

describe("Unit: Babel worker threads", () => {
  test.skipIf(onWindows)(
    "uses workers only for many files, and survives errors, functions and lost workers",
    async () => {
      const dir = mkdtempSync(join(tmpdir(), "vn-babel-pool-"));
      try {
        const plugin = join(dir, "plugin.cjs");
        writeFileSync(plugin, PLUGIN);
        const options = resolveNativeOptions({ root: repoRoot, platform: "ios", maxWorkers: 2 });
        const run = async (code: string, pluginOptions: object = {}) => {
          const result = await transformWithBabel(options, code, {
            filename: join(dir, "file.js"),
            babelrc: false,
            configFile: false,
            sourceMaps: true,
            plugins: [[plugin, pluginOptions]],
          });
          expect(Object.keys(result?.map ?? {})).toContain("mappings");
          return result?.code ?? "";
        };
        const many = <T>(make: (i: number) => T) => Array.from({ length: 60 }, (_, i) => make(i));
        const threadsOf = (outputs: string[]) => new Set(outputs.map((code) => /thread = (\d+)/.exec(code)?.[1]));

        // One edited file never waits for a worker to start.
        expect(threadsOf([await run("thread = THREAD;")])).toEqual(new Set(["0"]));

        const outputs = await Promise.all(many((i) => run(`file${i}; thread = THREAD;`)));
        outputs.forEach((code, i) => {
          expect(code).toContain(`file${i};`);
        });
        const threads = threadsOf(outputs);
        expect(threads.has("0")).toBe(false);
        expect(threads.size).toBe(2);

        const nodeEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = "changed";
        const seen = await Promise.all(many(() => run("NODE_ENV;")));
        process.env.NODE_ENV = nodeEnv;
        expect(new Set(seen)).toEqual(new Set(['"changed";']));

        const mixed = await Promise.allSettled(
          many((i) => {
            if (i === 20) return run("BROKEN;");
            if (i === 30) return run("called = CALLED;", { call: () => "FROM_FUNCTION" });
            return run(i % 25 === 0 ? `file${i}; FATAL;` : `file${i};`);
          }),
        );
        mixed.forEach((outcome, i) => {
          if (i === 20) {
            expect(outcome.status).toBe("rejected");
            expect(String((outcome as PromiseRejectedResult).reason)).toContain("no BROKEN allowed");
          } else {
            expect((outcome as PromiseFulfilledResult<string>).value).toContain(
              i === 30 ? "FROM_FUNCTION" : `file${i};`,
            );
          }
        });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});
