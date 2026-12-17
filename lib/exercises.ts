// Shared access to the bundled exercise library (public/json/exercises.json):
// a cached loader, muscle-group taxonomy, equipment/experience mapping, and
// recommendation helpers. Used by the exercise combobox, the info dialog, and
// the workout generator. User-added ("custom") exercises are merged in.

import type { SetUnit } from "@/lib/types";
import { getCustomExercises } from "@/lib/storage/custom-exercises";
import { exerciseIdFromName } from "@/lib/exercise-id";
import type { MovementPattern } from "@/lib/smart-workout/movement-patterns";

export type ExerciseImage = { src: string; width: number; height: number };

export type LibraryExercise = {
  id?: string;
  name: string;
  force: string | null;
  level: string;
  mechanic: string | null;
  equipment: string | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  instructions: string[];
  category: string;
  /** Bundled, precached demonstrations; never persisted in custom exercise records. */
  images?: ExerciseImage[];
  // Present only on user-added exercises.
  custom?: boolean;
  movementPattern?: MovementPattern;
  unilateral?: boolean;
  defaultUnit?: SetUnit;
  videoUrl?: string;
  /** Bundled exercise name when this is a locally customized override. */
  sourceName?: string;
};

// ---- Cached loader -------------------------------------------------------

let cache: LibraryExercise[] | null = null;
let inflight: Promise<LibraryExercise[]> | null = null;

export const EXERCISE_CATALOG_URL = `/json/exercises.json?catalogVersion=${encodeURIComponent(
  process.env.NEXT_PUBLIC_EXERCISE_CATALOG_VERSION || "local-images-v1"
)}`;

/** Bundled exercises + custom ones (custom wins on a name clash). */
function withCustom(bundled: LibraryExercise[]): LibraryExercise[] {
  const custom = getCustomExercises();
  if (custom.length === 0) return bundled;
  const customNames = new Set(custom.map((c) => c.name.toLowerCase()));
  const bundledByName = new Map(bundled.map((exercise) => [exercise.name.toLowerCase(), exercise]));
  const customAsLibrary: LibraryExercise[] = custom.map((c) => ({
    id: c.id,
    name: c.name,
    force: c.force,
    level: c.level,
    mechanic: c.mechanic,
    equipment: c.equipment,
    primaryMuscles: c.primaryMuscles,
    secondaryMuscles: c.secondaryMuscles,
    instructions: c.instructions,
    category: c.category,
    custom: true,
    defaultUnit: c.defaultUnit,
    videoUrl: c.videoUrl,
    sourceName: c.sourceName,
    images: c.sourceName ? bundledByName.get(c.sourceName.toLowerCase())?.images : undefined,
  }));
  return [...bundled.filter((e) => !customNames.has(e.name.toLowerCase())), ...customAsLibrary];
}

export function getCachedLibrary(): LibraryExercise[] {
  return withCustom(cache ?? []);
}

export function loadExerciseLibrary(): Promise<LibraryExercise[]> {
  if (cache) return Promise.resolve(withCustom(cache));
  if (!inflight) {
    inflight = fetch(EXERCISE_CATALOG_URL)
      .then((response) => {
        if (response.ok === false) throw new Error("Exercise catalog unavailable");
        return response.json();
      })
      .then((d) => {
        cache = ((d.exercises || []) as LibraryExercise[]).map((exercise) => ({
          ...exercise,
          id: exercise.id ?? exerciseIdFromName(exercise.name),
        }));
        return withCustom(cache);
      })
      .catch(() => {
        // A temporary update/network failure must not permanently cache an
        // empty library for the rest of this app session.
        cache = null;
        inflight = null;
        return withCustom([]);
      });
  }
  return inflight;
}

/** Clears only the in-memory fetch state so a failed wizard load can be retried. */
export function retryExerciseLibrary(): Promise<LibraryExercise[]> {
  cache = null;
  inflight = null;
  return loadExerciseLibrary();
}

/** Stable identifier used by preferences and future history compatibility. */
export function getExerciseStableId(
  exercise: Pick<LibraryExercise, "id" | "name" | "custom" | "sourceName">
): string {
  if (exercise.id) return exercise.id;
  return exerciseIdFromName(
    exercise.sourceName ?? exercise.name,
    exercise.custom && !exercise.sourceName ? "custom" : "builtin"
  );
}

