import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import type { NativePlatform } from "./adapter.ts";

export const DEFAULT_ASSET_EXTENSIONS: ReadonlySet<string> = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".bmp",
  ".ico",
  ".psd",
  ".heic",
  ".heif",
  ".ttf",
  ".otf",
  ".woff",
  ".woff2",
  ".mp3",
  ".wav",
  ".m4a",
  ".aac",
  ".ogg",
  ".flac",
  ".mp4",
  ".mov",
  ".m4v",
  ".webm",
  ".pdf",
  ".lottie",
  ".riv",
  ".db",
  ".sqlite",
  ".wasm",
]);

const DRAWABLE_EXTENSIONS: ReadonlySet<string> = new Set([
  ".gif",
  ".heic",
  ".heif",
  ".jpeg",
  ".jpg",
  ".ktx",
  ".png",
  ".webp",
  ".xml",
]);

const ANDROID_SCALE_DIRS: Readonly<Record<number, string>> = {
  0.75: "drawable-ldpi",
  1: "drawable-mdpi",
  1.5: "drawable-hdpi",
  2: "drawable-xhdpi",
  3: "drawable-xxhdpi",
  4: "drawable-xxxhdpi",
};

export type DiscoveredAsset = {
  canonicalPath: string;
  name: string;
  type: string;
  httpServerLocation: string;
  scales: number[];
  filesByScale: Map<number, string>;
  hash: string;
  width?: number;
  height?: number;
};

export function createAssetExtensionSet(extra: readonly string[] = []): ReadonlySet<string> {
  if (extra.length === 0) return DEFAULT_ASSET_EXTENSIONS;
  const set = new Set(DEFAULT_ASSET_EXTENSIONS);
  for (const ext of extra) {
    const clean = ext.startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
    set.add(clean);
  }
  return set;
}

export function isAssetPath(filePath: string, extensions: ReadonlySet<string> = DEFAULT_ASSET_EXTENSIONS): boolean {
  const clean = filePath.split("?")[0] ?? filePath;
  return extensions.has(extname(clean).toLowerCase());
}

export function readImageDimensions(buffer: Buffer, ext: string): { width: number; height: number } | undefined {
  const lower = ext.toLowerCase();
  if (lower === ".png" && buffer.length >= 24 && buffer.readUInt32BE(0) === 0x89504e47) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (lower === ".gif" && buffer.length >= 10 && buffer.toString("ascii", 0, 3) === "GIF") {
    return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
  }
  if ((lower === ".jpg" || lower === ".jpeg") && buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 8 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = buffer[offset + 1];
      if (marker === undefined || marker === 0xd9 || marker === 0xda) break;
      const length = buffer.readUInt16BE(offset + 2);
      if (length < 2) break;
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 9 <= buffer.length) {
          return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
        }
      }
      offset += 2 + length;
    }
  }
  if (
    lower === ".webp" &&
    buffer.length >= 30 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    const chunk = buffer.toString("ascii", 12, 16);
    if (chunk === "VP8 ") return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
    if (chunk === "VP8L") {
      const bits = buffer.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8X") {
      return {
        width: 1 + ((buffer[24] ?? 0) | ((buffer[25] ?? 0) << 8) | ((buffer[26] ?? 0) << 16)),
        height: 1 + ((buffer[27] ?? 0) | ((buffer[28] ?? 0) << 8) | ((buffer[29] ?? 0) << 16)),
      };
    }
  }
  return undefined;
}

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function discoverAsset(
  requestedPath: string,
  projectRoot: string,
  platform: NativePlatform,
): DiscoveredAsset | undefined {
  const abs = resolve(requestedPath.split("?")[0] ?? requestedPath);
  const dir = dirname(abs);
  if (!existsSync(dir)) return undefined;
  const ext = extname(abs);
  const rawBase = basename(abs, ext);
  const baseName = rawBase.replace(/(?:@\d+(?:\.\d+)?x)?(?:\.(?:android|ios|native))?$/, "");
  const pattern = new RegExp(
    `^${escapeRegex(baseName)}(?:@(\\d+(?:\\.\\d+)?)x)?(?:\\.(android|ios|native))?${escapeRegex(ext)}$`,
  );

  const bestByScale = new Map<number, { priority: number; file: string }>();
  for (const entry of readdirSync(dir)) {
    const match = pattern.exec(entry);
    if (!match) continue;
    const scale = match[1] ? Number(match[1]) : 1;
    const platTag = match[2];
    if (platTag && platTag !== platform && platTag !== "native") continue;
    const priority = platTag === platform ? 3 : platTag === "native" ? 2 : 1;
    const prev = bestByScale.get(scale);
    if (!prev || priority > prev.priority) bestByScale.set(scale, { priority, file: join(dir, entry) });
  }
  if (bestByScale.size === 0) return undefined;

  const scales = [...bestByScale.keys()].sort((a, b) => a - b);
  const filesByScale = new Map<number, string>();
  const hasher = createHash("md5");
  let width: number | undefined;
  let height: number | undefined;

  for (const scale of scales) {
    const file = bestByScale.get(scale)!.file;
    filesByScale.set(scale, file);
    const bytes = readFileSync(file);
    hasher.update(bytes);
    if (width === undefined) {
      const dims = readImageDimensions(bytes, ext);
      if (dims) {
        width = dims.width / scale;
        height = dims.height / scale;
      }
    }
  }

  const relDir = relative(projectRoot, dir).split(sep).join("/");
  const encodedDir =
    relDir === ""
      ? ""
      : relDir
          .split("/")
          .map((seg) => (seg === ".." ? "_" : seg))
          .join("/");
  const httpServerLocation = encodedDir ? `/assets/${encodedDir}` : "/assets";

  return {
    canonicalPath: join(dir, `${baseName}${ext}`),
    name: baseName,
    type: ext.slice(1).toLowerCase(),
    httpServerLocation,
    scales,
    filesByScale,
    hash: hasher.digest("hex"),
    width,
    height,
  };
}

