// src/cli/flags.ts
function readFlag(args, name) {
  const at = args.findIndex((arg) => arg === name || arg.startsWith(`${name}=`));
  if (at < 0) return void 0;
  return args[at] === name ? args[at + 1] : args[at].slice(name.length + 1);
}
function readBoolFlag(args, name, defaultValue) {
  if (args.includes(`--no-${name.slice(2)}`)) return false;
  if (!args.some((arg) => arg === name || arg.startsWith(`${name}=`))) return defaultValue;
  return readFlag(args, name) !== "false";
}

export {
  readFlag,
  readBoolFlag
};