export function getExerciseStableIdByName(
  library: LibraryExercise[],
  name: string
): string {
  const normalized = name.trim().toLowerCase();
  const exercise = library.find((item) => item.name.trim().toLowerCase() === normalized);
  if (exercise) return getExerciseStableId(exercise);
  // A live session can render before the asynchronous bundled library has
  // loaded. Custom exercises are synchronous, so retain their real id instead
  // of briefly assigning a built-in fallback id.
  const custom = getCustomExercises().find(
    (item) => item.name.trim().toLowerCase() === normalized
  );
  return custom?.id ?? exerciseIdFromName(name);
}

/** The default measurement unit for an exercise (custom only), or null. */
export function getExerciseDefaultUnit(name: string): SetUnit | null {
  const target = name.trim().toLowerCase();
  const hit = getCustomExercises().find((e) => e.name.toLowerCase() === target);
  return hit ? hit.defaultUnit : null;
}

// ---- Muscle groups -------------------------------------------------------

export const MUSCLE_GROUPS = [
  "Chest",
  "Back",
  "Legs",
  "Shoulders",
  "Arms",
  "Core",
] as const;
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

const MUSCLE_TO_GROUP: Record<string, MuscleGroup> = {
  chest: "Chest",
  lats: "Back",
  "middle back": "Back",
  "lower back": "Back",
  traps: "Back",
  quadriceps: "Legs",
  hamstrings: "Legs",
  glutes: "Legs",
  calves: "Legs",
  adductors: "Legs",
  abductors: "Legs",
  shoulders: "Shoulders",
  neck: "Shoulders",
  biceps: "Arms",
  triceps: "Arms",
  forearms: "Arms",
  abdominals: "Core",
  obliques: "Core",
  // Group labels themselves (custom exercises store their muscle groups here);
  // "chest" and "shoulders" already map above.
  back: "Back",
  legs: "Legs",
  arms: "Arms",
  core: "Core",
};

export function groupForMuscle(muscle: string): MuscleGroup | null {
  return MUSCLE_TO_GROUP[muscle.trim().toLowerCase()] ?? null;
}

export function groupsForExercise(ex: LibraryExercise): MuscleGroup[] {
  const set = new Set<MuscleGroup>();
  for (const m of ex.primaryMuscles) {
    const g = groupForMuscle(m);
    if (g) set.add(g);
  }
  return [...set];
}

/** Muscle groups for an exercise identified by name (case-insensitive). */
export function groupsForExerciseName(
  library: LibraryExercise[],
  name: string
): MuscleGroup[] {
  const ex = library.find((e) => e.name.toLowerCase() === name.trim().toLowerCase());
  return ex ? groupsForExercise(ex) : [];
}

// ---- Equipment & experience ---------------------------------------------

export type EquipmentAccess = "gym" | "home" | "none";

export const EQUIPMENT_OPTIONS: { value: EquipmentAccess; label: string }[] = [
  { value: "gym", label: "Full gym" },
  { value: "home", label: "Home equipment" },
  { value: "none", label: "No equipment" },
];

const HOME_EQUIPMENT = new Set([
  "dumbbell",
  "kettlebells",
  "bands",
  "exercise ball",
  "medicine ball",
  "foam roll",
  "e-z curl bar",
]);

export function matchesEquipment(ex: LibraryExercise, access: EquipmentAccess): boolean {
  const eq = (ex.equipment ?? "body only").toLowerCase();
  if (access === "gym") return true;
  if (access === "none") return eq === "body only";
  return eq === "body only" || HOME_EQUIPMENT.has(eq);
}

export type Experience = "beginner" | "intermediate" | "advanced";

