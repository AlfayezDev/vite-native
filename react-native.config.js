import { commands } from "./dist/node/commands.cjs";

export default {
  commands: commands.map((command) => ({ ...command, name: `vite-${command.name}` })),
};
