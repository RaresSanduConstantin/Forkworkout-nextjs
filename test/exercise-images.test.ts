import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

import catalog from "@/public/json/exercises.json";
import report from "@/data/exercises/image-import.json";

describe("bundled exercise demonstrations", () => {
  it("covers every exercise and retains all source frames without duplicate files", () => {
    expect(catalog.exercises).toHaveLength(873);
    expect(report.counts).toMatchObject({ exercises: 873, sourceImages: 1746, uniqueImages: 1721, duplicateImages: 25 });
    expect(new Set(report.exercises.map((exercise) => exercise.name)).size).toBe(873);
    expect(report.source.revision).toMatch(/^[a-f0-9]{40}$/);
    const sources = new Map(report.exercises.map((exercise) => [exercise.name, exercise.images]));
    const assets = new Set(report.assets.map((asset) => asset.src));
    for (const exercise of catalog.exercises) {
      expect(exercise.images.length).toBeGreaterThan(0);
      expect(new Set(exercise.images.map((image) => image.src)).size).toBe(exercise.images.length);
      const sourceImages = sources.get(exercise.name)!;
      expect(sourceImages).toHaveLength(2);
      expect(new Set(sourceImages.map((image) => image.src))).toEqual(new Set(exercise.images.map((image) => image.src)));
      for (const image of exercise.images) {
        expect(image.src).toMatch(/^\/images\/exercises\/[a-f0-9]{20}\.webp$/);
        expect(assets.has(image.src)).toBe(true);
        expect(image.width).toBeGreaterThan(0);
        expect(image.height).toBeGreaterThan(0);
      }
    }
  });

  it("ships valid, correctly sized WebPs, matching hashes, and the original license", async () => {
    const files = await readdir(resolve("public/images/exercises"));
    expect(files.sort()).toEqual(report.assets.map((asset) => asset.src.split("/").at(-1)!).sort());
    let bytes = 0;
    for (let offset = 0; offset < report.assets.length; offset += 8) {
      await Promise.all(report.assets.slice(offset, offset + 8).map(async (asset) => {
        const content = await readFile(resolve("public", asset.src.slice(1)));
        const metadata = await sharp(content).metadata();
        expect(metadata).toMatchObject({ format: "webp", width: asset.width, height: asset.height });
        expect(Math.max(metadata.width!, metadata.height!)).toBeLessThanOrEqual(report.optimization.maxDimension);
        expect(createHash("sha256").update(content).digest("hex")).toBe(asset.sha256);
        expect(content.length).toBe(asset.bytes);
        bytes += content.length;
      }));
    }
    expect(bytes).toBe(report.counts.optimizedBytes);
    expect(bytes).toBeLessThan(report.counts.sourceBytes * 0.4);
    const license = await readFile(resolve("public", report.source.licensePath.slice(1)));
    expect(createHash("sha256").update(license).digest("hex")).toBe(report.source.licenseSha256);
    expect(license.toString()).toContain("released into the public domain");
  });
});