export const EXPERIENCE_OPTIONS: { value: Experience; label: string }[] = [
  { value: "beginner", label: "Beginner" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
];

export function allowsLevel(exLevel: string, exp: Experience): boolean {
  if (exp === "beginner") return exLevel === "beginner";
  if (exp === "intermediate") return exLevel === "beginner" || exLevel === "intermediate";
  return true; // advanced: includes expert
}

// ---- Goal ----------------------------------------------------------------

export type Goal = "strength" | "muscle" | "fatloss" | "fitness" | "stretch";

export const GOAL_OPTIONS: { value: Goal; label: string; hint: string }[] = [
  { value: "muscle", label: "Build muscle", hint: "Moderate reps, hypertrophy" },
  { value: "strength", label: "Get stronger", hint: "Heavy, low reps, long rest" },
  { value: "fatloss", label: "Lose fat", hint: "Higher reps, short rest" },
  { value: "fitness", label: "General fitness", hint: "Balanced" },
  { value: "stretch", label: "Stretch & mobility", hint: "Timed flexibility and mobility work" },
];

// ---- Individual muscle targets -------------------------------------------
// Finer-grained than the 6 coarse groups: what the body-map picker lets the
// user tap (e.g. triceps vs biceps). Each maps to the exercise-library muscle
// vocabulary used for matching, and belongs to a coarse group (for titles).

export type MuscleTargetKey =
  | "chest"
  | "lats"
  | "lowerback"
  | "traps"
  | "shoulders"
  | "biceps"
  | "triceps"
  | "forearms"
  | "abs"
  | "obliques"
  | "quads"
  | "hamstrings"
  | "glutes"
  | "calves";

export type MuscleTarget = {
  key: MuscleTargetKey;
  label: string;
  group: MuscleGroup;
  /** Library primary/secondary muscle names this target matches. */
  lib: string[];
};

export const MUSCLE_TARGETS: MuscleTarget[] = [
  { key: "chest", label: "Chest", group: "Chest", lib: ["chest"] },
  { key: "lats", label: "Lats / upper back", group: "Back", lib: ["lats", "middle back"] },
  { key: "lowerback", label: "Lower back", group: "Back", lib: ["lower back"] },
  { key: "traps", label: "Traps", group: "Back", lib: ["traps", "neck"] },
  { key: "shoulders", label: "Shoulders", group: "Shoulders", lib: ["shoulders"] },
  { key: "biceps", label: "Biceps", group: "Arms", lib: ["biceps"] },
  { key: "triceps", label: "Triceps", group: "Arms", lib: ["triceps"] },
  { key: "forearms", label: "Forearms", group: "Arms", lib: ["forearms"] },
  { key: "abs", label: "Abs", group: "Core", lib: ["abdominals"] },
  { key: "obliques", label: "Obliques", group: "Core", lib: ["obliques"] },
  { key: "quads", label: "Quads", group: "Legs", lib: ["quadriceps", "adductors"] },
  { key: "hamstrings", label: "Hamstrings", group: "Legs", lib: ["hamstrings"] },
  { key: "glutes", label: "Glutes", group: "Legs", lib: ["glutes", "abductors"] },
  { key: "calves", label: "Calves", group: "Legs", lib: ["calves"] },
];

export const TARGET_BY_KEY: Map<MuscleTargetKey, MuscleTarget> = new Map(
  MUSCLE_TARGETS.map((t) => [t.key, t])
);

/** All target keys that belong to a coarse group (for "select whole region"). */
export function targetsForGroup(group: MuscleGroup): MuscleTargetKey[] {
  return MUSCLE_TARGETS.filter((t) => t.group === group).map((t) => t.key);
}

/** Union of library muscle names for a set of target keys (lowercased). */
export function libMusclesForTargets(keys: MuscleTargetKey[]): Set<string> {
  const set = new Set<string>();
  for (const k of keys) {
    for (const m of TARGET_BY_KEY.get(k)?.lib ?? []) set.add(m.toLowerCase());
  }
  return set;
}

// ---- Recommendation ------------------------------------------------------

/**
 * Splits the library into exercises that hit any of the target muscle groups
 * (recommended) and the rest, preserving each side's original order. Strength
 * exercises are lightly preferred within the recommended set.
 */
export function partitionByGroups(
  library: LibraryExercise[],
  targetGroups: MuscleGroup[]
): { recommended: LibraryExercise[]; rest: LibraryExercise[] } {
  if (targetGroups.length === 0) return { recommended: [], rest: library };
  const targets = new Set(targetGroups);
  const recommended: LibraryExercise[] = [];
  const rest: LibraryExercise[] = [];
  for (const ex of library) {
    const hit = groupsForExercise(ex).some((g) => targets.has(g));
    (hit ? recommended : rest).push(ex);
  }
  recommended.sort(
    (a, b) => (b.category === "strength" ? 1 : 0) - (a.category === "strength" ? 1 : 0)
  );
  return { recommended, rest };
}
