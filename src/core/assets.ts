import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import type { NativePlatform } from "./adapter.ts";

export const DEFAULT_ASSET_EXTENSIONS: ReadonlySet<string> = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".bmp",
  ".svg",
  ".avif",
  ".ico",
  ".psd",
  ".heic",
  ".heif",
  ".xml",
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
  ".aiff",
  ".caf",
  ".mp4",
  ".mov",
  ".m4v",
  ".webm",
  ".mpeg",
  ".mpg",
  ".pdf",
  ".html",
  ".yaml",
  ".yml",
  ".zip",
  ".lottie",
  ".riv",
  ".db",
  ".sqlite",
  ".wasm",
]);

const SIZED_IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".bmp",
  ".gif",
  ".webp",
  ".psd",
  ".svg",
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
  /** Ascending, and parallel to `files`; holds 1 twice when both `icon.png` and `icon@1x.png` exist (as in Metro). */
  scales: number[];
  files: string[];
  hash: string;
  /** MD5 per file. `expo-asset` finds the images of an OTA update by these. */
  fileHashes: string[];
  width?: number;
  height?: number;
};

/** Adds each extension to the defaults, or removes it when it starts with `!`. */
export function createAssetExtensionSet(extra: readonly string[] = []): ReadonlySet<string> {
  if (extra.length === 0) return DEFAULT_ASSET_EXTENSIONS;
  const set = new Set(DEFAULT_ASSET_EXTENSIONS);
  for (const entry of extra) {
    const clean = `.${entry.toLowerCase().replace(/^!?\.?/, "")}`;
    if (entry.startsWith("!")) set.delete(clean);
    else set.add(clean);
  }
  return set;
}

export function isAssetPath(filePath: string, extensions: ReadonlySet<string> = DEFAULT_ASSET_EXTENSIONS): boolean {
  // `logo.svg?react` belongs to an SVG plugin.
  if (/\.svg\?(?!url)/i.test(filePath)) return false;
  const clean = filePath.split("?")[0] ?? filePath;
  return extensions.has(extname(clean).toLowerCase());
}

/** Reads the format from the content, not the extension, so a JPEG named `.png` gets its size too (as in Metro). */
export function readImageDimensions(buffer: Buffer, ext: string): { width: number; height: number } | undefined {
  if (!SIZED_IMAGE_EXTENSIONS.has(ext.toLowerCase())) return undefined;
  if (buffer.length >= 24 && buffer.readUInt32BE(0) === 0x89504e47) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer.length >= 10 && buffer.toString("ascii", 0, 3) === "GIF") {
    return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
  }
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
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
  if (buffer.length >= 30 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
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
  if (buffer.length >= 26 && buffer.toString("ascii", 0, 2) === "BM") {
    return { width: buffer.readUInt32LE(18), height: Math.abs(buffer.readInt32LE(22)) };
  }
  if (buffer.length >= 22 && buffer.toString("ascii", 0, 4) === "8BPS") {
    return { width: buffer.readUInt32BE(18), height: buffer.readUInt32BE(14) };
  }
  return readSvgDimensions(buffer);
}

const SVG_UNIT_PX: Readonly<Record<string, number>> = {
  "": 1,
  px: 1,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  pt: 96 / 72,
  pc: 16,
  em: 16,
  ex: 8,
};

