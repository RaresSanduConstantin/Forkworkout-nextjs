"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { format } from "date-fns";
import {
  Apple,
  BookmarkPlus,
  Camera,
  ChevronRight,
  Copy,
  Cookie,
  Ellipsis,
  Flame,
  KeyRound,
  Loader2,
  Moon,
  Pencil,
  Plus,
  ScanLine,
  Settings2,
  Share2,
  Sparkles,
  Sun,
  Trash2,
  Utensils,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Card, CardContent, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NutritionDateNavigation } from "./NutritionDateNavigation";
import { NutritionLibrary, type NutritionLibraryTab } from "./NutritionLibrary";
import { Progress } from "@/components/ui/progress";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { ImportShareDialog } from "@/components/sharing/ImportShareDialog";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { QuickAddSheet } from "./QuickAddSheet";
import { FoodPickerSheet } from "./FoodPickerSheet";
import { FoodPhotoAnalysisSheet } from "./FoodPhotoAnalysisSheet";
import { MealActionsSheet } from "./MealActionsSheet";
import { MealRecommendationsSheet } from "./MealRecommendationsSheet";
import { MealShareDialog } from "./MealShareDialog";
import { NutritionTargetsDialog } from "./NutritionTargetsDialog";
import { NutritionProgressCard } from "./NutritionProgressCard";
import { dayKeyToDate, toDayKey } from "@/lib/date/day-key";
import { cn } from "@/lib/utils";
import {
  nutrientProgress,
  sumNutrients,
  workoutCaloriesForDay,
} from "@/lib/nutrition/calculations";
import { resolveNutritionTargetsForDay } from "@/lib/nutrition/target-plans";
import {
  NUTRITION_MEALS,
  type NutritionEntry,
  type NutritionFood,
  type NutritionMeal,
  type NutritionSavedMeal,
  type NutritionTargetHistoryEntry,
  type NutritionTargets,
} from "@/lib/nutrition/types";
import type { BodyMetricEntry, CompletedWorkout } from "@/lib/types";
import {
  decodeNutritionMeal,
  type DecodedNutritionMealShare,
} from "@/lib/nutrition/meal-share";
import { consumeShareHandoff } from "@/lib/sharing/handoff";
import { unlockAIPhotoScanning } from "@/lib/nutrition/ai-photo";
import { getAnonymousInstallationId } from "@/lib/storage/anonymous-installation";
import { extractSharedImport } from "@/lib/storage/share-link";
import { getCompletedWorkouts } from "@/lib/storage/history-storage";
import { getBodyMetrics } from "@/lib/storage/body-storage";
import {
  deleteNutritionEntry,
  addNutritionEntry,
  getNutritionDayAdjustments,
  getNutritionEntries,
  getNutritionTargets,
  getNutritionTargetHistory,
  setNutritionWorkoutCaloriesIncluded,
  updateNutritionEntry,
} from "@/lib/storage/nutrition-storage";
import { importNutritionSavedMeal } from "@/lib/storage/nutrition-meal-storage";

const SuggestedRecipes = dynamic(() => import("./SuggestedRecipes"), {
  loading: () => <p role="status" className="py-8 text-center text-sm text-muted-foreground">Loading suggested recipes…</p>,
});

const MEAL_META: Record<
  NutritionMeal,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    surfaceClassName: string;
    iconClassName: string;
    hoverClassName: string;
  }
> = {
  breakfast: {
    label: "Breakfast",
    icon: Sun,
    surfaceClassName: "border-amber-500/20 bg-amber-500/5",
    iconClassName: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
    hoverClassName: "hover:bg-amber-500/10 active:bg-amber-500/15",
  },
  lunch: {
    label: "Lunch",
    icon: Utensils,
    surfaceClassName: "border-emerald-500/20 bg-emerald-500/5",
    iconClassName: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    hoverClassName: "hover:bg-emerald-500/10 active:bg-emerald-500/15",
  },
  dinner: {
    label: "Dinner",
    icon: Moon,
    surfaceClassName: "border-indigo-500/20 bg-indigo-500/5",
    iconClassName: "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
    hoverClassName: "hover:bg-indigo-500/10 active:bg-indigo-500/15",
  },
  snacks: {
    label: "Snacks",
    icon: Cookie,
    surfaceClassName: "border-rose-500/20 bg-rose-500/5",
    iconClassName: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
    hoverClassName: "hover:bg-rose-500/10 active:bg-rose-500/15",
  },
};

const number = (value: number) =>
  new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(value);

const SOURCE_LABELS: Record<NutritionEntry["source"], string> = {
  quick_add: "Manual",
  builtin: "Offline catalog",
  usda: "USDA",
  custom: "Custom food",
  barcode: "Barcode",
  label_ocr: "Nutrition label",
  meal_photo: "AI meal estimate",
};

