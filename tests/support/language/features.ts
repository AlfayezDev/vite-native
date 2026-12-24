// Read by language-parity.test.ts, which runs it through Metro and vite-native and compares the results.
import callableDefault, * as callable from "./callable";
import late, { addedLate, addLate, hidden, inherited, own } from "./cjs-late";
import * as lateNamespace from "./cjs-late";
import data, { apple as dataApple } from "./data.json";
import * as dataNamespace from "./data.json";
import byDefault, * as exported from "./exported";
import { again } from "./exported-other";
import { apple } from "./exported-star";
import Box from "./flow-component";
import mixed, * as mixedNamespace from "./mixed";
import { order } from "./order";
import named, { Child } from "./plain";
import { type Id as InlineId } from "./types-only";
import { Id } from "./types-only";
import { unused } from "./unused";

declare const module: { hot?: unknown; exports: unknown };
declare function require(id: string): Record<string, unknown>;

export const results: Record<string, unknown> = {};
const record = (name: string, run: () => unknown): void => {
  try {
    results[name] = run();
  } catch (error) {
    results[name] = `throws ${(error as Error).name}`;
  }
};

record("ES modules are strict", () => {
  const frozen = Object.freeze({ a: 1 }) as { a: number };
  const self = (function (this: unknown) {
    return this === undefined;
  })();
  const write = () => {
    frozen.a = 2;
  };
  try {
    write();
    return [self, named(), "ignored"];
  } catch {
    return [self, named(), "throws"];
  }
});
for (const file of ["imported", "required"])
  record(`Platform is replaced when ${file}`, () => {
    const { values, ran } = file === "imported" ? require("./platform") : require("./platform-required");
    return { ...(values as object), ran };
  });
const loose = require("./loose");
record("other files are not", () => ({ ...loose, strict: 0, module: 0 }));
record("unless they ask for it", () => ({ ...(loose.strict as () => object)() }));
record("JSX in a file without imports", () => {
  const { element, functionSelf } = require("./jsx") as {
    element: { type: string; props: object };
    functionSelf: boolean;
  };
  return [element.type, element.props, functionSelf];
});

record("module.exports in an ES module", () => {
  const required = require("./mixed");
  return [mixed, mixedNamespace, required, required === (mixed as unknown), Object.keys(required)];
});

record("export a from", () => ({ ...require("./exported-from") }));
for (const [name, value] of Object.entries(require("./expo-only").values as object)) record(name, () => value);

record("fields without a value", () => {
  const child = new Child("kept");
  return [Object.entries(child), [...child], child.hasSecret(), "missing" in child, "shared" in Child];
});
class Parent {
  id: string;
  info?: string;
  log: string[] = [];
  constructor(id: string) {
    this.id = id;
  }
  set size(value: number) {
    this.log.push(`size ${value}`);
  }
}
class Redeclared extends Parent {
  id: string;
  static shared: string;
}
class Overriding extends Parent {
  // @ts-expect-error: a field over an accessor
  size = 5;
}
record("redeclared fields", () => [Object.entries(new Redeclared("kept")), "shared" in Redeclared]);
record("a field over a parent's setter", () => Object.entries(new Overriding("a")));
class Parameters {
  seen = (this as unknown as { id?: number }).id;
  constructor(
    public id: number,
    private readonly size = 2,
    plain = 3,
  ) {
    this.seen ??= plain;
  }
}
class ChildParameters extends Parameters {
  extra = "x";
  constructor(protected own: number) {
    const id = own * 2;
    super(id);
    this.own += 1;
  }
}
record("parameter properties", () => [Object.entries(new Parameters(1)), Object.entries(new ChildParameters(4))]);

enum Level {
  Low,
  High = 5,
  Name = "name",
}
namespace Tools {
  export const answer = 42;
}
record("enums and namespaces", () => [Level, Level[5], Tools]);
record("imports used only as types", () => [1 as Id, 2 as InlineId, order]);
record("a function as a module", () => [typeof callableDefault, callable.extra, Object.keys(callable).sort()]);
record("`module` in an ES module", () => [typeof module, Boolean(module.hot), typeof module.exports]);
const value = (item: unknown) => (typeof item === "function" && !/^class/.test(String(item)) ? item() : typeof item);
record("the exports of a module", () => {
  const required = require("./exported");
  return [
    Object.keys(exported),
    Object.keys(required),
    [exported === required, required === require("./exported"), required.nested === require("./exported-star")],
    [String(exported), String(required), Object.getPrototypeOf(required) === Object.prototype, required.__esModule],
  ];
});
record("imports from CommonJS", () => {
  addLate("addedLate");
  return [own, late === require("./cjs-late"), late.own, Object.keys(require("./cjs-late"))];
});
record("imports of what a CommonJS module inherits, hides or gets later", () => [inherited(), hidden, addedLate]);
record("the namespace of CommonJS", () => [Object.keys(lateNamespace), typeof lateNamespace]);
record("imports from JSON", () => {
  const required = require("./data.json");
  return [data, dataApple, Object.keys(dataNamespace).sort(), required === data, required.__esModule];
});
record("component syntax", () => [typeof Box, typeof Box === "function" && Box({ ref() {}, id: "id", other: "other" })]);
record("exports that change", () => {
  const before = exported.changing;
  exported.change();
  return [before, exported.changing, require("./exported").changing];
});
record("adding to the exports", () => {
  require("./exported").added = "added";
  return [require("./exported").added, (exported as Record<string, unknown>).added];
});
for (const name of ["replaced", "constant", "changing", "renamed", "listed", "other", "again", "apple", "zebra", "default"])
  record(`replacing the export ${name}`, () => {
    let error = "none";
    try {
      require("./exported")[name] = () => "replaced";
    } catch (caught) {
      error = (caught as Error).name;
    }
    const seen = [exported as Record<string, unknown>, require("./exported")].map((from) => value(from[name]));
    return [error, seen, again(), apple(), byDefault()];
  });
record("own calls to a replaced export", () => exported.callsReplaced());
record("replacing a function of another module", () => {
  const other = require("./exported-other");
  const original = other.again as () => string;
  other.again = () => `replaced ${original()}`;
  return [again(), exported.again(), value(require("./exported").again), value(other.again)];
});
record("closures in loops", () => {
  const read: (() => number)[] = [];
  for (let i = 0; i < 3; i++) read.push(() => i);
  for (const i of [7, 8]) read.push(() => i);
  return read.map((fn) => fn());
});

export const done = (async () => {
  const log: string[] = [];
  const step = async (name: string) => {
    log.push(`${name}1`);
    await null;
    log.push(`${name}2`);
  };
  await Promise.all([step("a"), step("b"), Promise.resolve().then(() => log.push("then"))]);
  results["order of async steps"] = log;
  const withRest = async (a: number, b = 2, ...{ length, 0: first }: number[]) => [a, b, length, first];
  results["async functions with a rest pattern"] = [await withRest(1, undefined, 3, 4), withRest.length];
  async function* values() {
    yield 1;
    await null;
    yield 2;
  }
  const read: number[] = [];
  for await (const value of values()) read.push(value);
  results["async generators"] = read;
  const lazy = (await import("./callable")) as Record<string, unknown>;
  results["import() of a function"] = [typeof lazy.default, Object.keys(lazy).sort()];
  results["import() in other files"] = Object.keys(await (loose.module as () => Promise<object>)()).sort();
})();