export function assetModuleSource(asset: DiscoveredAsset): string {
  const descriptor: Record<string, unknown> = {
    __packager_asset: true,
    httpServerLocation: asset.httpServerLocation,
    scales: asset.scales,
    hash: asset.hash,
    name: asset.name,
    type: asset.type,
  };
  if (asset.width !== undefined) descriptor.width = asset.width;
  if (asset.height !== undefined) descriptor.height = asset.height;
  return `const AssetRegistry = require("react-native/asset-registry");\nmodule.exports = AssetRegistry.registerAsset(${JSON.stringify(descriptor)});\n`;
}

export function androidResourceIdentifier(asset: DiscoveredAsset): string {
  const basePath = asset.httpServerLocation.startsWith("/")
    ? asset.httpServerLocation.slice(1)
    : asset.httpServerLocation;
  return `${basePath}/${asset.name}`
    .toLowerCase()
    .replace(/\//g, "_")
    .replace(/([^a-z0-9_])/g, "")
    .replace(/^(?:assets|assetsunstable_path)_/, "");
}

export function writeReleaseAssets(
  assets: Iterable<DiscoveredAsset>,
  destDir: string,
  platform: NativePlatform,
): string[] {
  const written: string[] = [];
  for (const asset of assets) {
    if (platform === "android") {
      const isDrawable = DRAWABLE_EXTENSIONS.has(`.${asset.type}`);
      const resName = `${androidResourceIdentifier(asset)}.${asset.type}`;
      for (const scale of asset.scales) {
        const src = asset.filesByScale.get(scale);
        if (!src) continue;
        const folder = isDrawable ? (ANDROID_SCALE_DIRS[scale] ?? "drawable-mdpi") : "raw";
        const targetDir = join(destDir, folder);
        mkdirSync(targetDir, { recursive: true });
        const target = join(targetDir, resName);
        copyFileSync(src, target);
        written.push(target);
      }
    } else {
      const subDir = asset.httpServerLocation.replace(/^\//, "");
      const targetDir = join(destDir, subDir);
      mkdirSync(targetDir, { recursive: true });
      for (const scale of asset.scales) {
        const src = asset.filesByScale.get(scale);
        if (!src) continue;
        const suffix = scale === 1 ? "" : `@${scale}x`;
        const target = join(targetDir, `${asset.name}${suffix}.${asset.type}`);
        copyFileSync(src, target);
        written.push(target);
      }
    }
  }
  return written;
}
