"use client";

import * as React from "react";
import { format } from "date-fns";
import {
  ImagePlus,
  ImageUp,
  Loader2,
  RotateCcw,
  ScanText,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { dayKeyToDate } from "@/lib/date/day-key";
import { nutrientsForQuantity, sumNutrients } from "@/lib/nutrition/calculations";
import {
  AIPhotoAnalysisError,
  AI_PHOTO_DETAILS_MAX_LENGTH,
  analyzeFoodPhoto,
  fetchAIPhotoUsage,
  prepareAIPhoto,
  type AIPhotoAnalysis,
  type AIPhotoMode,
  type AIPhotoUsage,
} from "@/lib/nutrition/ai-photo";
import type {
  NutritionMeal,
  NutritionNutrients,
  NutritionSavedMealItem,
} from "@/lib/nutrition/types";
import { getAnonymousInstallationId } from "@/lib/storage/anonymous-installation";
import { addNutritionEntries } from "@/lib/storage/nutrition-storage";
import { FoodCameraPanel } from "./FoodCameraPanel";

const MEAL_LABELS: Record<NutritionMeal, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snacks: "Snacks",
};

type DraftFood = {
  name: string;
  weight: string;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
  fibre: string;
  sugar: string;
  sodium: string;
  confidence: number;
  basisNutrients: NutritionNutrients;
};

function inputNumber(value: number): string {
  return String(Math.round(value * 10) / 10);
}

function optionalInputNumber(value: number | undefined): string {
  return value === undefined ? "" : inputNumber(value);
}

function analysisDraft(analysis: AIPhotoAnalysis): DraftFood[] {
  return analysis.foods.map((food) => {
    const basisNutrients = nutrientsForQuantity(
      food.nutrients,
      100,
      food.estimatedWeightGrams
    );
    return {
      name: food.name,
      weight: inputNumber(food.estimatedWeightGrams),
      calories: inputNumber(food.nutrients.caloriesKcal),
      protein: inputNumber(food.nutrients.proteinG),
      carbs: inputNumber(food.nutrients.carbsG),
      fat: inputNumber(food.nutrients.fatG),
      fibre: optionalInputNumber(food.nutrients.fibreG),
      sugar: optionalInputNumber(food.nutrients.sugarG),
      sodium: optionalInputNumber(food.nutrients.sodiumMg),
      confidence: food.confidence,
      basisNutrients,
    };
  });
}

function parseDraftFoods(drafts: DraftFood[]) {
  const optional = (value: string) =>
    value.trim() ? Number.parseFloat(value) : undefined;
  const parsed = drafts.map((draft) => ({
    name: draft.name.trim(),
    weight: Number.parseFloat(draft.weight),
    nutrients: {
      caloriesKcal: Number.parseFloat(draft.calories),
      proteinG: Number.parseFloat(draft.protein),
      carbsG: Number.parseFloat(draft.carbs),
      fatG: Number.parseFloat(draft.fat),
      fibreG: optional(draft.fibre),
      sugarG: optional(draft.sugar),
      sodiumMg: optional(draft.sodium),
    } satisfies NutritionNutrients,
  }));
  if (parsed.some((food) => !food.name)) return null;
  if (parsed.some((food) => !Number.isFinite(food.weight) || food.weight <= 0)) return null;
  if (
    parsed.some((food) =>
      Object.values(food.nutrients).some(
        (value) => value !== undefined && (!Number.isFinite(value) || value < 0)
      )
    )
  ) {
    return null;
  }
  return parsed;
}

function errorMessage(error: unknown): string {
  if (error instanceof AIPhotoAnalysisError) return error.message;
  if (error instanceof DOMException && error.name === "AbortError") {
    return "The analysis took too long. Check your connection and try again.";
  }
  return error instanceof Error ? error.message : "The photo could not be analyzed.";
}

