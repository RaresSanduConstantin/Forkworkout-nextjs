import catalog from "@/data/nutrition/suggested-recipes.json";
import { normalizeFoodSearchText } from "./foods";
import type { NutritionNutrients } from "./types";

export type RecipeDifficulty = "easy" | "medium" | "hard";
export type RecipeMeal = "breakfast" | "lunch" | "dinner" | "snacks" | "dessert";
export type RecipeSort = "match" | "difficulty" | "time";

export type PantryIngredient = {
  id: string;
  name: string;
  aliases: string[];
  staple?: boolean;
};

export type SuggestedRecipeIngredient = {
  text: string;
  group?: string;
  /** One complete option must be available; alternatives are source substitutions. */
  alternatives: string[][];
  optional?: boolean;
};

export type SuggestedRecipe = {
  id: string;
  sourceRecipeNumber: number;
  sourcePages: number[];
  sourceReferences: { sourceId: string; title: string; pages: number[] }[];
  title: string;
  description: string;
  meal: RecipeMeal;
  mealOptions: RecipeMeal[];
  activeMinutes: number;
  totalMinutes: number;
  servings: number | null;
  difficulty: RecipeDifficulty;
  image: string;
  ingredients: SuggestedRecipeIngredient[];
  instructions: string[];
  tip: string;
  variantLabel?: string;
  /** Newer books give one time without separating active work from waiting. */
  timeBasis?: "source-unspecified";
  servingLabel?: string;
  yieldLabel?: string;
  saturatedFatPerServingG?: number;
  sourceDietaryNotes?: string;
  sourceNotes?: string[];
  nutrientLabels?: Partial<Record<keyof NutritionNutrients, string>>;
  nutrientsPerServing: NutritionNutrients;
};

// Generated and checked against the supplied PDF; never merged into user storage.
export const SUGGESTED_RECIPES = catalog.recipes as SuggestedRecipe[];
export const PANTRY_INGREDIENTS: PantryIngredient[] = catalog.ingredients;
export const RECIPE_SOURCE = catalog.source;
export const RECIPE_SOURCES = catalog.sources;
export const RECIPE_DUPLICATE_COUNT = catalog.duplicateCount;

export const RECIPE_DIFFICULTIES: Record<RecipeDifficulty, string> = {
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
};
export const RECIPE_MEALS: Record<RecipeMeal, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snacks: "Snacks",
  dessert: "Dessert",
};

const ingredientById = new Map(PANTRY_INGREDIENTS.map((ingredient) => [ingredient.id, ingredient]));
export const pantryIngredientName = (id: string) => ingredientById.get(id)?.name ?? id;

export function availablePantryIngredients(ids: string[], includeBasics: boolean): Set<string> {
  return new Set([
    ...ids,
    ...(includeBasics ? PANTRY_INGREDIENTS.filter((ingredient) => ingredient.staple).map((ingredient) => ingredient.id) : []),
  ]);
}

export function isRecipeIngredientAvailable(ingredient: SuggestedRecipeIngredient, available: Set<string>): boolean {
  return ingredient.alternatives.some((option) => option.every((id) => available.has(id)));
}

export function matchRecipeIngredients(recipe: SuggestedRecipe, available: Set<string>) {
  const requiredIds = new Set<string>();
  for (const ingredient of recipe.ingredients) {
    if (ingredient.optional) continue;
    // Choose the listed substitution that needs the fewest additional foods.
    const option = [...ingredient.alternatives].sort((a, b) =>
      a.filter((id) => !available.has(id)).length - b.filter((id) => !available.has(id)).length
    )[0];
    option.forEach((id) => requiredIds.add(id));
  }
  const missingIds = [...requiredIds].filter((id) => !available.has(id));
  const matchedCount = requiredIds.size - missingIds.length;
  const sourceIncomplete = Boolean(recipe.sourceNotes?.length);
  return {
    missingIds,
    matchedCount,
    requiredCount: requiredIds.size,
    coverage: requiredIds.size ? matchedCount / requiredIds.size : 0,
    sourceIncomplete,
    canCook: requiredIds.size > 0 && missingIds.length === 0 && !sourceIncomplete,
  };
}

