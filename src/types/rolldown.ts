import type { SourceMapInput } from "@jridgewell/remapping";

export type NativeModuleType = "js" | "jsx" | "ts" | "tsx";

export type RawSourceMapV3 = {
  version: 3;
  file?: string;
  sourceRoot?: string;
  sources: string[];
  sourcesContent?: (string | null)[];
  names: string[];
  mappings: string;
};

export type NativeLoadResult = {
  readonly code: string;
  readonly map: RawSourceMapV3 | null;
  readonly moduleType?: NativeModuleType;
};

export type NativeTransformResult = {
  readonly code: string;
  readonly map: RawSourceMapV3 | null;
  readonly moduleType?: NativeModuleType;
};

export function toExistingRawSourceMap(map: SourceMapInput | null | undefined): RawSourceMapV3 | null {
  if (!map) return null;
  if (typeof map === "string") {
    try {
      return JSON.parse(map) as RawSourceMapV3;
    } catch {
      return null;
    }
  }
  const rec = map as {
    sources?: (string | null)[];
    names?: string[];
    mappings?: string;
    file?: string | null;
    sourceRoot?: string;
    sourcesContent?: (string | null)[];
  };
  return {
    version: 3,
    sources: (rec.sources ?? []).map((s) => s ?? ""),
    names: rec.names ?? [],
    mappings: rec.mappings ?? "",
    ...(rec.file ? { file: rec.file } : {}),
    ...(rec.sourceRoot ? { sourceRoot: rec.sourceRoot } : {}),
    ...(rec.sourcesContent ? { sourcesContent: rec.sourcesContent } : {}),
  };
}

export function toTransformResult(
  code: string,
  map: SourceMapInput | null | undefined,
  moduleType?: NativeModuleType,
): NativeTransformResult {
  return {
    code,
    map: toExistingRawSourceMap(map),
    ...(moduleType ? { moduleType } : {}),
  };
}

export function toLoadResult(code: string, moduleType?: NativeModuleType): NativeLoadResult {
  return {
    code,
    map: null,
    ...(moduleType ? { moduleType } : {}),
  };
}

export type RolldownOutputChunk = {
  readonly type: "chunk";
  readonly code: string;
  readonly sourcemapFileName?: string | null;
  readonly modules: Readonly<Record<string, { readonly renderedLength: number }>>;
};

export type RolldownOutputAsset = {
  readonly type: "asset";
  readonly fileName: string;
  readonly source: string | Uint8Array;
};

export type RolldownOutputItem = RolldownOutputChunk | RolldownOutputAsset;

export type RolldownBundle = {
  generate(opts: {
    format: "iife" | "esm" | "cjs";
    codeSplitting?: boolean;
    sourcemap?: boolean;
    minify?: boolean;
    banner?: string;
    intro?: string;
  }): Promise<{ readonly output: readonly RolldownOutputItem[] }>;
  close(): Promise<void>;
};

export type RolldownWarning = {
  readonly code?: string;
  readonly message?: string;
};

export type RolldownInputOptions = {
  readonly input: string;
  readonly cwd: string;
  readonly platform: "neutral" | "node" | "browser";
  readonly treeshake?:
    | boolean
    | { readonly moduleSideEffects?: boolean | ((id: string, external: boolean) => boolean | undefined) };
  readonly shimMissingExports?: boolean;
  readonly checks?: { readonly bundlerTimings?: boolean };
  readonly moduleTypes?: Readonly<Record<string, string>>;
  readonly transform?: {
    readonly target?: string;
    readonly define?: Readonly<Record<string, string>>;
    readonly jsx?: {
      readonly runtime?: "automatic" | "classic";
      readonly development?: boolean;
      readonly importSource?: string;
    };
    readonly typescript?: { readonly onlyRemoveTypeImports?: boolean };
  };
  readonly resolve?: {
    readonly extensions?: readonly string[];
    readonly mainFields?: readonly string[];
    readonly aliasFields?: readonly (readonly string[])[];
    readonly conditionNames?: readonly string[];
    readonly alias?: Readonly<Record<string, string>>;
  };
  readonly plugins?: readonly unknown[];
  readonly onwarn?: (warning: RolldownWarning, defaultHandler: (warning: RolldownWarning) => void) => void;
};

export type RolldownFn = (opts: RolldownInputOptions) => Promise<RolldownBundle>;