export function FoodPhotoAnalysisSheet({
  open,
  onOpenChange,
  dayKey,
  initialMeal,
  onSaved,
  mode = "log",
  onIngredientsSelected,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dayKey: string;
  initialMeal: NutritionMeal;
  onSaved: () => void;
  mode?: "log" | "ingredient";
  onIngredientsSelected?: (items: NutritionSavedMealItem[]) => void;
}) {
  const [meal, setMeal] = React.useState<NutritionMeal>(initialMeal);
  const [file, setFile] = React.useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = React.useState<string | null>(null);
  const [knownWeight, setKnownWeight] = React.useState("");
  const [details, setDetails] = React.useState("");
  const [analysisMode, setAnalysisMode] = React.useState<AIPhotoMode>("food");
  const [analysis, setAnalysis] = React.useState<AIPhotoAnalysis | null>(null);
  const [drafts, setDrafts] = React.useState<DraftFood[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [analyzing, setAnalyzing] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [scannerDisabledReason, setScannerDisabledReason] = React.useState<string | null>(null);
  const [usage, setUsage] = React.useState<AIPhotoUsage | null>(null);
  const [usageLoading, setUsageLoading] = React.useState(false);
  const controllerRef = React.useRef<AbortController | null>(null);
  const usageControllerRef = React.useRef<AbortController | null>(null);
  const galleryInputRef = React.useRef<HTMLInputElement>(null);

  const clearPreview = React.useCallback(() => {
    setPreviewUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
  }, []);

  const reset = React.useCallback(() => {
    controllerRef.current?.abort();
    clearPreview();
    setFile(null);
    setKnownWeight("");
    setDetails("");
    setAnalysis(null);
    setDrafts([]);
    setError(null);
    setAnalyzing(false);
    setSaving(false);
  }, [clearPreview]);

  const refreshUsage = React.useCallback(async () => {
    usageControllerRef.current?.abort();
    const controller = new AbortController();
    usageControllerRef.current = controller;
    setUsageLoading(true);
    try {
      const anonymousDeviceId = await getAnonymousInstallationId();
      const nextUsage = await fetchAIPhotoUsage(anonymousDeviceId, controller.signal);
      if (!controller.signal.aborted) setUsage(nextUsage);
    } catch {
      if (!controller.signal.aborted) setUsage(null);
    } finally {
      if (usageControllerRef.current === controller) {
        usageControllerRef.current = null;
        setUsageLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    if (open) {
      setMeal(initialMeal);
      setAnalysisMode("food");
      reset();
      setScannerDisabledReason(null);
      setUsage(null);
      void refreshUsage();
    } else {
      controllerRef.current?.abort();
      usageControllerRef.current?.abort();
    }
  }, [initialMeal, open, refreshUsage, reset]);

  React.useEffect(
    () => () => {
      controllerRef.current?.abort();
      usageControllerRef.current?.abort();
      clearPreview();
    },
    [clearPreview]
  );

  const selectFile = React.useCallback((next: File) => {
    clearPreview();
    setFile(next);
    setAnalysis(null);
    setDrafts([]);
    setError(null);
    setPreviewUrl(URL.createObjectURL(next));
  }, [clearPreview]);

  const chooseFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (next) selectFile(next);
  };

  const retakePhoto = () => {
    clearPreview();
    setFile(null);
    setError(null);
  };

  const analyze = async () => {
    if (!file) {
      setError("Take or choose a food photo first.");
      return;
    }
    const parsedWeight =
      analysisMode === "food" && knownWeight.trim()
        ? Number.parseFloat(knownWeight)
        : undefined;
    if (
      parsedWeight !== undefined &&
      (!Number.isFinite(parsedWeight) || parsedWeight <= 0 || parsedWeight > 100_000)
    ) {
      setError("Enter a known weight greater than zero, or leave it blank.");
      return;
    }

    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setAnalyzing(true);
    setError(null);
    try {
      const [image, anonymousDeviceId] = await Promise.all([
        prepareAIPhoto(file),
        getAnonymousInstallationId(),
      ]);
      const result = await analyzeFoodPhoto({
        image,
        weightGrams: parsedWeight,
        details: analysisMode === "food" ? details.trim() || undefined : undefined,
        anonymousDeviceId,
        signal: controller.signal,
        analysisMode,
      });
      setAnalysis(result);
      setDrafts(analysisDraft(result));
    } catch (reason) {
      if (
        reason instanceof AIPhotoAnalysisError &&
        (reason.code === "MONTHLY_BUDGET_REACHED" ||
          reason.code === "AI_BILLING_UNAVAILABLE" ||
          reason.code === "SCANNER_UNAVAILABLE")
      ) {
        setScannerDisabledReason(errorMessage(reason));
      }
      setError(errorMessage(reason));
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setAnalyzing(false);
      }
      void refreshUsage();
    }
  };

  const updateDraft = (index: number, field: keyof DraftFood, value: string) => {
    setDrafts((current) =>
      current.map((draft, draftIndex) => {
        if (draftIndex !== index) return draft;
        if (field === "weight") {
          const nextWeight = Number.parseFloat(value);
          if (!Number.isFinite(nextWeight) || nextWeight <= 0) {
            return { ...draft, weight: value };
          }
          const scaled = nutrientsForQuantity(draft.basisNutrients, nextWeight, 100);
          return {
            ...draft,
            weight: value,
            calories: inputNumber(scaled.caloriesKcal),
            protein: inputNumber(scaled.proteinG),
            carbs: inputNumber(scaled.carbsG),
            fat: inputNumber(scaled.fatG),
            fibre: optionalInputNumber(scaled.fibreG),
            sugar: optionalInputNumber(scaled.sugarG),
            sodium: optionalInputNumber(scaled.sodiumMg),
          };
        }
        if (
          field === "calories" ||
          field === "protein" ||
          field === "carbs" ||
          field === "fat" ||
          field === "fibre" ||
          field === "sugar" ||
          field === "sodium"
        ) {
          const nextValue = Number.parseFloat(value);
          const currentWeight = Number.parseFloat(draft.weight);
          const nutrientKey = {
            calories: "caloriesKcal",
            protein: "proteinG",
            carbs: "carbsG",
            fat: "fatG",
            fibre: "fibreG",
            sugar: "sugarG",
            sodium: "sodiumMg",
          }[field] as keyof NutritionNutrients;
          return {
            ...draft,
            [field]: value,
            basisNutrients:
              Number.isFinite(nextValue) && Number.isFinite(currentWeight) && currentWeight > 0
                ? {
                    ...draft.basisNutrients,
                    [nutrientKey]: (nextValue * 100) / currentWeight,
                  }
                : (field === "fibre" || field === "sugar" || field === "sodium") && !value.trim()
                  ? { ...draft.basisNutrients, [nutrientKey]: undefined }
                : draft.basisNutrients,
          };
        }
        return { ...draft, [field]: value };
      })
    );
  };

  const save = () => {
    const parsed = parseDraftFoods(drafts);
    if (!parsed) {
      setError("Review every food and enter valid values of zero or more.");
      return;
    }
    const items = parsed.map(
      (food, index): NutritionSavedMealItem => ({
        name: food.name,
        source: analysisMode === "label" ? "label_ocr" : "meal_photo",
        quantity: { amount: food.weight, unit: "g" },
        nutrients: food.nutrients,
        confidence: drafts[index]?.confidence,
        foodSnapshot: {
          name: food.name,
          basisAmount: 100,
          basisUnit: "g",
          nutrients: nutrientsForQuantity(food.nutrients, 100, food.weight),
          source: analysisMode === "label" ? "label_ocr" : "meal_photo",
        },
      })
    );
    if (mode === "ingredient") {
      if (!onIngredientsSelected) {
        setError("These ingredients could not be added to the recipe.");
        return;
      }
      onIngredientsSelected(items);
      onOpenChange(false);
      toast.success(
        `${items.length} ${items.length === 1 ? "ingredient" : "ingredients"} added to the recipe`
      );
      return;
    }
    setSaving(true);
    const saved = addNutritionEntries(
      items.map((item) => ({
        dayKey,
        meal,
        ...item,
      }))
    );
    setSaving(false);
    if (!saved) {
      setError("The confirmed foods could not be saved on this device.");
      return;
    }
    onSaved();
    onOpenChange(false);
    toast.success(
      `${saved.length} ${saved.length === 1 ? "food" : "foods"} added to ${MEAL_LABELS[meal].toLowerCase()}`
    );
  };

  const totals = React.useMemo(() => {
    const parsed = parseDraftFoods(drafts);
    return parsed ? sumNutrients(parsed.map((food) => food.nutrients)) : null;
  }, [drafts]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="mx-auto h-[94dvh] max-w-xl overflow-hidden rounded-t-2xl pb-[env(safe-area-inset-bottom)]"
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <SheetHeader className="text-left">
          <div className="flex items-center gap-2">
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Sparkles className="size-4" />
            </span>
            <div>
              <SheetTitle>
                {analysisMode === "label"
                  ? "Scan nutrition label"
                  : mode === "ingredient"
                    ? "Scan recipe ingredients"
                    : "Analyze food photo"}
              </SheetTitle>
              <p className="text-xs text-muted-foreground">
                AI estimate · you review before anything is saved
              </p>
            </div>
          </div>
        </SheetHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-4">
          {!analysis ? (
            <>
              {previewUrl ? (
                <div className="relative mx-auto aspect-square w-full max-w-[36dvh] overflow-hidden rounded-2xl border bg-zinc-950">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={previewUrl} alt="Selected food" className="size-full object-contain" />
                </div>
              ) : (
                <FoodCameraPanel
                  active={open && scannerDisabledReason === null}
                  disabled={analyzing || scannerDisabledReason !== null}
                  onCaptured={selectFile}
                  guidance={analysisMode === "label" ? "Keep the complete nutrition label sharp and inside the frame." : undefined}
                  captureShape={analysisMode === "label" ? "document" : "square"}
                />
              )}

              <div className={previewUrl ? "grid grid-cols-2 gap-2" : "grid gap-2"}>
                {previewUrl && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={retakePhoto}
                    disabled={analyzing || scannerDisabledReason !== null}
                  >
                    <RotateCcw className="size-4" />
                    Retake photo
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => galleryInputRef.current?.click()}
                  disabled={analyzing || scannerDisabledReason !== null}
                >
                  <ImageUp className="size-4" />
                  Choose from gallery
                </Button>
              </div>

              <input
                ref={galleryInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={chooseFile}
                disabled={analyzing || scannerDisabledReason !== null}
              />

              {file && (
                <p className="truncate text-center text-xs text-muted-foreground">
                  Selected: {file.name}
                </p>
              )}

              <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted p-1" aria-label="Photo scan type">
                <Button type="button" size="sm" disabled={analyzing} variant={analysisMode === "food" ? "default" : "ghost"} onClick={() => setAnalysisMode("food")}>
                  <Sparkles className="size-4" /> Meal photo
                </Button>
                <Button type="button" size="sm" disabled={analyzing} variant={analysisMode === "label" ? "default" : "ghost"} onClick={() => setAnalysisMode("label")}>
                  <ScanText className="size-4" /> Nutrition label
                </Button>
              </div>

              {analysisMode === "food" && (
                <div className="space-y-4 rounded-2xl border bg-muted/25 p-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="photo-known-weight">
                      Known total weight in grams (optional)
                    </Label>
                    <NumberInput
                      id="photo-known-weight"
                      decimal
                      value={knownWeight}
                      onChange={(event) => setKnownWeight(event.target.value)}
                      placeholder="e.g. 500"
                      disabled={analyzing || scannerDisabledReason !== null}
                    />
                    <p className="text-xs text-muted-foreground">
                      Enter the weight of the whole pictured meal, not just one ingredient.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor="photo-meal-details">Meal details (optional)</Label>
                      <span className="text-[11px] tabular-nums text-muted-foreground">
                        {details.length}/{AI_PHOTO_DETAILS_MAX_LENGTH}
                      </span>
                    </div>
                    <Textarea
                      id="photo-meal-details"
                      value={details}
                      onChange={(event) => setDetails(event.target.value)}
                      maxLength={AI_PHOTO_DETAILS_MAX_LENGTH}
                      rows={3}
                      placeholder="e.g. Chicken shawarma from Mr Laziz with chicken, fries, vegetables and harissa sauce"
                      disabled={analyzing || scannerDisabledReason !== null}
                    />
                    <p className="text-xs text-muted-foreground">
                      Add a dish name, restaurant or brand, ingredients, cooking method, and
                      sauces. AI may check public web sources for named products.
                    </p>
                  </div>
                </div>
              )}

              {analysisMode === "label" && (
                <p className="rounded-xl border bg-muted/25 p-3 text-xs text-muted-foreground">
                  Photograph the serving size and nutrient table. You can correct every transcribed value before saving.
                </p>
              )}

              <div className="flex gap-2 rounded-xl border bg-muted/25 p-3 text-xs text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
                <p>
                  The photo is sent securely for this analysis only. It is not added to your local
                  diary; only values you confirm are saved.
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-3 rounded-xl border bg-muted/25 p-3">
                <div>
                  <p className="text-sm font-semibold">
                    {analysisMode === "label" ? "Review the label values" : "Review the estimate"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    AI can be wrong. Adjust every value you know.
                  </p>
                </div>
                <Badge variant="secondary" className="capitalize">
                  {analysis.confidence} confidence
                </Badge>
              </div>

              {analysis.sources && analysis.sources.length > 0 && (
                <div className="rounded-xl border bg-muted/25 p-3">
                  <p className="text-xs font-medium">Public sources checked</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {analysis.sources.map((source) => (
                      <a
                        key={source.url}
                        href={source.url}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full border bg-background px-2.5 py-1 text-xs text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {source.title}
                      </a>
                    ))}
                  </div>
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    Sources are supporting clues; review the estimate before saving.
                  </p>
                </div>
              )}

              {mode === "log" && (
                <div className="space-y-1.5">
                  <Label htmlFor="photo-meal">Meal</Label>
                  <Select value={meal} onValueChange={(value) => setMeal(value as NutritionMeal)}>
                    <SelectTrigger id="photo-meal" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.entries(MEAL_LABELS) as [NutritionMeal, string][]).map(
                        ([value, label]) => (
                          <SelectItem key={value} value={value}>{label}</SelectItem>
                        )
                      )}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="space-y-3">
                {drafts.map((draft, index) => (
                  <Card key={index} className="py-0">
                    <CardContent className="grid grid-cols-2 gap-3 p-4">
                      <div className="col-span-2 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Label htmlFor={`photo-food-${index}`}>Food {index + 1}</Label>
                          <span className="text-xs text-muted-foreground">
                            {Math.round(draft.confidence * 100)}% item confidence
                          </span>
                        </div>
                        <Input
                          id={`photo-food-${index}`}
                          value={draft.name}
                          maxLength={160}
                          onChange={(event) => updateDraft(index, "name", event.target.value)}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`photo-weight-${index}`}>Weight (g)</Label>
                        <NumberInput id={`photo-weight-${index}`} decimal value={draft.weight} onChange={(event) => updateDraft(index, "weight", event.target.value)} />
                        <p className="text-[11px] text-muted-foreground">Changing grams scales calories and macros.</p>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`photo-calories-${index}`}>Calories</Label>
                        <NumberInput id={`photo-calories-${index}`} decimal value={draft.calories} onChange={(event) => updateDraft(index, "calories", event.target.value)} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`photo-protein-${index}`}>Protein (g)</Label>
                        <NumberInput id={`photo-protein-${index}`} decimal value={draft.protein} onChange={(event) => updateDraft(index, "protein", event.target.value)} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`photo-carbs-${index}`}>Carbs (g)</Label>
                        <NumberInput id={`photo-carbs-${index}`} decimal value={draft.carbs} onChange={(event) => updateDraft(index, "carbs", event.target.value)} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor={`photo-fat-${index}`}>Fat (g)</Label>
                        <NumberInput id={`photo-fat-${index}`} decimal value={draft.fat} onChange={(event) => updateDraft(index, "fat", event.target.value)} />
                      </div>
                      {analysisMode === "label" && (
                        <>
                          <div className="space-y-1.5">
                            <Label htmlFor={`photo-fibre-${index}`}>Fiber (g)</Label>
                            <NumberInput id={`photo-fibre-${index}`} decimal value={draft.fibre} onChange={(event) => updateDraft(index, "fibre", event.target.value)} placeholder="Not listed" />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`photo-sugar-${index}`}>Sugar (g)</Label>
                            <NumberInput id={`photo-sugar-${index}`} decimal value={draft.sugar} onChange={(event) => updateDraft(index, "sugar", event.target.value)} placeholder="Not listed" />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor={`photo-sodium-${index}`}>Sodium (mg)</Label>
                            <NumberInput id={`photo-sodium-${index}`} decimal value={draft.sodium} onChange={(event) => updateDraft(index, "sodium", event.target.value)} placeholder="Not listed" />
                          </div>
                        </>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>

              {totals && (
                <div className="rounded-xl border bg-primary/5 p-3 text-sm">
                  <p className="font-semibold">Confirmed total</p>
                  <p className="mt-1 text-muted-foreground">
                    {Math.round(totals.caloriesKcal)} kcal · P {inputNumber(totals.proteinG)}g · C {inputNumber(totals.carbsG)}g · F {inputNumber(totals.fatG)}g
                  </p>
                </div>
              )}
            </>
          )}

          <div
            className="flex items-center justify-between gap-3 rounded-xl border bg-muted/25 px-3 py-2.5"
            aria-live="polite"
          >
            <div>
              <p className="text-sm font-medium">Daily AI scans</p>
              <p className="text-xs text-muted-foreground">Per device allowance</p>
            </div>
            {usageLoading ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" aria-hidden /> Checking…
              </span>
            ) : usage ? (
              <div className="text-right">
                <p className="text-sm font-semibold tabular-nums">
                  {usage.unlimited
                    ? "Unlimited scans enabled"
                    : `${usage.dailyRemaining} of ${usage.dailyLimit} left today`}
                </p>
                {usage.unlimited ? (
                  usage.model ? (
                    <p className="text-xs text-muted-foreground">
                      Owner model · {usage.model}
                    </p>
                  ) : null
                ) : (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {usage.dailyLimit - usage.dailyRemaining} used
                  </p>
                )}
              </div>
            ) : (
              <span className="text-xs text-muted-foreground">Count unavailable</span>
            )}
          </div>

          {(error || scannerDisabledReason) && (
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive" role="alert">
              {error || scannerDisabledReason}
            </div>
          )}
        </div>

        <SheetFooter className="gap-2 sm:flex-row sm:justify-end">
          {analysis ? (
            <>
              <Button type="button" variant="outline" onClick={reset} disabled={saving}>
                <RotateCcw className="size-4" /> Start over
              </Button>
              <Button type="button" onClick={save} disabled={saving || drafts.length === 0}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
                {mode === "ingredient"
                  ? "Add ingredients to recipe"
                  : `Add to ${format(dayKeyToDate(dayKey), "MMM d")}`}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                className="min-w-40 overflow-hidden transition-colors"
                onClick={analyze}
                disabled={
                  !file ||
                  analyzing ||
                  scannerDisabledReason !== null ||
                  (usage?.dailyRemaining === 0 && !usage.unlimited)
                }
              >
                {analyzing ? (
                  <span className="inline-flex items-center justify-center gap-2 whitespace-nowrap">
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                    <span>Analyzing…</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center justify-center gap-2 whitespace-nowrap">
                    <Sparkles className="size-4" aria-hidden />
                    <span>{analysisMode === "label" ? "Read label" : "Analyze photo"}</span>
                  </span>
                )}
              </Button>
            </>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
