export declare const startsOwnServer: (args: readonly string[]) => boolean;
/** The arguments of `vite-native ios|android` to pass on to `expo run:*` or `react-native run-*`. */
export declare function launcherArgs(args: readonly string[], isExpo: boolean): string[];
