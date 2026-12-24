import { describe, expect, test } from "bun:test";
import { transformSync } from "esbuild";
import { hasRenamedFunction } from "../../src/core/dev-bundle.ts";

// `inspect` in an outer scope makes esbuild rename every inner one to `inspect2`.
const outer = "const inspect = 0; inspect;";
const renamed: Record<string, string> = {
  "a declaration": `${outer} function f() { function inspect() {} return inspect; } module.exports = f();`,
  "a named expression": `${outer} module.exports = (() => function inspect() {})();`,
  "a named expression assigned to a numbered variable": `${outer} let t1; t1 = function inspect() {}; module.exports = t1;`,
  "an arrow function": `${outer} { const inspect = () => {}; module.exports = inspect; }`,
  "an async arrow function": `${outer} { const inspect = async (a) => a; module.exports = inspect; }`,
  "an arrow function without parentheses": `${outer} { const inspect = a => a; module.exports = inspect; }`,
  "an anonymous function": `${outer} { let inspect; inspect = function () {}; module.exports = inspect; }`,
  "a generator": `${outer} { function* inspect() {} module.exports = inspect; }`,
  "a class": `${outer} { class inspect {} module.exports = inspect; }`,
  "an anonymous class": `${outer} { const inspect = class {}; module.exports = inspect; }`,
  "a name with a dollar sign": `const $a = 0; $a; { const $a = () => {}; module.exports = $a; }`,
  "a default export": "export default () => {};",
  "an anonymous default function": "export default function () {}",
};
const kept: Record<string, string> = {
  "a unique name": "const inspect = () => {}; module.exports = inspect;",
  "a name that ends in a digit": "function sha256() {} const t1 = () => sha256; t1; module.exports = sha256;",
};

const compile = (source: string, keepNames: boolean) =>
  transformSync(source, { format: "cjs", target: "es2022", keepNames }).code;
const nameIn = (code: string) => {
  const module = { exports: {} as { name: string; default?: { name: string } } };
  new Function("module", "exports", code)(module, module.exports);
  return (module.exports.default ?? module.exports).name;
};

describe("Unit: function names in development", () => {
  for (const [name, source] of Object.entries(renamed))
    test(`${name} needs its name kept`, () => {
      expect(nameIn(compile(source, false))).not.toBe(nameIn(compile(source, true)));
      expect(hasRenamedFunction(compile(source, false), source)).toBe(true);
    });

  for (const [name, source] of Object.entries(kept))
    test(`${name} needs nothing`, () => {
      expect(nameIn(compile(source, false))).toBe(nameIn(compile(source, true)));
      expect(hasRenamedFunction(compile(source, false), source)).toBe(false);
    });
});
