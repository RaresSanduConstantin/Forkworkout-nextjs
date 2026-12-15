import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  availablePantryIngredients,
  findSuggestedRecipes,
  formatRecipeTime,
  matchRecipeIngredients,
  PANTRY_INGREDIENTS,
  RECIPE_SOURCE,
  RECIPE_SOURCES,
  RECIPE_DUPLICATE_COUNT,
  searchPantryIngredients,
  SUGGESTED_RECIPES,
  type SuggestedRecipeFilters,
} from "@/lib/nutrition/suggested-recipes";

const filters: SuggestedRecipeFilters = {
  query: "", difficulty: "all", meal: "all", pantryIds: [], includeBasics: false,
  availability: "all", sort: "match",
};
const recipe = (number: number) => SUGGESTED_RECIPES.find((entry) => entry.sourceRecipeNumber === number)!;
const search = (overrides: Partial<SuggestedRecipeFilters>) => findSuggestedRecipes({ ...filters, ...overrides });

describe("meal-plan recipe extraction", () => {
  it("includes all 237 unique recipes, 35 merged duplicates, valid page references, and extracted photographs", () => {
    expect(SUGGESTED_RECIPES).toHaveLength(237);
    expect(new Set(SUGGESTED_RECIPES.map((entry) => entry.id)).size).toBe(237);
    expect(SUGGESTED_RECIPES.map((entry) => entry.sourceRecipeNumber)).toEqual(Array.from({ length: 237 }, (_, index) => index + 1));
    expect(RECIPE_DUPLICATE_COUNT).toBe(35);
    expect(RECIPE_SOURCES).toHaveLength(2);
    expect(recipe(77).sourceReferences[0].pages).toEqual([203, 204]);
    expect(recipe(177).sourceReferences[0].pages).toEqual([410, 411]);
    expect(recipe(96).sourceReferences).toHaveLength(2);
    expect(RECIPE_SOURCE.sha256).toMatch(/^[a-f0-9]{64}$/);
    const ids = new Set(PANTRY_INGREDIENTS.map((ingredient) => ingredient.id));
    expect(ids.size).toBe(PANTRY_INGREDIENTS.length);
    for (const entry of SUGGESTED_RECIPES) {
      expect(entry.sourceReferences.every((source) => source.pages.length === 2 && source.pages[0] + 1 === source.pages[1])).toBe(true);
      expect(entry.title.length).toBeGreaterThan(10);
      expect(entry.description.length).toBeGreaterThan(20);
      expect(entry.instructions.length).toBeGreaterThanOrEqual(4);
      expect(entry.instructions.every((step) => step.length > 5 && !/SFATUL|VALORI PE PORȚIE/.test(step))).toBe(true);
      expect(entry.ingredients.length).toBeGreaterThanOrEqual(5);
      for (const ingredient of entry.ingredients) {
        expect(ingredient.alternatives.length).toBeGreaterThan(0);
        expect(ingredient.alternatives.every((option) => option.length > 0 && option.every((id) => ids.has(id)))).toBe(true);
      }
      expect(entry.image).toMatch(/^\/images\/recipes\/meal-plan-\d+\.webp$/);
      expect(existsSync(resolve("public", entry.image.slice(1)))).toBe(true);
      expect(entry.totalMinutes).toBeGreaterThanOrEqual(entry.activeMinutes);
      expect(entry.servings).toBeGreaterThan(0);
      expect(Object.values(entry.nutrientsPerServing).every((value) => Number.isFinite(value) && value >= 0)).toBe(true);
    }
    expect(SUGGESTED_RECIPES.filter((entry) => entry.sourceReferences.some((source) => source.sourceId === "meal-plan"))).toHaveLength(35);
  });

  it("preserves batch quantities and per-serving nutrition without treating chilling as active work", () => {
    expect(recipe(96)).toMatchObject({ servings: 4, activeMinutes: 30, totalMinutes: 65, nutrientsPerServing: { caloriesKcal: 458, proteinG: 49, fatG: 11 } });
    expect(recipe(96).ingredients[0].text).toBe("680 g piept de pui, tăiat în bucăți mari");
    expect(recipe(11)).toMatchObject({ difficulty: "easy", activeMinutes: 5, totalMinutes: 365, servings: 1 });
    expect(recipe(153)).toMatchObject({ difficulty: "hard", servings: 10, nutrientsPerServing: { caloriesKcal: 209 } });
    expect(recipe(13).instructions[0]).toContain("până își lasă sucul.");
    expect(recipe(13).instructions[3]).toBe("Presară nucile sfărâmate și scorțișoara și servește imediat.");
    expect(recipe(123).tip).toContain("Sosul se dublează ușor");
  });
});