function readSvgDimensions(buffer: Buffer): { width: number; height: number } | undefined {
  const root = /<svg(?=[\s>])(?:"[^"]*"|'[^']*'|[^>"'])*>/.exec(buffer.toString("utf8", 0, 64 * 1024))?.[0];
  if (!root) return undefined;
  const attribute = (name: string) => {
    const match = new RegExp(`(?<![\\w:-])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(root);
    return (match?.[1] ?? match?.[2])?.trim();
  };
  const length = (name: string) => {
    const [, value, unit = ""] = /^\+?([\d.]+(?:e[+-]?\d+)?)([a-z]*)$/i.exec(attribute(name) ?? "") ?? [];
    const factor = SVG_UNIT_PX[unit.toLowerCase()];
    return value && factor ? Math.round(Number(value) * factor) : undefined;
  };
  const width = length("width");
  const height = length("height");
  if (width && height) return { width, height };
  const [, , boxWidth = 0, boxHeight = 0] = (attribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  if (!(boxWidth > 0 && boxHeight > 0)) return undefined;
  if (width) return { width, height: Math.floor(width / (boxWidth / boxHeight)) };
  if (height) return { width: Math.floor(height * (boxWidth / boxHeight)), height };
  return { width: boxWidth, height: boxHeight };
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

  // One platform's files make up the whole asset, as in Metro: `icon@2x.ios.png` is not mixed with `icon@3x.png`.
  const variants = new Map<string, Array<{ scale: number; file: string }>>();
  for (const entry of readdirSync(dir).sort()) {
    const match = pattern.exec(entry);
    if (!match) continue;
    const tag = match[2] ?? "";
    const variant = variants.get(tag) ?? [];
    variant.push({ scale: match[1] ? Number(match[1]) : 1, file: join(dir, entry) });
    variants.set(tag, variant);
  }
  const variant = variants.get(platform) ?? variants.get("native") ?? variants.get("");
  if (!variant) return undefined;
  variant.sort((a, b) => a.scale - b.scale);

  const scales = variant.map((v) => v.scale);
  const files = variant.map((v) => v.file);
  const contents = files.map((file) => readFileSync(file));
  const hasher = createHash("md5");
  for (const bytes of contents) hasher.update(bytes);
  const fileHashes = contents.map((bytes) => createHash("md5").update(bytes).digest("hex"));
  const dims = contents[0] && readImageDimensions(contents[0], ext);
  const width = dims && dims.width / (scales[0] ?? 1);
  const height = dims && dims.height / (scales[0] ?? 1);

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
    files,
    hash: hasher.digest("hex"),
    fileHashes,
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
    fileHashes: asset.fileHashes,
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

const IOS_CATALOG_SCALES = [1, 2, 3] as const;
const MAX_IOS_CATALOG_SCALE = 3;

export function filterPlatformAssetScales(platform: NativePlatform, scales: readonly number[]): number[] {
  if (platform !== "ios") return [...scales];
  const allowed = scales.filter((scale) => (IOS_CATALOG_SCALES as readonly number[]).includes(scale));
  if (allowed.length > 0 || scales.length === 0) return allowed;
  const larger = scales.find((scale) => scale > MAX_IOS_CATALOG_SCALE);
  if (larger !== undefined) return [larger];
  const fallback = scales[scales.length - 1];
  return fallback !== undefined ? [fallback] : [];
}

export function createAndroidKeepXml(assets: Iterable<DiscoveredAsset>): string {
  const entries: string[] = [];
  for (const asset of assets) {
    const prefix = DRAWABLE_EXTENSIONS.has(`.${asset.type}`) ? "drawable" : "raw";
    entries.push(`@${prefix}/${androidResourceIdentifier(asset)}`);
  }
  // Assets arrive in the order their importers were compiled, which changes between builds.
  entries.sort();
  return `<resources xmlns:tools="http://schemas.android.com/tools" tools:keep="${entries.join(",")}" />`;
}

function isIosCatalogAsset(asset: DiscoveredAsset): boolean {
  return asset.type === "png" || asset.type === "jpg" || asset.type === "jpeg";
}

function getIosCatalogRenditions(asset: DiscoveredAsset): Array<{ scale: number; src: string }> {
  const renditions: Array<{ scale: number; src: string }> = [];
  for (const [i, scale] of asset.scales.entries()) {
    const src = asset.files[i];
    if (src && (IOS_CATALOG_SCALES as readonly number[]).includes(scale)) {
      renditions.push({ scale, src });
    }
  }
  if (renditions.length > 0) return renditions;
  const larger = asset.scales.findIndex((s) => s > MAX_IOS_CATALOG_SCALE);
  const fallback = larger >= 0 ? larger : asset.scales.length - 1;
  const fallbackScale = asset.scales[fallback];
  const src = asset.files[fallback];
  if (fallbackScale === undefined || !src) return renditions;
  const clamped = Math.min(MAX_IOS_CATALOG_SCALE, Math.max(1, Math.ceil(fallbackScale)));
  renditions.push({ scale: clamped, src });
  return renditions;
}

export type WriteReleaseAssetsOptions = {
  /** iOS Xcode asset catalog directory (`--asset-catalog-dest`); writes `RNAssets.xcassets/*.imageset`. */
  assetCatalogDest?: string;
};

export function writeReleaseAssets(
  assets: Iterable<DiscoveredAsset>,
  destDir: string,
  platform: NativePlatform,
  options?: WriteReleaseAssetsOptions,
): string[] {
  const assetList = [...assets];
  const written: string[] = [];

  if (platform === "android") {
    if (assetList.length > 0) {
      const keepDir = join(destDir, "raw");
      mkdirSync(keepDir, { recursive: true });
      const keepPath = join(keepDir, "keep.xml");
      writeFileSync(keepPath, createAndroidKeepXml(assetList));
      written.push(keepPath);
    }
    for (const asset of assetList) {
      const isDrawable = DRAWABLE_EXTENSIONS.has(`.${asset.type}`);
      const resName = `${androidResourceIdentifier(asset)}.${asset.type}`;
      for (const [i, src] of asset.files.entries()) {
        const scale = asset.scales[i] ?? 1;
        const folder = isDrawable ? (ANDROID_SCALE_DIRS[scale] ?? "drawable-mdpi") : "raw";
        const targetDir = join(destDir, folder);
        mkdirSync(targetDir, { recursive: true });
        const target = join(targetDir, resName);
        copyFileSync(src, target);
        written.push(target);
      }
    }
    return written;
  }

  mkdirSync(destDir, { recursive: true });

  let remaining = assetList;
  const catalogRoot = options?.assetCatalogDest;
  if (catalogRoot) {
    const catalogDir = catalogRoot.endsWith(".xcassets") ? catalogRoot : join(catalogRoot, "RNAssets.xcassets");
    if (existsSync(catalogDir)) {
      for (const entry of readdirSync(catalogDir)) {
        if (entry.endsWith(".imageset")) {
          rmSync(join(catalogDir, entry), { recursive: true, force: true });
        }
      }
      remaining = [];
      for (const asset of assetList) {
        if (!isIosCatalogAsset(asset)) {
          remaining.push(asset);
          continue;
        }
        const baseId = androidResourceIdentifier(asset);
        const imageSetDir = join(catalogDir, `${baseId}.imageset`);
        mkdirSync(imageSetDir, { recursive: true });
        const renditions = getIosCatalogRenditions(asset);
        const images: Array<{ filename: string; idiom: "universal"; scale: string }> = [];
        for (const { scale, src } of renditions) {
          const suffix = scale === 1 ? "" : `@${scale}x`;
          const filename = `${baseId}${suffix}.${asset.type}`;
          const dest = join(imageSetDir, filename);
          copyFileSync(src, dest);
          written.push(dest);
          images.push({ filename, idiom: "universal", scale: `${scale}x` });
        }
        const contentsPath = join(imageSetDir, "Contents.json");
        writeFileSync(contentsPath, JSON.stringify({ images, info: { author: "expo", version: 1 } }));
        written.push(contentsPath);
      }
    }
  }

  for (const asset of remaining) {
    const validScales = new Set(filterPlatformAssetScales("ios", asset.scales));
    const subDir = asset.httpServerLocation.replace(/^\//, "").replace(/\.\.\//g, "_");
    const targetDir = join(destDir, subDir);
    mkdirSync(targetDir, { recursive: true });
    for (const [i, src] of asset.files.entries()) {
      const scale = asset.scales[i] ?? 1;
      if (!validScales.has(scale)) continue;
      const suffix = scale === 1 ? "" : `@${scale}x`;
      const target = join(targetDir, `${asset.name}${suffix}.${asset.type}`);
      copyFileSync(src, target);
      written.push(target);
    }
  }
  return written;
}

export type ExpoUpdatesEmbeddedAsset = {
  name: string;
  type: string;
  scale: number;
  packagerHash: string;
  subdirectory: string;
  scales?: number[];
  resourcesFilename?: string;
  resourcesFolder?: "drawable" | "raw";
  nsBundleDir?: string;
  nsBundleFilename?: string;
};

export type ExpoUpdatesEmbeddedManifest = {
  id: string;
  commitTime: number;
  assets: ExpoUpdatesEmbeddedAsset[];
};

/**
 * Generates an `expo-updates`-compatible embedded `app.manifest` directly from discovered assets
 * (matches `expo-updates/utils/src/createManifestForBuildAsync.ts` without booting Metro).
 */
export function createExpoUpdatesEmbeddedManifest(
  assets: Iterable<DiscoveredAsset>,
  platform: NativePlatform,
): ExpoUpdatesEmbeddedManifest {
  const manifestAssets: ExpoUpdatesEmbeddedAsset[] = [];
  for (const asset of assets) {
    const validScales = new Set(filterPlatformAssetScales(platform, asset.scales));
    for (const [i, packagerHash] of asset.fileHashes.entries()) {
      const scale = asset.scales[i] ?? 1;
      if (!validScales.has(scale)) continue;
      const base = {
        name: asset.name,
        type: asset.type,
        scale,
        packagerHash,
        subdirectory: asset.httpServerLocation,
      };
      if (platform === "ios") {
        manifestAssets.push({
          ...base,
          nsBundleDir: asset.httpServerLocation.replace(/^\//, "").replace(/\.\.\//g, "_"),
          nsBundleFilename: scale === 1 ? asset.name : `${asset.name}@${scale}x`,
        });
      } else {
        manifestAssets.push({
          ...base,
          scales: [...asset.scales],
          resourcesFilename: androidResourceIdentifier(asset),
          resourcesFolder: DRAWABLE_EXTENSIONS.has(`.${asset.type}`) ? "drawable" : "raw",
        });
      }
    }
  }
  return {
    id: randomUUID(),
    commitTime: Date.now(),
    assets: manifestAssets,
  };
}
