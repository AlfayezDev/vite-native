export declare function readFlag(args: readonly string[], name: string): string | undefined;
/** Takes `--dev`, `--no-dev`, `--dev false` and `--dev=false`. Gradle and Xcode pass the value as its own argument. */
export declare function readBoolFlag(args: readonly string[], name: string, defaultValue: boolean): boolean;
