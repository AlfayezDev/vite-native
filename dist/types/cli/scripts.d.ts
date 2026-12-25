type Scripts = Readonly<Record<string, string>>;
/** Replaces `expo start` and `expo run:*` in the scripts of package.json. */
export declare function convertScripts(scripts: Scripts): Record<string, string>;
/** The scripts that bundle Android or iOS with Metro. */
export declare function metroScripts(scripts: Scripts): string[];
export {};
