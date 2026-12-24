import { parentPort } from "node:worker_threads";
import { runBabelTransform } from "./babel.ts";
import type { BabelRequest, BabelResponse } from "./babel-pool.ts";

const run = ({ projectRoot, code, options, env }: BabelRequest): BabelResponse => {
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) Reflect.deleteProperty(process.env, name);
    else process.env[name] = value;
  }
  try {
    const result = runBabelTransform(projectRoot, code, options);
    // The rest of Babel's result, such as its options, cannot be sent between threads.
    return { result: result && { code: result.code, map: result.map } };
  } catch (thrown) {
    const error = thrown as Error & { code?: unknown; loc?: unknown };
    return {
      error: { message: String(error?.message ?? thrown), stack: error?.stack, code: error?.code, loc: error?.loc },
    };
  }
};

parentPort?.on("message", (request: BabelRequest) => parentPort?.postMessage(run(request)));
