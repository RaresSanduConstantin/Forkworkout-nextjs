import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, readdir, writeFile, rename } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = process.argv[2];
if (!source || process.argv.length > 3) {
  throw new Error("Usage: npm run exercises:images -- /path/to/wrkout/exercises.json");
}
const checkout = resolve(source);
const revision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: checkout, encoding: "utf8" }).trim();
const tracked = execFileSync("git", ["ls-tree", "-r", "-z", "HEAD", "--", "exercises", "LICENSE.md"], {
  cwd: checkout, encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
});
const blobs = new Map(tracked.split("\0").filter(Boolean).map((entry) => {
  const [metadata, path] = entry.split("\t");
  const [mode, type, hash] = metadata.split(" ");
  if (mode !== "100644" || type !== "blob") throw new Error(`Unsupported source file: ${path}`);
  return [path, hash];
}));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const sourcePath = (path) => relative(checkout, path).split(sep).join("/");

async function readSource(path) {
  const bytes = await readFile(path);
  const name = sourcePath(path);
  const hash = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
  if (blobs.get(name) !== hash) throw new Error(`Source differs from commit ${revision}: ${name}`);
  return bytes;
}

async function writeIfChanged(path, bytes) {
  const output = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  const existing = await readFile(path).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (existing?.equals(output)) return;
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  await writeFile(temporary, output);
  await rename(temporary, path);
}

const catalogPath = join(root, "public/json/exercises.json");
const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
const records = new Map();
const directories = await readdir(join(checkout, "exercises"), { withFileTypes: true });
for (const directory of directories.sort((a, b) => a.name.localeCompare(b.name, "en"))) {
  if (!directory.isDirectory()) continue;
  const path = join(checkout, "exercises", directory.name);
  const exercise = JSON.parse(await readSource(join(path, "exercise.json")));
  const key = exercise.name.toLowerCase();
  if (records.has(key)) throw new Error(`Ambiguous source exercise: ${exercise.name}`);
  const filenames = (await readdir(join(path, "images"))).filter((name) => /^\d+\.jpg$/.test(name))
    .sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
  records.set(key, { name: exercise.name, path, filenames });
}
for (const exercise of catalog.exercises) {
  const record = records.get(exercise.name.toLowerCase());
  if (!record?.filenames.length) throw new Error(`No source images for ${exercise.name}`);
}

const settings = { format: "webp", maxDimension: 640, quality: 76 };
const assets = new Map();
const filenameHashes = new Map();
function optimizedAsset(bytes, sourceHash) {
  if (!assets.has(sourceHash)) {
    assets.set(sourceHash, (async () => {
      const { data, info } = await sharp(bytes).rotate()
        .resize({ width: settings.maxDimension, height: settings.maxDimension, fit: "inside", withoutEnlargement: true })
        .webp({ quality: settings.quality }).toBuffer({ resolveWithObject: true });
      const filename = `${sourceHash.slice(0, 20)}.webp`;
      const previous = filenameHashes.get(filename);
      if (previous && previous !== sourceHash) throw new Error(`Asset filename collision: ${filename}`);
      filenameHashes.set(filename, sourceHash);
      await writeIfChanged(join(root, "public/images/exercises", filename), data);
      return { src: `/images/exercises/${filename}`, width: info.width, height: info.height,
        sourceSha256: sourceHash, sourceBytes: bytes.length, bytes: data.length, sha256: sha256(data) };
    })());
  }
  return assets.get(sourceHash);
}

const provenance = [];
let sourceBytes = 0;
let sourceImageCount = 0;
// Small batches bound CPU and memory. Identical originals share one local file.
for (let offset = 0; offset < catalog.exercises.length; offset += 8) {
  const batch = await Promise.all(catalog.exercises.slice(offset, offset + 8).map(async (exercise) => {
    const record = records.get(exercise.name.toLowerCase());
    const images = await Promise.all(record.filenames.map(async (filename) => {
      const path = join(record.path, "images", filename);
      const bytes = await readSource(path);
      const sourceHash = sha256(bytes);
      const asset = await optimizedAsset(bytes, sourceHash);
      sourceBytes += bytes.length;
      sourceImageCount += 1;
      return { sourcePath: sourcePath(path), sourceSha256: sourceHash, src: asset.src,
        width: asset.width, height: asset.height };
    }));
    exercise.images = [...new Map(images.map(({ src, width, height }) => [src, { src, width, height }])).values()];
    return { name: exercise.name, images };
  }));
  provenance.push(...batch);
}

const licensePath = "/licenses/wrkout-exercises.txt";
const license = await readSource(join(checkout, "LICENSE.md"));
await writeIfChanged(join(root, "public", licensePath), license);
const imageAssets = (await Promise.all(assets.values())).sort((a, b) => a.src.localeCompare(b.src, "en"));
const report = {
  version: 1,
  source: { repository: "https://github.com/wrkout/exercises.json", revision,
    license: "The Unlicense", licensePath, licenseSha256: sha256(license) },
  optimization: { ...settings, sharpVersion: sharp.versions.sharp, webpVersion: sharp.versions.webp },
  counts: { exercises: catalog.exercises.length, sourceImages: sourceImageCount, uniqueImages: imageAssets.length,
    duplicateImages: sourceImageCount - imageAssets.length, sourceBytes,
    optimizedBytes: imageAssets.reduce((sum, asset) => sum + asset.bytes, 0) },
  exercises: provenance,
  assets: imageAssets,
};
// Publish catalog references only after every image and license has been checked.
await writeIfChanged(catalogPath, JSON.stringify(catalog, null, 2) + "\n");
await writeIfChanged(join(root, "data/exercises/image-import.json"), JSON.stringify(report, null, 2) + "\n");
console.log(`Imported ${sourceImageCount} source images for ${catalog.exercises.length} exercises into ${imageAssets.length} unique WebP files.`);
console.log(`Images: ${(sourceBytes / 1024 ** 2).toFixed(1)} MiB → ${(report.counts.optimizedBytes / 1024 ** 2).toFixed(1)} MiB. Source commit: ${revision}.`);
