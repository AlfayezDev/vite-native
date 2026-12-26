import {
  runBundleCli,
  runDev
} from "./chunks/chunk-L2C7PMZ4.js";
import "./chunks/chunk-BR4XIDO2.js";
import "./chunks/chunk-WPE3ZR3B.js";
import "./chunks/chunk-OWQ2CPX4.js";
import {
  validatePort
} from "./chunks/chunk-S5ZX3SV4.js";
import "./chunks/chunk-E73TPFPB.js";
import "./chunks/chunk-CGFU5IVA.js";

// src/plugins/rn-cli.ts
import { resolve } from "node:path";
var projectRoot = (config) => resolve(config?.root ?? process.cwd());
async function runRnCliStart(_argv, config, { port, host, resetCache }) {
  await runDev({
    root: projectRoot(config),
    port: port === void 0 ? void 0 : validatePort(port, "--port"),
    host,
    resetCache
  });
}
async function runRnCliBundle(_argv, config, args) {
  const flags = Object.entries(args).flatMap(([name, value]) => {
    const flag = `--${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
    if (value === void 0) return [];
    return value === true ? [flag] : [`${flag}=${value}`];
  });
  await runBundleCli(projectRoot(config), flags);
}
export {
  runRnCliBundle,
  runRnCliStart
};
