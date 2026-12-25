import type { RnCliBundleArgs, RnCliConfig, RnCliStartArgs } from "./rn-cli.ts";

// React Native's CLI loads this file for every command, so the bundler waits until it is needed.
const load = () => import("./rn-cli.js");

const isTrue = (value: string) => value !== "false";

/** `start` and `bundle` of React Native's CLI, with vite-native instead of Metro. */
export const commands = [
  {
    name: "start",
    description: "Start the dev server of vite-native",
    options: [
      { name: "--port <number>", description: "Default: 8081", parse: Number },
      { name: "--host <string>", description: "Address to listen on. Default: all of them" },
      { name: "--reset-cache", description: "Ignore what earlier runs cached" },
    ],
    func: async (argv: readonly string[], config: RnCliConfig, args: RnCliStartArgs) =>
      (await load()).runRnCliStart(argv, config, args),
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
      { name: "--reset-cache", description: "Ignore what earlier builds cached" },
    ],
    func: async (argv: readonly string[], config: RnCliConfig, args: RnCliBundleArgs) =>
      (await load()).runRnCliBundle(argv, config, args),
  },
];
