export type RnCliConfig = {
    readonly root?: string;
};
export type RnCliStartArgs = {
    readonly port?: number;
    readonly host?: string;
    readonly resetCache?: boolean;
};
export type RnCliBundleArgs = Readonly<Record<string, string | number | boolean | undefined>>;
export declare function runRnCliStart(_argv: readonly string[], config: RnCliConfig, { port, host, resetCache }: RnCliStartArgs): Promise<void>;
export declare function runRnCliBundle(_argv: readonly string[], config: RnCliConfig, args: RnCliBundleArgs): Promise<void>;
