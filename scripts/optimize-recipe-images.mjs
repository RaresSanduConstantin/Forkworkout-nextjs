import { readdir, mkdir } from "node:fs/promises";
import { resolve, parse } from "node:path";
import sharp from "sharp";

const source = process.argv[2];
if (!source) throw new Error("Pass the temporary directory containing extracted recipe photographs.");
const destination = resolve("public/images/recipes");
await mkdir(destination, { recursive: true });
// Small batches bound memory while retaining the original photographs.
const files = (await readdir(source)).filter((file) => /^meal-plan-\d+\.jpe?g$/.test(file));
for (let offset = 0; offset < files.length; offset += 8) {
  await Promise.all(files.slice(offset, offset + 8).map((file) => sharp(resolve(source, file))
    .resize({ width: 800, withoutEnlargement: true })
    .webp({ quality: 78 })
    .toFile(resolve(destination, `${parse(file).name}.webp`))));
}
console.log(`Optimized ${files.length} extracted photographs to WebP.`);
