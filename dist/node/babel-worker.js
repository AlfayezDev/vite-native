import {
  runBabelTransform
} from "./chunks/chunk-PVV2QCUA.js";

// src/core/babel-worker.ts
import { parentPort } from "node:worker_threads";
var run = ({ projectRoot, code, options, env }) => {
  for (const [name, value] of Object.entries(env)) {
    if (value === void 0) Reflect.deleteProperty(process.env, name);
    else process.env[name] = value;
  }
  try {
    const result = runBabelTransform(projectRoot, code, options);
    return { result: result && { code: result.code, map: result.map } };
  } catch (thrown) {
    const error = thrown;
    return {
      error: { message: String(error?.message ?? thrown), stack: error?.stack, code: error?.code, loc: error?.loc }
    };
  }
};
parentPort?.on("message", (request) => parentPort?.postMessage(run(request)));
