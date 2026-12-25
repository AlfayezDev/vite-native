import type { RnCliBundleArgs, RnCliConfig, RnCliStartArgs } from "./rn-cli.js";
/** `start` and `bundle` of React Native's CLI, with vite-native instead of Metro. */
export declare const commands: ({
    name: string;
    description: string;
    options: ({
        name: string;
        description: string;
        parse: NumberConstructor;
    } | {
        name: string;
        description: string;
        parse?: undefined;
    })[];
    func: (argv: readonly string[], config: RnCliConfig, args: RnCliStartArgs) => Promise<void>;
} | {
    name: string;
    description: string;
    options: ({
        name: string;
        description: string;
        default: string;
        parse?: undefined;
    } | {
        name: string;
        description: string;
        parse: (value: string) => boolean;
        default: boolean;
    } | {
        name: string;
        description: string;
        default?: undefined;
        parse?: undefined;
    } | {
        name: string;
        description: string;
        parse: (value: string) => boolean;
        default?: undefined;
    })[];
    func: (argv: readonly string[], config: RnCliConfig, args: RnCliBundleArgs) => Promise<void>;
})[];