const searchText = new Map(SUGGESTED_RECIPES.map((recipe) => [recipe.id, normalizeFoodSearchText([
  recipe.title,
  recipe.description,
  recipe.variantLabel ?? "",
  RECIPE_MEALS[recipe.meal],
  ...recipe.ingredients.flatMap((ingredient) => [
    ingredient.text,
    ...ingredient.alternatives.flat().flatMap((id) => {
      const entry = ingredientById.get(id);
      return entry ? [entry.name, ...entry.aliases] : [];
    }),
  ]),
].join(" "))]));

const titleSearchText = new Map(SUGGESTED_RECIPES.map((recipe) => {
  const title = normalizeFoodSearchText(`${recipe.title} ${recipe.variantLabel ?? ""}`);
  const aliases = PANTRY_INGREDIENTS.filter((ingredient) => [ingredient.name, ...ingredient.aliases].some((alias) =>
    ` ${title} `.includes(` ${normalizeFoodSearchText(alias)} `)))
    .flatMap((ingredient) => [ingredient.name, ...ingredient.aliases]);
  return [recipe.id, `${title} ${normalizeFoodSearchText(aliases.join(" "))}`];
}));

export type SuggestedRecipeFilters = {
  query: string;
  difficulty: RecipeDifficulty | "all";
  meal: RecipeMeal | "all";
  pantryIds: string[];
  includeBasics: boolean;
  availability: "all" | "ready" | "almost";
  sort: RecipeSort;
};

export function findSuggestedRecipes(filters: SuggestedRecipeFilters, recipes = SUGGESTED_RECIPES) {
  const terms = normalizeFoodSearchText(filters.query).split(" ").filter(Boolean);
  const available = availablePantryIngredients(filters.pantryIds, filters.includeBasics);
  const difficultyRank = { easy: 0, medium: 1, hard: 2 };
  return recipes
    .filter((recipe) => {
      if (filters.difficulty !== "all" && recipe.difficulty !== filters.difficulty) return false;
      if (filters.meal !== "all" && !recipe.mealOptions.includes(filters.meal)) return false;
      return terms.every((term) => searchText.get(recipe.id)?.includes(term));
    })
    .map((recipe) => ({ recipe, match: matchRecipeIngredients(recipe, available) }))
    .filter(({ match }) => filters.availability === "all" ||
      (filters.availability === "ready" ? match.canCook : !match.sourceIncomplete && match.missingIds.length <= 2))
    .sort((a, b) => {
      if (filters.sort === "match" && available.size) {
        const coverage = b.match.coverage - a.match.coverage;
        if (coverage) return coverage;
        const missing = a.match.missingIds.length - b.match.missingIds.length;
        if (missing) return missing;
      }
      if (filters.sort === "match" && terms.length) {
        const titleScore = (recipe: SuggestedRecipe) => terms.filter((term) => titleSearchText.get(recipe.id)?.includes(term)).length;
        const relevance = titleScore(b.recipe) - titleScore(a.recipe);
        if (relevance) return relevance;
      }
      if (filters.sort !== "time") {
        const difficulty = difficultyRank[a.recipe.difficulty] - difficultyRank[b.recipe.difficulty];
        if (difficulty) return difficulty;
      }
      return a.recipe.activeMinutes - b.recipe.activeMinutes || a.recipe.title.localeCompare(b.recipe.title, "ro");
    });
}

export function searchPantryIngredients(query: string, selected: string[]): PantryIngredient[] {
  const terms = normalizeFoodSearchText(query).split(" ").filter(Boolean);
  const ids = new Set(selected);
  return PANTRY_INGREDIENTS.filter((ingredient) => {
    if (ids.has(ingredient.id)) return false;
    const text = normalizeFoodSearchText([ingredient.name, ...ingredient.aliases].join(" "));
    return terms.every((term) => text.includes(term));
  });
}

export function formatRecipeTime(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h${minutes % 60 ? ` ${minutes % 60}m` : ""}`;
}
