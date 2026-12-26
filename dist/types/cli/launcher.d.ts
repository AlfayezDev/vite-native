import { type ChildProcess } from "node:child_process";
import type { NativePlatform } from "../core/adapter.js";
export declare const startsOwnServer: (args: readonly string[]) => boolean;
/** The arguments of `vite-native ios|android` to pass on to `expo run:*` or `react-native run-*`. */
export declare function launcherArgs(args: readonly string[], isExpo: boolean): string[];
/** The address that a phone in the same network reaches. Expo's CLI finds it the same way, so Docker or a VPN does not get in between. */
export declare function detectLanIp(): Promise<string | undefined>;
/** The app's own CLI, without npx: Windows cannot spawn that, and npm refuses to run in a project that asks for pnpm. */
export declare function nativeCli(root: string, isExpo: boolean): string;
/** Builds the app with Expo's CLI or React Native's, and opens it. */
export declare function runNativeLauncher(root: string, platform: NativePlatform, args: readonly string[]): Promise<ChildProcess>;
/** The link that opens an Expo app with this dev server: in its development build, or else in Expo Go. */
export declare function expoLink(root: string, host: string): string | undefined;
/** Opens the app on the first device or simulator that has it. React Native's CLI builds it too, as it does with Metro. */
export declare function openApp(root: string, platform: NativePlatform, port: number): Promise<void>;
