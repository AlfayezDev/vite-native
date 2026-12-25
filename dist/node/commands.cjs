"use strict";
var __importMetaUrl = require("node:url").pathToFileURL(__filename).href;
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/plugins/commands.ts
var commands_exports = {};
__export(commands_exports, {
  commands: () => commands
});
module.exports = __toCommonJS(commands_exports);
var load = () => import("./rn-cli.js");
var isTrue = (value) => value !== "false";
var commands = [
  {
    name: "start",
    description: "Start the dev server of vite-native",
    options: [
      { name: "--port <number>", description: "Default: 8081", parse: Number },
      { name: "--host <string>", description: "Address to listen on. Default: all of them" },
      { name: "--reset-cache", description: "Ignore what earlier runs cached" }
    ],
    func: async (argv, config, args) => (await load()).runRnCliStart(argv, config, args)
  },
  {
    name: "bundle",
    description: "Bundle the app with vite-native",
    options: [
      { name: "--platform <string>", description: "ios or android", default: "ios" },
      { name: "--dev [boolean]", description: "Default: true", parse: isTrue, default: true },
      { name: "--entry-file <path>", description: "Default: main in package.json, or index" },
      { name: "--bundle-output <string>", description: "Where to write the bundle" },
      { name: "--sourcemap-output <string>", description: "Where to write the source map" },
      { name: "--assets-dest <string>", description: "Where to write images and fonts" },
      { name: "--asset-catalog-dest <string>", description: "Where to write images for an iOS asset catalog" },
      { name: "--minify [boolean]", description: "Default: the opposite of --dev", parse: isTrue },
      { name: "--bytecode", description: "Compile to Hermes bytecode" },
      { name: "--max-workers <number>", description: "Most threads that may run Babel at once" },
      { name: "--reset-cache", description: "Ignore what earlier builds cached" }
    ],
    func: async (argv, config, args) => (await load()).runRnCliBundle(argv, config, args)
  }
];
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  commands
});
