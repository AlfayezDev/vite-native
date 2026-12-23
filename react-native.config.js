import { runRnCliBundle, runRnCliStart } from "./dist/node/rn-cli.js";

export default {
  commands: [
    {
      name: "vite-start",
      description: "Start the Vite 8 native dev server (replaces Metro)",
      options: [
        { name: "--port <number>", description: "Server port", parse: Number },
        { name: "--host <string>", description: "Host to bind" },
        { name: "--reset-cache", description: "Disable persistent transform caches" },
      ],
      func: runRnCliStart,
    },
    {
      name: "vite-bundle",
      description: "Build a React Native JS or Hermes bytecode bundle with Vite 8 / Rolldown",
      options: [
        { name: "--entry-file <path>", description: "Path to the root JS/TS entry file" },
        { name: "--platform <string>", description: "Target platform (ios or android)", default: "ios" },
        { name: "--dev [boolean]", description: "Development mode", parse: (v) => v !== "false", default: true },
        { name: "--minify [boolean]", description: "Minify JS output", parse: (v) => v !== "false" },
        { name: "--bundle-output <string>", description: "File name where to store the resulting bundle" },
        { name: "--sourcemap-output <string>", description: "File name where to store the source map" },
        { name: "--assets-dest <string>", description: "Directory name where to store assets" },
        { name: "--asset-catalog-dest <string>", description: "Directory for iOS asset catalog" },
        { name: "--bytecode", description: "Compile output directly to Hermes .hbc bytecode" },
        { name: "--reset-cache", description: "Reset transform caches" },
      ],
      func: runRnCliBundle,
    },
  ],
};