describe("suggested recipe search and filters", () => {
  it("finds recipes using accent-insensitive Romanian and English ingredient combinations", () => {
    expect(search({ query: "pui lamaie" }).some(({ recipe }) => recipe.sourceRecipeNumber === 96)).toBe(true);
    expect(search({ query: "chicken lemon" }).map(({ recipe }) => recipe.id)).toEqual(search({ query: "pui lămâie" }).map(({ recipe }) => recipe.id));
    expect(search({ query: "somon" }).map(({ recipe }) => recipe.sourceRecipeNumber)).toContain(67);
    expect(search({ query: "not-an-ingredient-12345" })).toHaveLength(0);
    expect(search({ query: "   " })).toHaveLength(237);
    expect(searchPantryIngredients("oua", []).map((ingredient) => ingredient.id)).toContain("eggs");
    expect(searchPantryIngredients("chicken", ["chicken"]).map((ingredient) => ingredient.id)).not.toContain("chicken");
    expect(searchPantryIngredients("faina migdale", []).map((ingredient) => ingredient.id)).toEqual(["almond-flour"]);
  });

  it("combines meal and difficulty filters and sorts by actual preparation effort", () => {
    const easyBreakfast = search({ meal: "breakfast", difficulty: "easy", sort: "time" });
    expect(easyBreakfast.length).toBeGreaterThan(0);
    expect(easyBreakfast.every(({ recipe }) => recipe.meal === "breakfast" && recipe.difficulty === "easy")).toBe(true);
    expect(easyBreakfast[0].recipe.activeMinutes).toBe(5);
    expect(easyBreakfast.findIndex(({ recipe }) => recipe.sourceRecipeNumber === 11)).toBeLessThan(easyBreakfast.findIndex(({ recipe }) => recipe.sourceRecipeNumber === 1));
    const difficulties = search({ sort: "difficulty" }).map(({ recipe }) => ({ easy: 0, medium: 1, hard: 2 })[recipe.difficulty]);
    expect(difficulties).toEqual([...difficulties].sort((a, b) => a - b));
    expect(search({ difficulty: "hard", meal: "snacks" })).toHaveLength(0);
  });
});

describe("kitchen ingredient matching", () => {
  it("requires every ingredient in a seasoning group, not just one matching term", () => {
    const available = availablePantryIngredients(["greek-yogurt", "walnuts", "raspberries", "erythritol", "cinnamon"], false);
    const match = matchRecipeIngredients(recipe(136), available);
    expect(match.canCook).toBe(false);
    expect(match.missingIds).toEqual(expect.arrayContaining(["vanilla", "salt"]));
    expect(matchRecipeIngredients(recipe(136), availablePantryIngredients([...available], true)).canCook).toBe(true);
  });

  it("accepts listed substitutions without requiring both options", () => {
    const available = availablePantryIngredients(["peas", "sesame", "soy-sauce", "lemon"], true);
    expect(matchRecipeIngredients(recipe(137), available)).toMatchObject({ canCook: true, missingIds: [] });
    expect(matchRecipeIngredients(recipe(137), availablePantryIngredients(["edamame", "sesame", "soy-sauce", "lime"], true)).canCook).toBe(true);
  });

  it("excludes optional garlic and keeps whole eggs distinct from egg whites", () => {
    const available = availablePantryIngredients(["cottage-cheese", "eggs", "tomatoes", "cucumber", "bell-pepper", "spring-onion", "bread", "dill"], true);
    expect(matchRecipeIngredients(recipe(7), available).canCook).toBe(true);
    const omelette = matchRecipeIngredients(recipe(1), availablePantryIngredients(["eggs", "mushrooms", "spinach", "parmesan", "bread", "lemon"], true));
    expect(omelette.missingIds).toContain("egg-whites");
    expect(omelette.canCook).toBe(false);
    expect(recipe(48).ingredients.find((ingredient) => ingredient.text.includes("supă de legume"))?.alternatives.flat()).not.toContain("salt");
  });

  it("never silently assumes pantry basics or substitutes almonds for almond flour", () => {
    expect(availablePantryIngredients([], false).size).toBe(0);
    expect(matchRecipeIngredients(recipe(153), new Set(["almonds"])).missingIds).toContain("almond-flour");
    const basics = availablePantryIngredients([], true);
    expect(basics.has("salt")).toBe(true);
    expect(basics.has("garlic")).toBe(false);
    expect(basics.has("lemon")).toBe(false);
    expect(basics.has("dill")).toBe(false);
    expect(basics.has("garlic-powder")).toBe(true);
  });

  it("ranks kitchen matches first and filters ready or almost-ready recipes", () => {
    const pantryIds = ["greek-yogurt", "walnuts", "raspberries", "erythritol"];
    const options = { pantryIds, includeBasics: true };
    expect(search(options)[0].match.canCook).toBe(true);
    const ready = search({ ...options, availability: "ready" });
    expect(ready.length).toBeGreaterThan(0);
    expect(ready.some(({ recipe }) => recipe.sourceRecipeNumber === 136)).toBe(true);
    expect(ready.every(({ match }) => match.canCook)).toBe(true);
    expect(search({ availability: "ready" })).toHaveLength(0);
    expect(search({ ...options, availability: "almost" }).every(({ match }) => match.missingIds.length <= 2)).toBe(true);
  });

  it("formats long waits clearly", () => {
    expect(formatRecipeTime(15)).toBe("15 min");
    expect(formatRecipeTime(60)).toBe("1h");
    expect(formatRecipeTime(365)).toBe("6h 5m");
  });
});
