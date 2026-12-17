// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const exercise = {
  name: "3/4 Sit-Up", force: "pull", level: "beginner", mechanic: "compound", equipment: "body only",
  primaryMuscles: ["abdominals"], secondaryMuscles: [], instructions: ["Complete the movement."], category: "strength",
};
const images = [{ src: "/images/exercises/26e9975d65f43036864a.webp", width: 640, height: 427 }];

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("exercise catalog updates", () => {
  it("bypasses the old unversioned cached catalog and retains current image metadata", async () => {
    vi.stubEnv("NEXT_PUBLIC_EXERCISE_CATALOG_VERSION", "catalog-with-local-images");
    const fetchCatalog = vi.fn(async (url: string) => new Response(JSON.stringify({
      exercises: [url === "/json/exercises.json" ? exercise : { ...exercise, images }],
    })));
    vi.stubGlobal("fetch", fetchCatalog);
    const { loadExerciseLibrary, getCachedLibrary } = await import("@/lib/exercises");
    expect((await loadExerciseLibrary())[0].images).toEqual(images);
    expect(fetchCatalog).toHaveBeenCalledWith("/json/exercises.json?catalogVersion=catalog-with-local-images");
    await loadExerciseLibrary();
    expect(fetchCatalog).toHaveBeenCalledTimes(1);
    expect(getCachedLibrary()[0].images).toEqual(images);
  });

  it("retries after a temporary failed response instead of retaining an empty cache", async () => {
    const fetchCatalog = vi.fn()
      .mockResolvedValueOnce(new Response("temporarily unavailable", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ exercises: [{ ...exercise, images }] })));
    vi.stubGlobal("fetch", fetchCatalog);
    const { loadExerciseLibrary } = await import("@/lib/exercises");
    expect(await loadExerciseLibrary()).toEqual([]);
    expect((await loadExerciseLibrary())[0].images).toEqual(images);
    expect(fetchCatalog).toHaveBeenCalledTimes(2);
  });
});
