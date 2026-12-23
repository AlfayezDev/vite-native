export type RnCliConfig = {
    readonly root?: string;
};
export type RnCliStartArgs = {
    readonly port?: number;
    readonly host?: string;
    readonly resetCache?: boolean;
};
export type RnCliBundleArgs = {
    readonly entryFile?: string;
    readonly platform?: string;
    readonly dev?: boolean;
    readonly minify?: boolean;
    readonly bundleOutput?: string;
    readonly sourcemapOutput?: string;
    readonly assetsDest?: string;
    readonly bytecode?: boolean;
    readonly resetCache?: boolean;
};
export declare function runRnCliStart(_argv: readonly string[], config: RnCliConfig, args: RnCliStartArgs): Promise<void>;
export declare function runRnCliBundle(_argv: readonly string[], config: RnCliConfig, args: RnCliBundleArgs): Promise<void>;
