"use client";

import * as React from "react";
import Image from "next/image";
import { BookOpen, Check, ChefHat, Clock3, CookingPot, Plus, Search, ShoppingBasket, SlidersHorizontal, X } from "lucide-react";

import { EmptyState } from "@/components/shared/EmptyState";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  availablePantryIngredients,
  findSuggestedRecipes,
  formatRecipeTime,
  isRecipeIngredientAvailable,
  matchRecipeIngredients,
  PANTRY_INGREDIENTS,
  pantryIngredientName,
  RECIPE_DIFFICULTIES,
  RECIPE_MEALS,
  searchPantryIngredients,
  SUGGESTED_RECIPES,
  type RecipeDifficulty,
  type RecipeMeal,
  type RecipeSort,
  type SuggestedRecipe,
} from "@/lib/nutrition/suggested-recipes";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 12;
const difficultyClass = {
  easy: "border-emerald-500/25 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  medium: "border-amber-500/25 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  hard: "border-rose-500/25 bg-rose-500/10 text-rose-800 dark:text-rose-300",
};

export default function SuggestedRecipes() {
  const [query, setQuery] = React.useState("");
  const [difficulty, setDifficulty] = React.useState<RecipeDifficulty | "all">("all");
  const [meal, setMeal] = React.useState<RecipeMeal | "all">("all");
  const [sort, setSort] = React.useState<RecipeSort>("match");
  const [pantryIds, setPantryIds] = React.useState<string[]>([]);
  const [pantryQuery, setPantryQuery] = React.useState("");
  const [includeBasics, setIncludeBasics] = React.useState(false);
  const [availability, setAvailability] = React.useState<"all" | "ready" | "almost">("all");
  const [limit, setLimit] = React.useState(PAGE_SIZE);
  const [selectedRecipe, setSelectedRecipe] = React.useState<SuggestedRecipe | null>(null);
  const recipeButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const pantrySearchRef = React.useRef<HTMLInputElement>(null);
  const searchDoneRef = React.useRef<HTMLButtonElement>(null);

  const available = React.useMemo(() => availablePantryIngredients(pantryIds, includeBasics), [pantryIds, includeBasics]);
  const hasPantry = available.size > 0;
  const results = React.useMemo(() => findSuggestedRecipes({ query, difficulty, meal, sort, pantryIds, includeBasics, availability }),
    [query, difficulty, meal, sort, pantryIds, includeBasics, availability]);
  const pantryOptions = React.useMemo(() => searchPantryIngredients(pantryQuery, pantryIds).slice(0, pantryQuery.trim() ? 16 : 8), [pantryQuery, pantryIds]);
  const selectedMatch = selectedRecipe ? matchRecipeIngredients(selectedRecipe, available) : null;

  React.useEffect(() => { setLimit(PAGE_SIZE); }, [query, difficulty, meal, sort, pantryIds, includeBasics, availability]);

  const removeIngredient = (id: string) => {
    const next = pantryIds.filter((key) => key !== id);
    setPantryIds(next);
    if (!next.length && !includeBasics) setAvailability("all");
  };
  const resetFilters = () => {
    setQuery("");
    setDifficulty("all");
    setMeal("all");
    setSort("match");
    setAvailability("all");
  };

  return (
    <section className="space-y-5" aria-label="Suggested recipes">
      <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
        <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
          <ChefHat className="size-5" aria-hidden="true" />
          <h2 className="font-display text-xl font-semibold">A little inspiration for your plate</h2>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          {SUGGESTED_RECIPES.length} recipes from the Romanian recipe books and meal plan.
          Find your next meal, or start with what you have.
        </p>
        <p className="mt-2 text-xs text-muted-foreground">Original recipes in Romanian · Search ingredients in English or Romanian · Available offline</p>
      </div>

      <form className="flex gap-2" role="search" onSubmit={(event) => { event.preventDefault(); searchDoneRef.current?.focus(); }}>
        <div className="relative min-w-0 flex-1">
          <Label htmlFor="suggested-recipe-search" className="sr-only">Search recipes or ingredients</Label>
          <Search className="pointer-events-none absolute top-3.5 left-3 size-4 text-muted-foreground" aria-hidden="true" />
          <Input id="suggested-recipe-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)}
            placeholder="Search recipes or ingredients…" className="h-11 pl-9" enterKeyHint="done" />
        </div>
        <Button ref={searchDoneRef} type="submit" variant="outline" className="h-11">Done</Button>
      </form>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="suggested-recipe-difficulty">Difficulty</Label>
          <Select value={difficulty} onValueChange={(value) => setDifficulty(value as RecipeDifficulty | "all")}>
            <SelectTrigger id="suggested-recipe-difficulty" className="min-h-11 w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All levels</SelectItem>
              {Object.entries(RECIPE_DIFFICULTIES).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="suggested-recipe-meal">Meal</Label>
          <Select value={meal} onValueChange={(value) => setMeal(value as RecipeMeal | "all")}>
            <SelectTrigger id="suggested-recipe-meal" className="min-h-11 w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any meal</SelectItem>
              {Object.entries(RECIPE_MEALS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      <Card className="gap-0 py-0">
        <CardContent className="p-0">
          <Accordion type="single" collapsible>
            <AccordionItem value="kitchen" className="border-0">
              <AccordionTrigger className="min-h-14 items-center px-4 py-4 text-left hover:no-underline">
                <span className="flex flex-wrap items-center gap-2">
                  <ShoppingBasket className="size-5 text-muted-foreground" aria-hidden="true" />
                  <span className="font-semibold">What’s in your kitchen?</span>
                  {hasPantry && <Badge variant="secondary">{pantryIds.length ? `${pantryIds.length} selected` : "Basics included"}</Badge>}
                </span>
              </AccordionTrigger>
              <AccordionContent className="space-y-3 px-4 pb-4">
                <div className="flex items-center gap-2">
                  <p className="text-xs text-muted-foreground">Select ingredients to see your best matches and what’s missing.</p>
                  {hasPantry && <Button type="button" variant="ghost" className="ml-auto h-11 shrink-0 px-2 text-xs" onClick={() => {
                    setPantryIds([]); setIncludeBasics(false); setAvailability("all"); setPantryQuery("");
                  }}>Clear kitchen</Button>}
                </div>
                <Label htmlFor="suggested-pantry-search" className="sr-only">Find an ingredient you have</Label>
                <Input ref={pantrySearchRef} id="suggested-pantry-search" type="search" value={pantryQuery} onChange={(event) => setPantryQuery(event.target.value)}
                  className="h-11" placeholder="Try chicken, ouă, spinach…" enterKeyHint="done" onKeyDown={(event) => {
                    if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
                  }} />
                {pantryIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5" aria-label="Ingredients you have">
                    {pantryIds.map((id) => <Button key={id} type="button" size="sm" variant="secondary" className="min-h-11 max-w-full rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 text-xs"
                      aria-label={`Remove ${pantryIngredientName(id)} from kitchen`} onClick={() => removeIngredient(id)}>
                      <Check className="size-3.5 shrink-0" aria-hidden="true" /><span lang="ro" className="truncate">{pantryIngredientName(id)}</span><X className="size-3.5 shrink-0" aria-hidden="true" />
                    </Button>)}
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5" aria-label="Available ingredient choices">
                  {pantryOptions.map((ingredient) => <Button key={ingredient.id} type="button" variant="outline" size="sm" className="min-h-11 rounded-full px-3 text-xs"
                    aria-label={`I have ${ingredient.name}`} onClick={() => {
                      setPantryIds((current) => current.includes(ingredient.id) ? current : [...current, ingredient.id]);
                      setPantryQuery("");
                      pantrySearchRef.current?.focus();
                    }}>
                    <Plus className="size-3.5" aria-hidden="true" /><span lang="ro">{ingredient.name}</span>
                  </Button>)}
                </div>
                {pantryQuery.trim() && !pantryOptions.length && <p className="text-xs text-muted-foreground" role="status">No more ingredients match. Try an English or Romanian ingredient name.</p>}
                <div className="flex flex-wrap items-center gap-1 border-t pt-2">
                  <Button type="button" variant={includeBasics ? "secondary" : "outline"} size="sm" className="min-h-11 text-xs" aria-pressed={includeBasics}
                    onClick={() => { setIncludeBasics(!includeBasics); if (includeBasics && !pantryIds.length) setAvailability("all"); }}>
                    {includeBasics && <Check className="size-3.5" aria-hidden="true" />} I have pantry basics
                  </Button>
                  <Popover>
                    <PopoverTrigger asChild><Button type="button" variant="ghost" size="sm" className="min-h-11 text-xs">Which basics?</Button></PopoverTrigger>
                    <PopoverContent className="max-h-64 overflow-y-auto text-xs" align="start">
                      <p className="mb-2 font-semibold">Only included when you select pantry basics</p>
                      <p lang="ro">{PANTRY_INGREDIENTS.filter((ingredient) => ingredient.staple).map((ingredient) => ingredient.name).join(", ")}.</p>
                    </PopoverContent>
                  </Popover>
                </div>
                {hasPantry && <div className="flex flex-wrap gap-2" role="group" aria-label="Recipe ingredient availability">
                  {([ ["all", "Best matches"], ["ready", "I can make it"], ["almost", "Missing up to 2"] ] as const).map(([value, label]) =>
                    <Button key={value} type="button" size="sm" variant={availability === value ? "default" : "outline"} className="min-h-11 text-xs" aria-pressed={availability === value}
                      onClick={() => setAvailability(value)}>{label}</Button>)}
                </div>}
                {hasPantry && <p className="text-xs text-muted-foreground">Matches check ingredient types, not quantities. Check the full recipe before cooking.</p>}
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" aria-live="polite" className="text-sm font-medium">{results.length} {results.length === 1 ? "recipe" : "recipes"}</p>
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="size-4 text-muted-foreground" aria-hidden="true" />
          <Label htmlFor="suggested-recipe-sort" className="sr-only">Sort recipes</Label>
          <Select value={sort} onValueChange={(value) => setSort(value as RecipeSort)}>
            <SelectTrigger id="suggested-recipe-sort" className="min-h-11 w-40"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="match">Best match</SelectItem>
              <SelectItem value="difficulty">Easy to hard</SelectItem>
              <SelectItem value="time">Quickest recipes</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Difficulty is estimated from the recipe time and techniques. Separate waiting times are shown when provided by the book.</p>

      {results.length === 0 ? <EmptyState icon={<CookingPot className="size-9" />} title="Let’s find another recipe"
        description={availability === "ready" ? "No recipes use only these ingredients yet. Try best matches to see what’s missing, or add more ingredients." : "Try fewer filters, a different ingredient, or another recipe name."}
        action={<Button type="button" variant="outline" className="min-h-11" onClick={resetFilters}>Reset recipe filters</Button>} /> : (
        <div className="grid gap-4 sm:grid-cols-2" aria-label="Recipe results">
          {results.slice(0, limit).map(({ recipe, match }) => (
            <Card key={recipe.id} className="gap-0 overflow-hidden py-0">
              <Image unoptimized src={recipe.image} alt={recipe.title} lang="ro" width={1000} height={424} className="aspect-[1000/424] w-full object-cover" sizes="(min-width: 640px) 264px, calc(100vw - 32px)" />
              <CardContent className="flex flex-1 flex-col gap-3 p-4">
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant="outline" className={difficultyClass[recipe.difficulty]}>{RECIPE_DIFFICULTIES[recipe.difficulty]}</Badge>
                  <Badge variant="secondary">{RECIPE_MEALS[recipe.meal]}</Badge>
                  {recipe.variantLabel && <Badge variant="outline" lang="ro">{recipe.variantLabel}</Badge>}
                </div>
                <h3 className="font-display leading-snug font-semibold" lang="ro">{recipe.title}</h3>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1"><Clock3 className="size-3.5" aria-hidden="true" />{formatRecipeTime(recipe.activeMinutes)}{recipe.timeBasis ? " recipe time" : " prep"}</span>
                  {recipe.totalMinutes > recipe.activeMinutes && <span>{formatRecipeTime(recipe.totalMinutes)} total</span>}
                </p>
                <p className="text-xs"><span className="font-semibold">{recipe.nutrientLabels?.caloriesKcal ?? `${recipe.nutrientsPerServing.caloriesKcal} kcal`}</span><span className="text-muted-foreground"> · {recipe.nutrientLabels?.proteinG ?? `${recipe.nutrientsPerServing.proteinG}g`} protein / serving</span></p>
                {hasPantry && <div className={cn("rounded-lg bg-muted p-2.5 text-xs", match.canCook && "bg-emerald-500/10")}>
                  <p className="font-medium">{match.sourceIncomplete ? "Check the source notes before cooking" : match.canCook ? "✓ You have all the ingredients" : `${match.matchedCount} of ${match.requiredCount} ingredients available`}</p>
                  {match.missingIds.length > 0 && <p className="mt-1 text-muted-foreground">Missing: <span lang="ro">{match.missingIds.slice(0, 3).map(pantryIngredientName).join(", ")}</span>{match.missingIds.length > 3 && ` +${match.missingIds.length - 3} more`}</p>}
                </div>}
                <Button type="button" variant="outline" className="mt-auto min-h-11 w-full" aria-label={`View recipe ${recipe.title}`} onClick={(event) => {
                  recipeButtonRef.current = event.currentTarget; setSelectedRecipe(recipe);
                }}><BookOpen className="size-4" aria-hidden="true" />View recipe</Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {results.length > limit && <Button type="button" variant="outline" className="min-h-11 w-full" onClick={() => setLimit((current) => current + PAGE_SIZE)}>Show more recipes ({results.length - limit} remaining)</Button>}

      <Dialog open={selectedRecipe !== null} onOpenChange={(open) => { if (!open) setSelectedRecipe(null); }}>
        <DialogContent className="max-h-[90dvh] gap-0 overflow-y-auto p-0 sm:max-w-2xl motion-reduce:animate-none [&>button]:flex [&>button]:size-11 [&>button]:items-center [&>button]:justify-center"
          onCloseAutoFocus={(event) => { event.preventDefault(); recipeButtonRef.current?.focus(); }}>
          {selectedRecipe && <>
            <DialogHeader className="p-5 pr-16 text-left">
              <DialogTitle className="font-display text-xl leading-snug" lang="ro">{selectedRecipe.title}</DialogTitle>
              <DialogDescription lang="ro">{selectedRecipe.description}</DialogDescription>
            </DialogHeader>
            <Image unoptimized src={selectedRecipe.image} alt={selectedRecipe.title} lang="ro" width={1000} height={424} className="w-full" sizes="(min-width: 640px) 672px, calc(100vw - 32px)" />
            <div className="space-y-6 p-5">
              <div className="flex flex-wrap gap-2">
                <Badge variant="outline" className={difficultyClass[selectedRecipe.difficulty]}>{RECIPE_DIFFICULTIES[selectedRecipe.difficulty]} · estimated</Badge>
                <Badge variant="secondary">{RECIPE_MEALS[selectedRecipe.meal]}</Badge>
                {selectedRecipe.variantLabel && <Badge variant="outline" lang="ro">{selectedRecipe.variantLabel}</Badge>}
                <Badge variant="outline">Makes {selectedRecipe.yieldLabel ? <span lang="ro">{selectedRecipe.yieldLabel}</span> : `${selectedRecipe.servings} ${selectedRecipe.servings === 1 ? "serving" : "servings"}`}</Badge>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-muted-foreground">{selectedRecipe.timeBasis ? "Recipe time" : "Preparation"}</dt><dd className="font-medium">{formatRecipeTime(selectedRecipe.activeMinutes)}</dd></div>
                {!selectedRecipe.timeBasis && <div><dt className="text-muted-foreground">Total, including waiting</dt><dd className="font-medium">{formatRecipeTime(selectedRecipe.totalMinutes)}</dd></div>}
              </dl>
              {selectedRecipe.timeBasis && <p className="text-xs text-muted-foreground">The book gives one recipe time. Check the steps for additional resting, chilling, or marinating.</p>}
              {selectedRecipe.sourceNotes && <aside className="rounded-xl border p-3 text-sm">
                <h3 className="mb-1 font-semibold">Source notes</h3>
                {selectedRecipe.sourceNotes.map((note) => <p key={note} lang="ro" className="leading-relaxed">{note}</p>)}
              </aside>}
              <div className="rounded-xl bg-muted p-3">
                <h3 className="mb-2 text-xs font-medium text-muted-foreground">Nutrition per serving{selectedRecipe.servingLabel && <> · <span lang="ro">{selectedRecipe.servingLabel}</span></>}</h3>
                <dl className="grid grid-cols-3 gap-3 text-sm sm:grid-cols-5">
                  {([["Calories", selectedRecipe.nutrientLabels?.caloriesKcal ?? `${selectedRecipe.nutrientsPerServing.caloriesKcal} kcal`], ["Protein", selectedRecipe.nutrientLabels?.proteinG ?? `${selectedRecipe.nutrientsPerServing.proteinG}g`],
                    ["Carbs", selectedRecipe.nutrientLabels?.carbsG ?? `${selectedRecipe.nutrientsPerServing.carbsG}g`], ["Fat", selectedRecipe.nutrientLabels?.fatG ?? `${selectedRecipe.nutrientsPerServing.fatG}g`], ["Fibre", selectedRecipe.nutrientLabels?.fibreG ?? (selectedRecipe.nutrientsPerServing.fibreG === undefined ? "Not provided" : `${selectedRecipe.nutrientsPerServing.fibreG}g`)]]).map(([label, value]) =>
                    <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>)}
                </dl>
              </div>
              {hasPantry && selectedMatch && <div className="rounded-lg border p-3 text-sm" role="status">
                <p className="font-medium">{selectedMatch.sourceIncomplete ? "Check the source notes before cooking" : selectedMatch.canCook ? "You have all the required ingredients" : `${selectedMatch.missingIds.length} ingredients missing`}</p>
                {selectedMatch.missingIds.length > 0 && <p className="mt-1 text-muted-foreground" lang="ro">{selectedMatch.missingIds.map(pantryIngredientName).join(", ")}</p>}
                <p className="mt-1 text-xs text-muted-foreground">Check amounts below for the full batch{selectedRecipe.yieldLabel ? <>: <span lang="ro">{selectedRecipe.yieldLabel}</span></> : ` of ${selectedRecipe.servings} ${selectedRecipe.servings === 1 ? "serving" : "servings"}`}.</p>
              </div>}
              <section aria-label="Recipe ingredients">
                <h3 className="mb-3 font-semibold">Ingredients <span className="text-sm font-normal text-muted-foreground">· full recipe</span></h3>
                <ul className="divide-y">
                  {selectedRecipe.ingredients.map((ingredient, index) => {
                    const have = isRecipeIngredientAvailable(ingredient, available);
                    return <li key={index} className="flex items-start gap-2 py-2.5 text-sm">
                      {hasPantry ? <span className={cn("mt-0.5 shrink-0", have ? "text-emerald-700 dark:text-emerald-300" : "text-muted-foreground")}>
                        {have ? <Check className="size-4" aria-hidden="true" /> : <ShoppingBasket className="size-4" aria-hidden="true" />}
                        <span className="sr-only">{have ? "Available: " : ingredient.optional ? "Optional: " : "Missing: "}</span>
                      </span> : <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground" />}
                      <span lang="ro">{ingredient.group && <span className="mb-1 block text-xs text-muted-foreground">{ingredient.group}</span>}{ingredient.text}</span>{ingredient.optional && <Badge variant="outline" className="shrink-0 text-[10px]">Optional</Badge>}
                    </li>;
                  })}
                </ul>
              </section>
              <section aria-label="Recipe preparation steps">
                <h3 className="mb-3 font-semibold">Step by step</h3>
                <ol className="space-y-4">
                  {selectedRecipe.instructions.map((step, index) => <li key={index} className="flex items-start gap-3 text-sm leading-relaxed">
                    <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold">{index + 1}</span>
                    <span lang="ro">{step}</span>
                  </li>)}
                </ol>
              </section>
              {selectedRecipe.tip && <aside className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 text-sm">
                <h3 className="mb-1 font-semibold">Author’s tip</h3><p lang="ro" className="leading-relaxed">{selectedRecipe.tip}</p>
              </aside>}
              {selectedRecipe.sourceDietaryNotes && <section aria-label="Notes from the book" className="text-sm">
                <h3 className="mb-2 font-semibold">Allergen and substitution notes from the book</h3>
                <p lang="ro" className="leading-relaxed text-muted-foreground">{selectedRecipe.sourceDietaryNotes}</p>
              </section>}
              <DialogClose asChild><Button type="button" variant="outline" className="min-h-11 w-full">Back to recipes</Button></DialogClose>
            </div>
          </>}
        </DialogContent>
      </Dialog>
    </section>
  );
}