function defaultMeal(): NutritionMeal {
  const hour = new Date().getHours();
  if (hour < 11) return "breakfast";
  if (hour < 16) return "lunch";
  if (hour < 21) return "dinner";
  return "snacks";
}

function MacroCard({
  label,
  consumed,
  target,
  indicatorClassName,
}: {
  label: string;
  consumed: number;
  target?: number;
  indicatorClassName: string;
}) {
  return (
    <Card className="py-0">
      <CardContent className="p-3">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="mt-1 font-semibold tabular-nums">
          {number(consumed)}
          <span className="text-xs font-normal text-muted-foreground">
            {target ? ` / ${number(target)}g` : "g"}
          </span>
        </p>
        <Progress
          value={nutrientProgress(consumed, target)}
          className={`mt-2 h-1.5 ${indicatorClassName}`}
          aria-label={`${label}: ${number(consumed)} of ${target ? number(target) : "no target"} grams`}
        />
      </CardContent>
    </Card>
  );
}

export function NutritionDashboard() {
  const [dayKey, setDayKey] = React.useState(() => toDayKey());
  const [tab, setTab] = React.useState("daily");
  const [libraryRevision, setLibraryRevision] = React.useState(0);
  const [productEditorOpen, setProductEditorOpen] = React.useState(false);
  const [editingProduct, setEditingProduct] = React.useState<NutritionFood | null>(null);
  const [mealActionStartEditing, setMealActionStartEditing] = React.useState(false);
  const [entries, setEntries] = React.useState<NutritionEntry[]>([]);
  const [targets, setTargets] = React.useState<NutritionTargets | null>(null);
  const [targetHistory, setTargetHistory] = React.useState<NutritionTargetHistoryEntry[]>([]);
  const [bodyMetrics, setBodyMetrics] = React.useState<BodyMetricEntry[]>([]);
  const [completedWorkouts, setCompletedWorkouts] = React.useState<CompletedWorkout[]>([]);
  const [workoutAdjustmentDays, setWorkoutAdjustmentDays] = React.useState<string[]>([]);
  const [quickAddOpen, setQuickAddOpen] = React.useState(false);
  const [foodPickerOpen, setFoodPickerOpen] = React.useState(false);
  const [foodPhotoOpen, setFoodPhotoOpen] = React.useState(false);
  const [recommendationsOpen, setRecommendationsOpen] = React.useState(false);
  const [mealActionsOpen, setMealActionsOpen] = React.useState(false);
  const [mealActionStartSaving, setMealActionStartSaving] = React.useState(false);
  const [mealActionStartRecipe, setMealActionStartRecipe] = React.useState(false);
  const [mealActionInitialSavedMealId, setMealActionInitialSavedMealId] =
    React.useState<string | null>(null);
  const [targetsOpen, setTargetsOpen] = React.useState(false);
  const [importShareOpen, setImportShareOpen] = React.useState(false);
  const [workoutAdjustmentOpen, setWorkoutAdjustmentOpen] = React.useState(false);
  const [quickMeal, setQuickMeal] = React.useState<NutritionMeal>(defaultMeal);
  const [editingEntry, setEditingEntry] = React.useState<NutritionEntry | null>(null);
  const [editingFoodEntry, setEditingFoodEntry] = React.useState<NutritionEntry | null>(null);
  const [pendingDelete, setPendingDelete] = React.useState<NutritionEntry | null>(null);
  const [entryActionsId, setEntryActionsId] = React.useState<string | null>(null);
  const [mealShareTarget, setMealShareTarget] = React.useState<{
    name: string;
    entries: NutritionEntry[];
  } | null>(null);
  const [pendingMealImport, setPendingMealImport] =
    React.useState<DecodedNutritionMealShare | null>(null);
  const [ownerAccessOpen, setOwnerAccessOpen] = React.useState(false);
  const [ownerAccessKey, setOwnerAccessKey] = React.useState("");
  const [ownerAccessLoading, setOwnerAccessLoading] = React.useState(false);

  const refresh = React.useCallback(() => {
    setEntries(getNutritionEntries());
    setLibraryRevision((revision) => revision + 1);
    setTargets(getNutritionTargets());
    setTargetHistory(getNutritionTargetHistory());
    setBodyMetrics(getBodyMetrics());
    setCompletedWorkouts(getCompletedWorkouts());
    setWorkoutAdjustmentDays(
      getNutritionDayAdjustments().map((adjustment) => adjustment.dayKey)
    );
  }, []);

  React.useEffect(() => refresh(), [refresh]);

  React.useEffect(() => {
    const search = new URLSearchParams(window.location.search);
    const handoff = consumeShareHandoff(search.get("shareHandoff"));
    const reference = handoff?.reference ?? extractSharedImport(window.location.href);
    if (!reference && !search.has("shareHandoff")) return;

    const cleanUrl = new URL(window.location.href);
    cleanUrl.hash = "";
    cleanUrl.searchParams.delete("shareHandoff");
    window.history.replaceState(null, "", `${cleanUrl.pathname}${cleanUrl.search}`);

    if (!reference || reference.kind !== "nutrition-meal") {
      toast.error("That link does not contain a shared nutrition meal.");
      return;
    }
    const decoded = decodeNutritionMeal(reference.encoded);
    if (!decoded) {
      toast.error("That shared meal link looks invalid.");
      return;
    }
    setPendingMealImport(decoded);
  }, []);

  const selectedDate = dayKeyToDate(dayKey);
  const loggedDayKeys = React.useMemo(
    () => new Set(entries.map((entry) => entry.dayKey)),
    [entries]
  );
  const dayEntries = React.useMemo(
    () => entries.filter((entry) => entry.dayKey === dayKey),
    [dayKey, entries]
  );
  const totals = React.useMemo(() => sumNutrients(dayEntries), [dayEntries]);
  const selectedBaseTargets = React.useMemo(() => {
    if (targetHistory.length === 0) return targets;
    return [...targetHistory]
      .reverse()
      .find((entry) => entry.effectiveFrom <= dayKey) ?? null;
  }, [dayKey, targetHistory, targets]);
  const trainingDayKeys = React.useMemo(
    () =>
      new Set(
        completedWorkouts
          .map((workout) => {
            if (workout.dayKey) return workout.dayKey;
            const date = new Date(workout.date);
            return Number.isFinite(date.getTime()) ? toDayKey(date) : "";
          })
          .filter(Boolean)
      ),
    [completedWorkouts]
  );
  const isTrainingDay = trainingDayKeys.has(dayKey);
  const usesTrainingTarget = Boolean(isTrainingDay && selectedBaseTargets?.trainingDay);
  const selectedTargets = resolveNutritionTargetsForDay(
    selectedBaseTargets,
    isTrainingDay
  );
  const workoutCalories = React.useMemo(
    () => workoutCaloriesForDay(completedWorkouts, dayKey),
    [completedWorkouts, dayKey]
  );
  const workoutCaloriesIncluded = workoutAdjustmentDays.includes(dayKey);
  const netCalories = totals.caloriesKcal - workoutCalories;

  const openQuickAdd = (meal: NutritionMeal, entry: NutritionEntry | null = null) => {
    setQuickMeal(meal);
    setEditingEntry(entry);
    setQuickAddOpen(true);
  };

  const openFoodPicker = (meal: NutritionMeal, entry: NutritionEntry | null = null) => {
    setQuickMeal(meal);
    setEditingFoodEntry(entry);
    setFoodPickerOpen(true);
  };

  const openFoodPhoto = (meal: NutritionMeal) => {
    setQuickMeal(meal);
    setFoodPhotoOpen(true);
  };

  const openEntryEditor = (entry: NutritionEntry) => {
    if (
      entry.foodSnapshot &&
      (entry.source === "builtin" ||
        entry.source === "usda" ||
        entry.source === "custom" ||
        entry.source === "barcode")
    ) {
      openFoodPicker(entry.meal, entry);
    } else {
      openQuickAdd(entry.meal, entry);
    }
  };

  const openMealActions = (
    meal: NutritionMeal,
    startSaving = false,
    savedMeal?: NutritionSavedMeal,
    startRecipe = false,
    startEditing = false
  ) => {
    setQuickMeal(meal);
    setMealActionStartSaving(startSaving);
    setMealActionInitialSavedMealId(savedMeal?.id ?? null);
    setMealActionStartRecipe(startRecipe);
    setMealActionStartEditing(startEditing);
    setMealActionsOpen(true);
  };

  const confirmDelete = () => {
    if (!pendingDelete) return;
    if (!deleteNutritionEntry(pendingDelete.id)) {
      toast.error("Couldn't remove that entry.");
      return;
    }
    setPendingDelete(null);
    refresh();
    toast.success("Nutrition entry removed");
  };

  const duplicateEntry = (entry: NutritionEntry) => {
    const duplicated = addNutritionEntry({
      dayKey: entry.dayKey,
      meal: entry.meal,
      name: entry.name,
      source: entry.source,
      nutrients: entry.nutrients,
      quantity: entry.quantity,
      foodSnapshot: entry.foodSnapshot,
      confidence: entry.confidence,
    });
    if (!duplicated) {
      toast.error("Couldn't duplicate that food.");
      return;
    }
    setEntryActionsId(null);
    refresh();
    toast.success(`${entry.name} duplicated`);
  };

  const moveEntry = (entry: NutritionEntry, meal: NutritionMeal) => {
    if (entry.meal === meal) return;
    const moved = updateNutritionEntry(entry.id, {
      dayKey: entry.dayKey,
      meal,
      name: entry.name,
      source: entry.source,
      nutrients: entry.nutrients,
      quantity: entry.quantity,
      foodSnapshot: entry.foodSnapshot,
      confidence: entry.confidence,
    });
    if (!moved) {
      toast.error("Couldn't move that food.");
      return;
    }
    setEntryActionsId(null);
    refresh();
    toast.success(`Moved to ${MEAL_META[meal].label.toLowerCase()}`);
  };

  const confirmMealImport = () => {
    if (!pendingMealImport) return;
    const imported = importNutritionSavedMeal(pendingMealImport.meal);
    if (!imported) {
      toast.error("Couldn't save that shared meal on this device.");
      return;
    }
    setPendingMealImport(null);
    toast.success(`Saved “${imported.name}”`, {
      description: "Open Add Meal to log it on any day.",
    });
  };

  const calorieTarget = selectedTargets?.caloriesKcal;
  const effectiveCalorieTarget = calorieTarget
    ? calorieTarget + (workoutCaloriesIncluded && !usesTrainingTarget ? workoutCalories : 0)
    : undefined;
  const remaining = effectiveCalorieTarget
    ? effectiveCalorieTarget - totals.caloriesKcal
    : null;
  const calorieTargetMet = Boolean(
    effectiveCalorieTarget && totals.caloriesKcal >= effectiveCalorieTarget
  );

  const confirmWorkoutAdjustment = () => {
    if (!calorieTarget) {
      setWorkoutAdjustmentOpen(false);
      setTargetsOpen(true);
      return;
    }
    const nextIncluded = !workoutCaloriesIncluded;
    if (!setNutritionWorkoutCaloriesIncluded(dayKey, nextIncluded)) {
      toast.error("Couldn't update today's calorie allowance.");
      return;
    }
    setWorkoutAdjustmentOpen(false);
    refresh();
    toast.success(
      nextIncluded
        ? `${number(workoutCalories)} workout kcal added to today's allowance`
        : "Today's base calorie target restored"
    );
  };

  const unlockOwnerScans = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!ownerAccessKey.trim() || ownerAccessLoading) return;
    setOwnerAccessLoading(true);
    try {
      const anonymousDeviceId = await getAnonymousInstallationId();
      await unlockAIPhotoScanning(ownerAccessKey, anonymousDeviceId);
      setOwnerAccessKey("");
      setOwnerAccessOpen(false);
      toast.success("Unlimited AI features unlocked on this device");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Owner AI access could not be unlocked.");
    } finally {
      setOwnerAccessLoading(false);
    }
  };

  return (
    <PageContainer className="pb-24">
      <PageHeader
        title={
          <Popover open={ownerAccessOpen} onOpenChange={setOwnerAccessOpen}>
            <PopoverTrigger asChild>
              <button type="button" className="rounded-sm text-left" aria-label="Nutrition owner access">
                Nutrition
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              className="w-72"
              onOpenAutoFocus={(event) => event.preventDefault()}
            >
              <form className="space-y-3" onSubmit={unlockOwnerScans}>
                <div className="flex items-center gap-2 text-sm font-medium">
                  <KeyRound className="size-4" /> Owner AI access
                </div>
                <Input
                  type="password"
                  value={ownerAccessKey}
                  onChange={(event) => setOwnerAccessKey(event.target.value)}
                  placeholder="Access key"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Owner AI access key"
                />
                <Button type="submit" size="sm" className="w-full" disabled={!ownerAccessKey.trim() || ownerAccessLoading}>
                  {ownerAccessLoading ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
                  Unlock scans
                </Button>
              </form>
            </PopoverContent>
          </Popover>
        }
        description="Simple daily calories and macros, stored only on this device."
        action={
          <Button type="button" variant="outline" onClick={() => setTargetsOpen(true)}>
            <Settings2 className="size-4" />
            Targets
          </Button>
        }
      />

      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList className="grid w-full grid-cols-3 gap-1 group-data-[orientation=horizontal]/tabs:h-auto sm:flex" aria-label="Nutrition sections">
          <TabsTrigger value="daily" className="min-h-11 min-w-0 px-2 text-xs sm:text-sm">Daily log</TabsTrigger>
          <TabsTrigger value="suggested" className="col-span-2 min-h-11 min-w-0 px-2 text-xs sm:flex-none sm:px-3 sm:text-sm">Suggested Recipes</TabsTrigger>
          <TabsTrigger value="recipes" className="min-h-11 min-w-0 px-2 text-xs sm:text-sm">Recipes</TabsTrigger>
          <TabsTrigger value="products" className="min-h-11 min-w-0 px-2 text-xs sm:text-sm">Products</TabsTrigger>
          <TabsTrigger value="favourites" className="min-h-11 min-w-0 px-2 text-xs sm:text-sm">Favourites</TabsTrigger>
        </TabsList>
        <TabsContent value="daily">
          <NutritionDateNavigation
            dayKey={dayKey}
            loggedDayKeys={loggedDayKeys}
            onDayChange={setDayKey}
            progress={
              <NutritionProgressCard
                entries={entries}
                endDayKey={dayKey}
                targets={targets}
                targetHistory={targetHistory}
                bodyMetrics={bodyMetrics}
                trainingDayKeys={trainingDayKeys}
              />
            }
          />

      <Card
        className={`relative overflow-hidden transition-colors duration-500 ${
          calorieTargetMet
            ? "border-emerald-400/50 bg-gradient-to-br from-emerald-500/15 via-background to-cyan-500/15 shadow-md shadow-emerald-500/10"
            : "border-primary/20 bg-gradient-to-br from-primary/10 via-background to-orange-500/10"
        }`}
      >
        {calorieTargetMet && (
          <div
            className="pointer-events-none absolute inset-0 overflow-hidden"
            aria-hidden="true"
          >
            <span className="nutrition-goal-aurora absolute -left-16 -top-20 size-44 rounded-full bg-emerald-400/25 blur-3xl" />
            <span className="nutrition-goal-aurora nutrition-goal-aurora-delayed absolute -bottom-24 -right-12 size-48 rounded-full bg-cyan-400/25 blur-3xl" />
            <span className="nutrition-goal-sheen absolute -inset-y-12 left-0 w-20 bg-gradient-to-r from-transparent via-white/35 to-transparent blur-sm" />
          </div>
        )}
        <CardContent className="relative z-10 space-y-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-muted-foreground">Calories</p>
              <p className="mt-1 text-3xl font-bold tabular-nums">
                {number(totals.caloriesKcal)}
                {effectiveCalorieTarget ? (
                  <span className="text-base font-medium text-muted-foreground"> / {number(effectiveCalorieTarget)}</span>
                ) : null}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {remaining === null
                  ? "Set a target to track daily progress"
                  : remaining > 0
                    ? `${number(remaining)} kcal remaining`
                    : remaining === 0
                      ? "Daily calorie target reached"
                      : `Target reached · ${number(Math.abs(remaining))} kcal over`}
              </p>
              {usesTrainingTarget && (
                <p className="mt-1 text-xs font-medium text-primary">
                  Training-day target active
                </p>
              )}
            </div>
            <span
              className={`flex size-11 shrink-0 items-center justify-center rounded-full transition-all duration-500 ${
                calorieTargetMet
                  ? "nutrition-goal-icon bg-emerald-500 text-white shadow-lg shadow-emerald-500/25 ring-4 ring-emerald-500/10"
                  : "bg-primary/15 text-primary"
              }`}
            >
              <Apple className={`size-5 ${calorieTargetMet ? "fill-current" : ""}`} />
            </span>
          </div>
          <Progress
            value={nutrientProgress(totals.caloriesKcal, effectiveCalorieTarget)}
            className="h-2.5"
            aria-label={`Calories: ${number(totals.caloriesKcal)} of ${effectiveCalorieTarget ? number(effectiveCalorieTarget) : "no target"}`}
          />
          {!targets && (
            <Button type="button" size="sm" onClick={() => setTargetsOpen(true)}>
              Set daily targets
            </Button>
          )}
        </CardContent>
      </Card>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <MacroCard label="Protein" consumed={totals.proteinG} target={selectedTargets?.proteinG} indicatorClassName="[&_[data-slot=progress-indicator]]:bg-rose-500" />
        <MacroCard label="Carbs" consumed={totals.carbsG} target={selectedTargets?.carbsG} indicatorClassName="[&_[data-slot=progress-indicator]]:bg-amber-500" />
        <MacroCard label="Fat" consumed={totals.fatG} target={selectedTargets?.fatG} indicatorClassName="[&_[data-slot=progress-indicator]]:bg-sky-500" />
      </div>

      <Accordion type="single" collapsible className="mt-2 rounded-xl border bg-card px-3">
        <AccordionItem value="more-nutrients" className="border-0">
          <AccordionTrigger className="py-2.5 text-xs hover:no-underline">
            <span>
              More nutrients
              <span className="ml-2 font-normal text-muted-foreground">
                Fiber · Sugar · Sodium
              </span>
            </span>
          </AccordionTrigger>
          <AccordionContent className="pb-3">
            <div className="grid grid-cols-3 gap-2">
              {([
                ["Fiber", totals.fibreG, "g", selectedTargets?.fibreG],
                ["Sugar", totals.sugarG, "g", undefined],
                ["Sodium", totals.sodiumMg, "mg", selectedTargets?.sodiumMg],
              ] as const).map(([label, value, unit, target]) => (
                <div key={label} className="rounded-lg bg-muted/35 p-2.5">
                  <p className="text-[11px] text-muted-foreground">{label}</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums">
                    {value === undefined
                      ? "—"
                      : `${number(value)}${target ? ` / ${number(target)}` : ""} ${unit}`}
                  </p>
                  {value !== undefined && target !== undefined && (
                    <Progress
                      value={nutrientProgress(value, target)}
                      className="mt-2 h-1"
                      aria-label={`${label}: ${number(value)} of ${number(target)} ${unit}`}
                    />
                  )}
                </div>
              ))}
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
              Detailed totals include only foods whose source provides these values, so they may be incomplete.
            </p>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      <button
        type="button"
        className="mt-3 flex w-full items-center gap-3 rounded-xl border bg-muted/25 p-3 text-left transition-colors enabled:hover:bg-muted/50 enabled:active:bg-muted disabled:cursor-default"
        onClick={() => setWorkoutAdjustmentOpen(true)}
        disabled={usesTrainingTarget || (workoutCalories <= 0 && !workoutCaloriesIncluded)}
        aria-label={
          workoutCaloriesIncluded
            ? "Remove workout calories from today's allowance"
            : workoutCalories > 0
              ? "Add workout calories to today's allowance"
              : undefined
        }
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-orange-500/10 text-orange-600 dark:text-orange-400">
          <Flame className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Workout calories</p>
          <p className="text-xs text-muted-foreground">
            {usesTrainingTarget
              ? `${number(workoutCalories)} kcal recorded · already reflected by your training-day target`
              : workoutCaloriesIncluded
              ? `${number(workoutCalories)} kcal added to today's allowance · tap to undo`
              : workoutCalories > 0
                ? `${number(workoutCalories)} kcal recorded · ${number(netCalories)} kcal net · tap to adjust`
              : "No workout calories were recorded for this day."}
          </p>
        </div>
        {(workoutCalories > 0 || workoutCaloriesIncluded) && (
          <span className="flex shrink-0 items-center gap-1.5">
            <span
              className={`text-sm font-semibold tabular-nums ${
                workoutCaloriesIncluded ? "text-emerald-600 dark:text-emerald-400" : ""
              }`}
            >
              {workoutCaloriesIncluded ? "+" : "−"}{number(workoutCalories)}
            </span>
            <ChevronRight className="size-4 text-muted-foreground" />
          </span>
        )}
      </button>

      <div className="mt-5 space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            size="lg"
            className="gap-2"
            onClick={() => openFoodPicker(defaultMeal())}
          >
            <Plus className="size-5" />
            Add Food
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="gap-2"
            onClick={() => openMealActions(defaultMeal())}
          >
            <Utensils className="size-4" />
            Add Meal
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="col-span-2 gap-2"
            onClick={() => openFoodPhoto(defaultMeal())}
          >
            <Camera className="size-4" />
            Photo Scan
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="col-span-2 gap-2"
            onClick={() => setRecommendationsOpen(true)}
          >
            <Sparkles className="size-4" />
            Meal Ideas
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="col-span-2 gap-2"
            onClick={() => setImportShareOpen(true)}
          >
            <ScanLine className="size-4" />
            Import Meal
          </Button>
        </div>
      </div>

      <div className="mt-5 space-y-3">
        {NUTRITION_MEALS.map((meal) => {
          const meta = MEAL_META[meal];
          const Icon = meta.icon;
          const mealEntries = dayEntries.filter((entry) => entry.meal === meal);
          const mealTotals = sumNutrients(mealEntries);
          return (
            <Card
              key={meal}
              className={cn("gap-0 overflow-hidden py-0", meta.surfaceClassName)}
            >
              {mealEntries.length === 0 ? (
                <button
                  type="button"
                  className={cn(
                    "group flex w-full items-center gap-3 p-3.5 text-left transition-colors",
                    meta.hoverClassName
                  )}
                  onClick={() => openFoodPicker(meal)}
                  aria-label={`Add food to ${meta.label}`}
                >
                  <span
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-xl transition-transform group-active:scale-95",
                      meta.iconClassName
                    )}
                  >
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{meta.label}</span>
                    <span className="block text-xs text-muted-foreground">Nothing logged yet</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 text-sm font-medium text-primary">
                    Add
                    <span className="flex size-8 items-center justify-center rounded-full bg-primary/10">
                      <Plus className="size-4" />
                    </span>
                  </span>
                </button>
              ) : (
                <>
                  <div className="flex items-center gap-3 p-4 pb-3">
                    <span
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-lg",
                        meta.iconClassName
                      )}
                    >
                      <Icon className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <CardTitle className="text-base">{meta.label}</CardTitle>
                      <p className="text-xs text-muted-foreground">{number(mealTotals.caloriesKcal)} kcal</p>
                    </div>
                    <Button type="button" variant="outline" size="icon" className="size-10 shrink-0" onClick={() => openFoodPicker(meal)} aria-label={`Add food to ${meta.label}`}>
                      <Plus className="size-4" />
                    </Button>
                  </div>
                  <CardContent className="px-4 pb-4">
                  <ul className="divide-y">
                    {mealEntries.map((entry) => (
                      <li key={entry.id} className="flex items-center gap-2 py-3 first:pt-0 last:pb-0">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{entry.name}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            P {number(entry.nutrients.proteinG)}g · C {number(entry.nutrients.carbsG)}g · F {number(entry.nutrients.fatG)}g
                          </p>
                          {entry.quantity && (
                            <p className="mt-0.5 text-[11px] text-muted-foreground">
                              {number(entry.quantity.amount)} {entry.quantity.unit}
                            </p>
                          )}
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {SOURCE_LABELS[entry.source]}
                            {entry.confidence !== undefined
                              ? ` · ${Math.round(entry.confidence * 100)}% confidence`
                              : ""}
                          </p>
                        </div>
                        <span className="shrink-0 text-sm font-semibold tabular-nums">{number(entry.nutrients.caloriesKcal)} kcal</span>
                        <Popover
                          open={entryActionsId === entry.id}
                          onOpenChange={(nextOpen) => setEntryActionsId(nextOpen ? entry.id : null)}
                        >
                          <PopoverTrigger asChild>
                            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Actions for ${entry.name}`}>
                              <Ellipsis className="size-4" />
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent align="end" className="w-56 space-y-1 p-2">
                            <Button type="button" variant="ghost" className="w-full justify-start" onClick={() => { setEntryActionsId(null); openEntryEditor(entry); }}>
                              <Pencil className="size-4" /> Edit amount
                            </Button>
                            <Button type="button" variant="ghost" className="w-full justify-start" onClick={() => duplicateEntry(entry)}>
                              <Copy className="size-4" /> Duplicate
                            </Button>
                            <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Move to</p>
                            <div className="grid grid-cols-2 gap-1">
                              {NUTRITION_MEALS.filter((meal) => meal !== entry.meal).map((meal) => (
                                <Button key={meal} type="button" size="sm" variant="ghost" className="justify-start px-2 text-xs" onClick={() => moveEntry(entry, meal)}>
                                  {MEAL_META[meal].label}
                                </Button>
                              ))}
                            </div>
                            <Button type="button" variant="ghost" className="w-full justify-start text-destructive hover:text-destructive" onClick={() => { setEntryActionsId(null); setPendingDelete(entry); }}>
                              <Trash2 className="size-4" /> Delete
                            </Button>
                          </PopoverContent>
                        </Popover>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3 grid grid-cols-2 gap-2 border-t pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => openMealActions(meal, true)}
                    >
                      <BookmarkPlus className="size-4" />
                      Save as meal
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setMealShareTarget({
                          name: `${meta.label} · ${format(selectedDate, "MMM d")}`,
                          entries: mealEntries,
                        })
                      }
                    >
                      <Share2 className="size-4" />
                      Share
                    </Button>
                  </div>
                  </CardContent>
                </>
              )}
            </Card>
          );
        })}
      </div>

        </TabsContent>
        <TabsContent value="suggested">
          <SuggestedRecipes />
        </TabsContent>
        {(["recipes", "products", "favourites"] as NutritionLibraryTab[]).map((libraryTab) => (
          <TabsContent key={libraryTab} value={libraryTab}>
            <NutritionLibrary
              tab={libraryTab}
              entries={entries}
              revision={libraryRevision}
              onEditMeal={(meal) => openMealActions(defaultMeal(), false, meal, false, true)}
              onEditFood={(food) => { setEditingProduct(food); setProductEditorOpen(true); }}
              onCreateRecipe={() => openMealActions(defaultMeal(), false, undefined, true)}
              onCreateFood={() => { setEditingProduct(null); setProductEditorOpen(true); }}
            />
          </TabsContent>
        ))}
      </Tabs>

      <FoodPickerSheet
        open={productEditorOpen}
        onOpenChange={setProductEditorOpen}
        dayKey={dayKey}
        initialMeal={quickMeal}
        mode="manage"
        initialFood={editingProduct}
        onSaved={refresh}
        onPhotoScan={openFoodPhoto}
        onSavedMeal={(meal, destination) => openMealActions(destination, false, meal)}
      />

      <MealRecommendationsSheet
        open={recommendationsOpen}
        onOpenChange={setRecommendationsOpen}
        dayKey={dayKey}
        initialMeal={defaultMeal()}
        targets={
          selectedTargets
            ? {
                ...selectedTargets,
                caloriesKcal: effectiveCalorieTarget ?? selectedTargets.caloriesKcal,
              }
            : null
        }
        consumed={totals}
        onSaved={refresh}
      />

      <QuickAddSheet
        open={quickAddOpen}
        onOpenChange={(open) => {
          setQuickAddOpen(open);
          if (!open) setEditingEntry(null);
        }}
        dayKey={dayKey}
        initialMeal={quickMeal}
        entry={editingEntry}
        onSaved={refresh}
      />
      <FoodPickerSheet
        open={foodPickerOpen}
        onOpenChange={(open) => {
          setFoodPickerOpen(open);
          if (!open) setEditingFoodEntry(null);
        }}
        dayKey={dayKey}
        initialMeal={quickMeal}
        entry={editingFoodEntry}
        onSaved={refresh}
        onPhotoScan={(meal) => {
          setFoodPickerOpen(false);
          window.setTimeout(() => openFoodPhoto(meal), 150);
        }}
        onSavedMeal={(savedMeal, meal) => {
          setFoodPickerOpen(false);
          window.setTimeout(() => openMealActions(meal, false, savedMeal), 150);
        }}
        onCreateRecipe={(meal) => {
          setFoodPickerOpen(false);
          window.setTimeout(() => openMealActions(meal, false, undefined, true), 150);
        }}
      />
      <FoodPhotoAnalysisSheet
        open={foodPhotoOpen}
        onOpenChange={setFoodPhotoOpen}
        dayKey={dayKey}
        initialMeal={quickMeal}
        onSaved={refresh}
      />
      <MealActionsSheet
        open={mealActionsOpen}
        onOpenChange={(open) => {
          setMealActionsOpen(open);
          if (!open) refresh();
          if (!open) {
            setMealActionStartSaving(false);
            setMealActionStartRecipe(false);
            setMealActionStartEditing(false);
            setMealActionInitialSavedMealId(null);
          }
        }}
        dayKey={dayKey}
        initialMeal={quickMeal}
        initialSavedMealId={mealActionInitialSavedMealId}
        startSaving={mealActionStartSaving}
        startRecipe={mealActionStartRecipe}
        startEditing={mealActionStartEditing}
        entries={entries}
        onSaved={refresh}
      />
      <MealShareDialog
        open={mealShareTarget !== null}
        onOpenChange={(open) => !open && setMealShareTarget(null)}
        mealName={mealShareTarget?.name ?? "Shared meal"}
        entries={mealShareTarget?.entries ?? []}
      />
      <ImportShareDialog open={importShareOpen} onOpenChange={setImportShareOpen} />
      <NutritionTargetsDialog
        open={targetsOpen}
        onOpenChange={setTargetsOpen}
        targets={targets}
        onSaved={() => refresh()}
      />
      <ConfirmDialog
        open={workoutAdjustmentOpen}
        onOpenChange={setWorkoutAdjustmentOpen}
        title={
          !calorieTarget
            ? "Set a calorie target first"
            : workoutCaloriesIncluded
              ? "Use your base calorie target?"
              : "Add workout calories to your allowance?"
        }
        description={
          !calorieTarget
            ? "Set a daily calorie target before adding workout calories to your food allowance."
            : workoutCaloriesIncluded
              ? `Remove the ${number(workoutCalories)} kcal adjustment for ${format(selectedDate, "MMMM d")}. Today's allowance will return to ${number(calorieTarget)} kcal.`
              : `Increase ${format(selectedDate, "MMMM d")}'s allowance from ${number(calorieTarget)} to ${number(calorieTarget + workoutCalories)} kcal. Workout calorie estimates can be imprecise, so this applies only to this day.`
        }
        confirmLabel={
          !calorieTarget
            ? "Set targets"
            : workoutCaloriesIncluded
              ? "Use base target"
              : `Add ${number(workoutCalories)} kcal`
        }
        onConfirm={confirmWorkoutAdjustment}
      />
      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title="Delete nutrition entry?"
        description={pendingDelete ? `${pendingDelete.name} will be removed from this day.` : undefined}
        confirmLabel="Delete"
        destructive
        onConfirm={confirmDelete}
      />
      <Dialog
        open={pendingMealImport !== null}
        onOpenChange={(open) => !open && setPendingMealImport(null)}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader className="text-left">
            <DialogTitle>Import {pendingMealImport?.meal.name ?? "shared meal"}?</DialogTitle>
            <DialogDescription>
              Review the foods below. This saves a reusable meal and does not add anything to today automatically.
            </DialogDescription>
          </DialogHeader>
          {pendingMealImport?.message && (
            <blockquote className="rounded-xl border bg-muted/30 p-3 text-sm italic text-muted-foreground">
              “{pendingMealImport.message}”
            </blockquote>
          )}
          <ul className="max-h-64 divide-y overflow-y-auto rounded-xl border px-3">
            {pendingMealImport?.meal.items.map((item, index) => (
              <li key={`${item.name}-${index}`} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0 truncate">{item.name}</span>
                <span className="shrink-0 text-muted-foreground">
                  {number(item.nutrients.caloriesKcal)} kcal
                </span>
              </li>
            ))}
          </ul>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={() => setPendingMealImport(null)}>
              Cancel
            </Button>
            <Button type="button" onClick={confirmMealImport}>
              Save reusable meal
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
