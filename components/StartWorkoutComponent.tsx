"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { v4 as uuidv4 } from "uuid";
import { ArrowLeft, ArrowUpDown, Check, ChevronsUpDown, Flame, Info, Layers, ListChecks, Minus, Plus, RefreshCw, Target, Timer, Vibrate, VibrateOff, Volume2, VolumeX, X } from "lucide-react";

import { Button } from "./ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Textarea } from "@/components/ui/textarea";
import { CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ExerciseCombobox } from "./ExerciseCombobox";
import { PageContainer } from "@/components/layout/PageContainer";
import { BottomActionBar } from "@/components/layout/BottomActionBar";
import { ViewportAnchor } from "@/components/layout/ViewportAnchor";
import { honkFont } from "@/lib/honkFont";
import { cn } from "@/lib/utils";

import { getWorkoutById, getWorkouts, saveWorkouts } from "@/lib/storage/workout-storage";
import { addCompletedWorkout, getCompletedWorkouts } from "@/lib/storage/history-storage";
import {
  getActiveSessionFor,
  saveActiveSession,
  clearActiveSession,
} from "@/lib/storage/session-storage";
import { getSettings, updateSettings } from "@/lib/storage/settings";
import { SOUNDS } from "@/lib/sound";
import { useWakeLock } from "@/hooks/useWakeLock";
import { inferUnit, getSetStages, setTopWeightKg, setTotalReps, setTotalVolumeKg, formatSetValue, unitPlaceholder, formatClock, formatEstimate, effectiveRestSeconds, estimateWorkoutSeconds, restDurationLabel, setTypeShort, SET_TYPES, EXERCISE_REST_OPTIONS } from "@/lib/workout";
import { loadExerciseLibrary, getExerciseDefaultUnit, getCachedLibrary, getExerciseStableIdByName, type LibraryExercise } from "@/lib/exercises";
import { ExerciseStatsLine } from "@/components/session/ExerciseStatsLine";
import { getLastSessionSets, getExercisePR, getSetPersonalRecord, normalizeExName, getTypicalDurationSec, type ExercisePR, type SetPersonalRecord } from "@/lib/history-stats";
import { muscleScores, muscleHighlights } from "@/lib/muscle-map";
import { useMannequinGender } from "@/lib/use-body-gender";
import { MuscleMapView } from "@/components/history/MuscleMapView";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { ReorderExercisesDialog } from "@/components/exercises/ReorderExercisesDialog";
import { AddExerciseByMuscleDialog } from "@/components/exercises/AddExerciseByMuscleDialog";
import { ExercisePreferenceControl } from "@/components/exercises/ExercisePreferenceControl";
import { ReplaceExerciseDialog } from "@/components/exercises/ReplaceExerciseDialog";
import { ExerciseInfoDialog } from "@/components/exercises/ExerciseInfoDialog";
import { ExerciseNotesDialog } from "@/components/exercises/ExerciseNotesDialog";
import { getExerciseNotes, type ExerciseNote } from "@/lib/storage/exercise-notes";
import { isBodyweightExercise } from "@/lib/smart-workout/exercise-eligibility";
import { getMovementPattern } from "@/lib/smart-workout/movement-patterns";
import {
  addPerformanceFeedback,
  type ExerciseDifficulty,
} from "@/lib/storage/performance-feedback";
import { setExercisePreference } from "@/lib/storage/exercise-preferences";
import { ROUTES } from "@/lib/routes";
import {
  arrangeSupersetExercises,
  getNextPendingSessionSet,
  isSameSupersetRound,
  type SessionSetTarget,
} from "@/lib/workout-session";
import type { ActiveSession, CompletedSet, CompletedWorkout, DropSetStage, SessionSet, SetStatus, SetType, SetUnit } from "@/lib/types";
import { toast } from "sonner";

type LivePersonalRecord = SetPersonalRecord & { exerciseName: string };

function getLivePersonalRecords(
  workout: ActiveSession,
  snapshots: Record<string, ExercisePR>
): Map<string, LivePersonalRecord> {
  const records = new Map<string, LivePersonalRecord>();
  for (const exercise of workout.exercises) {
    const key = normalizeExName(exercise.name);
    if (!key) continue;
    const baseline = snapshots[key];
    for (const set of exercise.sets) {
      const record = getSetPersonalRecord(set, baseline);
      if (!record) continue;
      const current = records.get(key);
      if (!current || record.score > current.score) {
        records.set(key, { ...record, exerciseName: exercise.name });
      }
    }
  }
  return records;
}

const EXERCISE_DIFFICULTIES: Array<{
  value: ExerciseDifficulty;
  label: string;
}> = [
  { value: "easy", label: "Easy" },
  { value: "good", label: "Good" },
  { value: "hard", label: "Hard" },
  { value: "failed", label: "Failed" },
  { value: "painful", label: "Painful" },
];

/** Trigger text for the per-exercise rest dropdown. When the exercise has no
 *  override, show the effective workout default so the user knows the value. */
function restTriggerLabel(rest: string | undefined, defaultSec: number): string {
  if (rest === undefined || rest === "") {
    return `Rest Timer: Default (${restDurationLabel(defaultSec)})`;
  }
  const sec = parseInt(rest, 10) || 0;
  return `Rest Timer: ${restDurationLabel(sec)}`;
}

/**
 * Tiny per-set hint under an input: shows the last session's value, or a
 * coloured ▲/▼ delta once the user has entered a different value.
 */
function SetDelta({
  current,
  last,
  suffix = "",
}: {
  current: string | number;
  last: string | number | undefined;
  suffix?: string;
}) {
  const lst = typeof last === "number" ? last : parseFloat(String(last ?? ""));
  if (!Number.isFinite(lst)) return null;
  const curStr = String(current ?? "").trim();
  const cur = typeof current === "number" ? current : parseFloat(curStr);
  const hasCur = curStr !== "" && Number.isFinite(cur);

  if (!hasCur) {
    return (
      <div className="mt-1 text-center text-[10px] leading-none text-muted-foreground">
        last {last}
        {suffix}
      </div>
    );
  }
  const diff = Math.round((cur - lst) * 100) / 100;
  if (diff === 0) {
    return (
      <div className="mt-1 text-center text-[10px] leading-none text-muted-foreground">
        = last {last}
        {suffix}
      </div>
    );
  }
  const up = diff > 0;
  return (
    <div
      className={cn(
        "mt-1 text-center text-[10px] font-medium leading-none",
        up ? "text-emerald-600" : "text-amber-600"
      )}
    >
      {up ? "▲ +" : "▼ "}
      {diff}
      {suffix}
    </div>
  );
}

const StartWorkoutComponent = () => {
  const params = useParams();
  const workoutId = params.id as string;
  const router = useRouter();

  const [workout, setWorkout] = useState<ActiveSession | null>(null);
  // Id of a just-added exercise, to scroll to & briefly highlight it.
  const [highlightExId, setHighlightExId] = useState<string | null>(null);
  const [collapsedExerciseIds, setCollapsedExerciseIds] = useState<Set<string>>(
    () => new Set()
  );
  const completedExerciseIdsRef = useRef<Map<string, boolean>>(new Map());
  const [loaded, setLoaded] = useState(false);
  const [history, setHistory] = useState<CompletedWorkout[]>([]);
  const [exerciseNotes, setExerciseNotes] = useState<ExerciseNote[]>([]);

  const [resting, setResting] = useState(false);
  const [restMinimized, setRestMinimized] = useState(false);
  const [restSeconds, setRestSeconds] = useState(0);
  const [countdown, setCountdown] = useState(0);
  const [restEndsAt, setRestEndsAt] = useState<number | null>(null);
  const [restVibration, setRestVibration] = useState(true);
  const restVibrationRef = useRef(true);
  restVibrationRef.current = restVibration;
  const [restSound, setRestSound] = useState(true);
  const restSoundRef = useRef(true);
  restSoundRef.current = restSound;
  const [vibrationSupported, setVibrationSupported] = useState(false);
  const [restNextLabel, setRestNextLabel] = useState<string | null>(null);
  const restHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const restPillRef = useRef<HTMLButtonElement | null>(null);
  const restReturnFocusRef = useRef<HTMLButtonElement | null>(null);
  const pendingSetScrollRef = useRef<SessionSetTarget | null>(null);
  const restExpandedRef = useRef(false);
  restExpandedRef.current = resting && !restMinimized;

  const [selectedExercise, setSelectedExercise] = useState<string>("");
  const [showInfoModal, setShowInfoModal] = useState(false);
  const [library, setLibrary] = useState<LibraryExercise[]>(getCachedLibrary());
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [showAddByMuscle, setShowAddByMuscle] = useState(false);
  const [replaceExerciseIndex, setReplaceExerciseIndex] = useState<number | null>(null);
  const [pendingReplacement, setPendingReplacement] = useState<{
    exerciseIndex: number;
    replacement: LibraryExercise;
  } | null>(null);
  const [reorderOpen, setReorderOpen] = useState(false);
  const [addSetFor, setAddSetFor] = useState<number | null>(null);
  const [typeMenuFor, setTypeMenuFor] = useState<string | null>(null);
  const [showFinishConfirm, setShowFinishConfirm] = useState(false);
  const [confirmRemoveExIdx, setConfirmRemoveExIdx] = useState<number | null>(null);
  const [finishNotes, setFinishNotes] = useState("");
  const [finishRpe, setFinishRpe] = useState<number | null>(null);
  const [finishCalories, setFinishCalories] = useState("");
  const [finishAvgBpm, setFinishAvgBpm] = useState("");
  const [finishMaxBpm, setFinishMaxBpm] = useState("");
  const [exerciseDifficulty, setExerciseDifficulty] = useState<
    Record<string, ExerciseDifficulty | undefined>
  >({});
  const [showSummary, setShowSummary] = useState(false);
  const [summary, setSummary] = useState<{
    volume: number;
    totalReps: number;
    setsDone: number;
    durationSec?: number;
    prs: string[];
  } | null>(null);

  // Keep the phone screen awake during the workout.
  useWakeLock(true);

  // Remembers each set's value per unit, so cycling units (Kg → Time → … → Kg)
  // restores the previously entered value instead of wiping it.
  const unitValueMemory = useRef<Record<string, Partial<Record<SetUnit, string>>>>({});

  // Persistent audio elements. The rest-END sound fires from a timer (no user
  // gesture), which mobile browsers block — so we "unlock" it during the tap
  // that starts the rest, then it can play when the countdown finishes.
  const restStartAudioRef = useRef<HTMLAudioElement | null>(null);
  const restEndAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    restStartAudioRef.current = new Audio(SOUNDS.restStart);
    restEndAudioRef.current = new Audio(SOUNDS.restEnd);
    restStartAudioRef.current.preload = "auto";
    restEndAudioRef.current.preload = "auto";
    restStartAudioRef.current.setAttribute("playsinline", "");
    restEndAudioRef.current.setAttribute("playsinline", "");
  }, []);

  const playAudio = (el: HTMLAudioElement | null) => {
    if (!el || !restSoundRef.current) return;
    try {
      // On iOS Safari, ambient mixes short cues with other media instead of
      // taking over the audio session and pausing background music.
      const nav = navigator as Navigator & {
        audioSession?: {
          type?: string;
        };
      };
      if (nav.audioSession && nav.audioSession.type !== "ambient") {
        nav.audioSession.type = "ambient";
      }
      el.currentTime = 0;
      void el.play().catch(() => {});
    } catch {
      /* ignore */
    }
  };

  // Play muted within a user gesture to unlock the element for later autoplay.
  const unlockAudio = (el: HTMLAudioElement | null) => {
    if (!el) return;
    try {
      const nav = navigator as Navigator & {
        audioSession?: {
          type?: string;
        };
      };
      if (nav.audioSession && nav.audioSession.type !== "ambient") {
        nav.audioSession.type = "ambient";
      }
      el.muted = true;
      void el
        .play()
        .then(() => {
          el.pause();
          el.currentTime = 0;
          el.muted = false;
        })
        .catch(() => {
          el.muted = false;
        });
    } catch {
      el.muted = false;
    }
  };

  // Load exercise reference data (bundled + custom) for stats and preferences.
  useEffect(() => {
    let active = true;
    loadExerciseLibrary()
      .then((lib) => {
        if (active) {
          setLibrary(lib);
        }
      })
      .catch((error) => console.error("Failed to load exercises:", error));
    return () => {
      active = false;
    };
  }, []);

  // Load the workout — resuming an in-progress session if one exists.
  useEffect(() => {
    const found = getWorkoutById(workoutId);
    setRestSeconds(found?.rest ? parseInt(found.rest, 10) || 0 : 0);
    // Snapshot history once for the per-exercise "last time / PR" hints.
    setHistory(getCompletedWorkouts());
    setExerciseNotes(getExerciseNotes());

    const saved = getActiveSessionFor(workoutId);
    if (saved) {
      setWorkout({ ...saved, exercises: arrangeSupersetExercises(saved.exercises) });
      // Resume a still-running rest countdown (minimized), or drop a stale one.
      if (saved.restTimer && saved.restTimer.endsAt > Date.now()) {
        setRestEndsAt(saved.restTimer.endsAt);
        setRestNextLabel(saved.restTimer.nextLabel ?? null);
        setCountdown(Math.max(0, Math.round((saved.restTimer.endsAt - Date.now()) / 1000)));
        setRestMinimized(true);
        setResting(true);
      } else if (saved.restTimer) {
        setWorkout((prev) => (prev ? { ...prev, restTimer: null } : prev));
      }
    } else if (found) {
      setWorkout({
        workoutId: found.id,
        title: found.title,
        startedAt: new Date().toISOString(),
        exercises: arrangeSupersetExercises(
          found.exercises.map((ex) => ({
            id: ex.id ?? uuidv4(),
            name: ex.name,
            rest: ex.rest,
            superset: ex.superset,
            movementPattern: ex.movementPattern,
            unilateral: ex.unilateral,
            sets: ex.sets.map((s) => ({
              id: s.id ?? uuidv4(),
              reps: s.reps,
              value: s.value,
              unit: s.unit ?? inferUnit(s.value),
              type: s.type,
              dropStages: s.dropStages?.map((stage) => ({
                ...stage,
                id: stage.id ?? uuidv4(),
                unit: stage.unit ?? s.unit ?? inferUnit(stage.value),
              })),
              status: "pending" as SetStatus,
            })),
          }))
        ),
      });
    }
    setLoaded(true);
  }, [workoutId]);

  // Persist session progress so a refresh can resume it.
  useEffect(() => {
    if (loaded && workout) saveActiveSession(workout);
  }, [workout, loaded]);

  // Load the rest-vibration / sound preferences once (client-side).
  useEffect(() => {
    const s = getSettings();
    setRestVibration(s.restVibration);
    setRestSound(s.restSound);
    setVibrationSupported(
      typeof navigator !== "undefined" && typeof navigator.vibrate === "function"
    );
  }, []);

  // Persist the rest countdown into the active session (absolute end time) so it
  // shows in the global "in progress" bar and resumes when returning here.
  const persistRestTimer = (timer: { endsAt: number; nextLabel?: string } | null) => {
    setWorkout((prev) => (prev ? { ...prev, restTimer: timer } : prev));
  };

  // Rest countdown timer with cleanup and end sound + vibration. Derives the
  // remaining seconds from the absolute end time, so it stays correct across
  // navigation, refresh and device sleep. Runs whether expanded or minimized.
  useEffect(() => {
    if (!resting || restEndsAt == null) return;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      setResting(false);
      setRestMinimized(false);
      setRestEndsAt(null);
      setCountdown(0);
      persistRestTimer(null);
      playAudio(restEndAudioRef.current);
      if (restVibrationRef.current && typeof navigator !== "undefined") {
        navigator.vibrate?.([180, 80, 180]);
      }
    };
    const tick = () => {
      const remaining = Math.max(0, Math.round((restEndsAt - Date.now()) / 1000));
      setCountdown(remaining);
      if (remaining <= 0) finish();
    };
    tick();
    const id = setInterval(tick, 500);
    const syncOnResume = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", syncOnResume);
    window.addEventListener("pageshow", syncOnResume);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", syncOnResume);
      window.removeEventListener("pageshow", syncOnResume);
    };
  }, [resting, restEndsAt]);

  // Stop resting entirely (skip): closes the dialog/pill and resets the count.
  const stopRest = () => {
    setResting(false);
    setRestMinimized(false);
    setCountdown(0);
    setRestEndsAt(null);
    persistRestTimer(null);
  };

  // Add/subtract time by moving the absolute end time (floored at "now").
  const adjustRest = (deltaSec: number) => {
    setRestEndsAt((cur) => {
      const base = cur ?? Date.now();
      const next = Math.max(Date.now(), base + deltaSec * 1000);
      persistRestTimer({ endsAt: next, nextLabel: restNextLabel ?? undefined });
      return next;
    });
  };

  const progress = useMemo(() => {
    if (!workout) return { done: 0, total: 0, percent: 0 };
    let done = 0;
    let total = 0;
    for (const ex of workout.exercises) {
      for (const s of ex.sets) {
        total += 1;
        if (s.status === "done") done += 1;
      }
    }
    return { done, total, percent: total ? (done / total) * 100 : 0 };
  }, [workout]);

  // A manually focused pending exercise wins; otherwise use the first exercise
  // with work left. The exact exercise gets the Current badge while its whole
  // superset shares the active background.
  const currentExercise = useMemo(() => {
    if (!workout) return { index: -1 };
    const exerciseKey = (index: number) =>
      workout.exercises[index]?.id ?? `exercise-${index}`;
    let index = workout.exercises.findIndex(
      (exercise, exerciseIndex) =>
        exerciseKey(exerciseIndex) === workout.currentExerciseId &&
        exercise.sets.some((set) => set.status === "pending")
    );
    if (index < 0 && workout.currentExerciseId) {
      const selectedIndex = workout.exercises.findIndex(
        (_, exerciseIndex) => exerciseKey(exerciseIndex) === workout.currentExerciseId
      );
      const selectedSuperset = workout.exercises[selectedIndex]?.superset?.trim();
      if (selectedSuperset) {
        index = workout.exercises.findIndex(
          (exercise) =>
            exercise.superset?.trim() === selectedSuperset &&
            exercise.sets.some((set) => set.status === "pending")
        );
      }
    }
    if (index < 0) index = workout.exercises.findIndex((exercise) =>
      exercise.sets.some((set) => set.status === "pending")
    );
    return { index };
  }, [workout]);

  // Estimated total workout time (shared with the generator so they agree).
  const estimateSec = useMemo(() => {
    if (!workout) return 0;
    return estimateWorkoutSeconds(workout.exercises, restSeconds ? String(restSeconds) : "");
  }, [workout, restSeconds]);

  // Prefer the real time this workout usually takes you (avg of recent sessions)
  // over the naive estimate; fall back to the estimate before any history.
  const typicalSec = useMemo(
    () => (workout ? getTypicalDurationSec(workout.workoutId, history) : null),
    [workout, history]
  );
  const targetSec = typicalSec ?? estimateSec;

  // Last-session sets per exercise, for the "beat your last numbers" hints.
  // Keyed on exercise names so it only recomputes when names (not set values)
  // change; history is snapshotted once at load.
  const exNamesKey = (workout?.exercises ?? []).map((e) => e.name).join("|");
  const lastSetsByName = useMemo(() => {
    const map: Record<string, CompletedSet[]> = {};
    for (const name of exNamesKey ? exNamesKey.split("|") : []) {
      const key = normalizeExName(name);
      if (name.trim() && !(key in map)) map[key] = getLastSessionSets(name, history);
    }
    return map;
  }, [exNamesKey, history]);

  // Live muscle highlights from the sets completed so far this session.
  const muscleHighlightData = useMemo(() => {
    if (!workout) return null;
    return muscleHighlights(muscleScores(workout.exercises, library));
  }, [workout, library]);
  const gender = useMannequinGender();

  // Pre-session PR snapshot per exercise, taken once when the session loads, so
  // a set is compared against the record it needs to beat (not against itself).
  const prSnapshotRef = useRef<Record<string, ExercisePR>>({});
  const prSnapshotWorkoutIdRef = useRef<string | null>(null);
  const livePRsRef = useRef<Map<string, LivePersonalRecord>>(new Map());
  const livePRWorkoutIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!loaded || !workout || prSnapshotWorkoutIdRef.current === workout.workoutId) return;
    const snap: Record<string, ExercisePR> = {};
    for (const ex of workout.exercises) {
      const key = normalizeExName(ex.name);
      if (ex.name.trim() && !(key in snap)) snap[key] = getExercisePR(ex.name, history);
    }
    prSnapshotRef.current = snap;
    prSnapshotWorkoutIdRef.current = workout.workoutId;
    livePRWorkoutIdRef.current = null;
  }, [loaded, workout, history]);

  // Recalculate live records whenever a completed set changes. A correction can
  // lower/remove a candidate, which re-arms the real value for a later toast.
  useEffect(() => {
    if (!workout || prSnapshotWorkoutIdRef.current !== workout.workoutId) return;
    const current = getLivePersonalRecords(workout, prSnapshotRef.current);
    if (livePRWorkoutIdRef.current === workout.workoutId) {
      for (const [key, record] of current) {
        const previous = livePRsRef.current.get(key);
        if (!previous || record.score > previous.score + Number.EPSILON) {
          toast.success(`\uD83C\uDF89 New PR: ${record.exerciseName} — ${record.label}!`);
        }
      }
    }
    livePRsRef.current = current;
    livePRWorkoutIdRef.current = workout.workoutId;
  }, [workout]);

  // Collapse an exercise once, at the moment its final pending set becomes
  // handled. A user can reopen it without this effect immediately closing it
  // again; adding a new pending set arms the automatic collapse for next time.
  useEffect(() => {
    if (!workout) {
      completedExerciseIdsRef.current = new Map();
      setCollapsedExerciseIds(new Set());
      return;
    }

    const nextCompletion = new Map<string, boolean>();
    const newlyCompleted: string[] = [];
    workout.exercises.forEach((exercise, index) => {
      const key = exercise.id ?? `exercise-${index}`;
      const complete =
        exercise.sets.length > 0 && exercise.sets.every((set) => set.status !== "pending");
      nextCompletion.set(key, complete);
      if (complete && completedExerciseIdsRef.current.get(key) !== true) {
        newlyCompleted.push(key);
      }
    });
    completedExerciseIdsRef.current = nextCompletion;

    setCollapsedExerciseIds((current) => {
      const liveIds = new Set(nextCompletion.keys());
      const next = new Set([...current].filter((id) => liveIds.has(id)));
      newlyCompleted.forEach((id) => next.add(id));
      if (
        next.size === current.size &&
        [...next].every((id) => current.has(id))
      ) {
        return current;
      }
      return next;
    });
  }, [workout]);

  // Live elapsed time since the session started.
  const [elapsedSec, setElapsedSec] = useState(0);
  const startedAt = workout?.startedAt;
  useEffect(() => {
    if (!startedAt) return;
    const startedMs = new Date(startedAt).getTime();
    if (!Number.isFinite(startedMs)) return;
    const tick = () => setElapsedSec(Math.max(0, Math.round((Date.now() - startedMs) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [startedAt]);

  const openInfoModal = (exerciseName: string) => {
    setSelectedExercise(exerciseName);
    setShowInfoModal(true);
  };

  const makeExerciseCurrent = (exerciseIndex: number) => {
    setWorkout((previous) => {
      const exercise = previous?.exercises[exerciseIndex];
      if (!previous || !exercise || !exercise.sets.some((set) => set.status === "pending")) {
        return previous;
      }
      return {
        ...previous,
        currentExerciseId: exercise.id ?? `exercise-${exerciseIndex}`,
      };
    });
    const exerciseId = workout?.exercises[exerciseIndex]?.id ?? `exercise-${exerciseIndex}`;
    setCollapsedExerciseIds((current) => {
      const next = new Set(current);
      next.delete(exerciseId);
      return next;
    });
  };

  const scrollToPendingSessionSet = () => {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const target = pendingSetScrollRef.current;
        if (!target || restExpandedRef.current || document.querySelector("[data-rest-timer-dialog]")) return;
        pendingSetScrollRef.current = null;
        document
          .querySelector(`[data-session-set="${target.exerciseIndex}-${target.setIndex}"]`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      })
    );
  };

  const focusSessionSet = (target: SessionSetTarget) => {
    const exercise = workout?.exercises[target.exerciseIndex];
    if (!exercise) return;
    const exerciseId = exercise.id ?? `exercise-${target.exerciseIndex}`;
    setWorkout((previous) => {
      const nextExercise = previous?.exercises[target.exerciseIndex];
      if (!previous || !nextExercise) return previous;
      return {
        ...previous,
        currentExerciseId: nextExercise.id ?? `exercise-${target.exerciseIndex}`,
      };
    });
    setCollapsedExerciseIds((current) => {
      if (!current.has(exerciseId)) return current;
      const next = new Set(current);
      next.delete(exerciseId);
      return next;
    });
    pendingSetScrollRef.current = target;
    scrollToPendingSessionSet();
  };

  // --- Immutable session mutators ---
  const updateSet = (
    exIdx: number,
    setIdx: number,
    updater: (set: SessionSet) => SessionSet
  ) => {
    setWorkout((prev) =>
      prev
        ? {
            ...prev,
            exercises: prev.exercises.map((ex, i) =>
              i !== exIdx
                ? ex
                : { ...ex, sets: ex.sets.map((s, j) => (j === setIdx ? updater(s) : s)) }
            ),
          }
        : prev
    );
  };

  const markSet = (exIdx: number, setIdx: number, status: SetStatus) =>
    updateSet(exIdx, setIdx, (s) => ({ ...s, status }));

  const updateSetReps = (exIdx: number, setIdx: number, reps: number) =>
    updateSet(exIdx, setIdx, (s) => ({ ...s, reps }));

  const updateSetValue = (exIdx: number, setIdx: number, value: string) =>
    updateSet(exIdx, setIdx, (s) => ({ ...s, value }));

  // Quick +/- steppers (manual entry still works).
  const stepReps = (exIdx: number, setIdx: number, delta: number) => {
    const cur = workout?.exercises[exIdx]?.sets[setIdx]?.reps ?? 0;
    updateSetReps(exIdx, setIdx, Math.max(1, cur + delta));
  };
  const stepValue = (exIdx: number, setIdx: number, delta: number) => {
    const cur = parseFloat(workout?.exercises[exIdx]?.sets[setIdx]?.value ?? "") || 0;
    const next = Math.max(0, Math.round((cur + delta) * 100) / 100);
    updateSetValue(exIdx, setIdx, String(next));
  };

  const updateSetType = (exIdx: number, setIdx: number, type: SetType) =>
    updateSet(exIdx, setIdx, (s) => ({
      ...s,
      type,
      dropStages: type === "drop" ? s.dropStages : undefined,
    }));

  const updateDropStage = (
    exIdx: number,
    setIdx: number,
    stageIdx: number,
    updater: (stage: DropSetStage) => DropSetStage
  ) =>
    updateSet(exIdx, setIdx, (set) => ({
      ...set,
      dropStages: set.dropStages?.map((stage, index) =>
        index === stageIdx ? updater(stage) : stage
      ),
    }));

  const addDropStage = (exIdx: number, setIdx: number) =>
    updateSet(exIdx, setIdx, (set) => {
      const previous = set.dropStages?.at(-1) ?? set;
      return {
        ...set,
        type: "drop",
        status: "pending",
        dropStages: [
          ...(set.dropStages ?? []),
          {
            id: uuidv4(),
            reps: previous.reps,
            value: previous.value,
            unit: previous.unit ?? set.unit ?? inferUnit(previous.value),
          },
        ],
      };
    });

  const removeDropStage = (exIdx: number, setIdx: number, stageIdx: number) =>
    updateSet(exIdx, setIdx, (set) => ({
      ...set,
      dropStages: set.dropStages?.filter((_, index) => index !== stageIdx),
    }));

  const stepDropStageReps = (
    exIdx: number,
    setIdx: number,
    stageIdx: number,
    delta: number
  ) =>
    updateDropStage(exIdx, setIdx, stageIdx, (stage) => ({
      ...stage,
      reps: Math.max(1, stage.reps + delta),
    }));

  const stepDropStageValue = (
    exIdx: number,
    setIdx: number,
    stageIdx: number,
    delta: number
  ) =>
    updateDropStage(exIdx, setIdx, stageIdx, (stage) => {
      const current = Number.parseFloat(stage.value) || 0;
      const next = Math.max(0, Math.round((current + delta) * 100) / 100);
      return { ...stage, value: String(next) };
    });

  // Progressive overload: fill every non-warm-up kg set of an exercise with the
  // suggested next weight (one tap from the "Try X kg" hint).
  const applySuggestedWeight = (exIdx: number, weightKg: number) => {
    const ex = workout?.exercises[exIdx];
    if (!ex) return;
    ex.sets.forEach((s, setIdx) => {
      const unit = s.unit ?? inferUnit(s.value);
      if (unit === "kg" && s.type !== "warmup") {
        updateSetValue(exIdx, setIdx, String(weightKg));
      }
    });
    toast.success(`Set to ${weightKg} kg — go beat it 💪`);
  };

  // Label of the next set to do after the one at (exIdx, setIdx), for the rest
  // timer's "next up" preview.
  const nextUpLabel = (exIdx: number, setIdx: number): string | null => {
    if (!workout) return null;
    const nextTarget = getNextPendingSessionSet(workout.exercises, {
      exerciseIndex: exIdx,
      setIndex: setIdx,
    });
    if (!nextTarget) return null;
    const exercise = workout.exercises[nextTarget.exerciseIndex];
    const set = exercise?.sets[nextTarget.setIndex];
    if (!exercise || !set) return null;
    const u = set.unit ?? inferUnit(set.value);
    const setTarget =
      u === "bw" ? `${set.reps} reps` : `${set.reps} × ${formatSetValue(set.value, u)}`;
    return `${exercise.name || "Exercise"} · Set ${nextTarget.setIndex + 1}/${exercise.sets.length} · ${setTarget}`;
  };

  // Reorder exercises (drag-and-drop modal). Persisted via the save effect.
  const moveExercise = (from: number, to: number) => {
    setWorkout((prev) => {
      if (!prev) return prev;
      if (
        from === to ||
        from < 0 ||
        to < 0 ||
        from >= prev.exercises.length ||
        to >= prev.exercises.length
      ) {
        return prev;
      }
      const next = [...prev.exercises];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return { ...prev, exercises: arrangeSupersetExercises(next) };
    });
  };

  // Units are per-exercise in the session table: cycle & apply to every set.
  const UNIT_CYCLE: SetUnit[] = ["kg", "bw", "time", "km"];
  const unitLabel = (u: SetUnit) =>
    u === "kg" ? "Kg" : u === "bw" ? "BW" : u === "time" ? "Time" : "Km";

  const cycleExerciseUnit = (exIdx: number) => {
    setWorkout((prev) => {
      if (!prev) return prev;
      const cur = prev.exercises[exIdx]?.sets[0]?.unit ?? "kg";
      const next = UNIT_CYCLE[(UNIT_CYCLE.indexOf(cur) + 1) % UNIT_CYCLE.length];
      return {
        ...prev,
        exercises: prev.exercises.map((ex, i) => {
          if (i !== exIdx) return ex;
          return {
            ...ex,
            sets: ex.sets.map((s, j) => {
              const key = s.id ?? `${exIdx}:${j}`;
              // Stash the current value under the old unit before switching.
              const mem = (unitValueMemory.current[key] ??= {});
              mem[cur] = s.value;
              const value =
                next === "bw" ? "BW" : mem[next] !== undefined ? mem[next]! : "";
              return {
                ...s,
                unit: next,
                value,
                dropStages: s.dropStages?.map((stage, stageIndex) => {
                  const stageUnit = stage.unit ?? cur;
                  const stageKey = stage.id ?? `${key}:drop:${stageIndex}`;
                  const stageMemory = (unitValueMemory.current[stageKey] ??= {});
                  stageMemory[stageUnit] = stage.value;
                  return {
                    ...stage,
                    unit: next,
                    value:
                      next === "bw"
                        ? "BW"
                        : stageMemory[next] !== undefined
                        ? stageMemory[next]!
                        : "",
                  };
                }),
              };
            }),
          };
        }),
      };
    });
  };

  // Per-exercise rest override for the live session. undefined = use the
  // workout default; "0" = off; else seconds. Changed via a dropdown per card.
  const setExerciseRest = (exIdx: number, rest: string | undefined) => {
    setWorkout((prev) =>
      prev
        ? {
            ...prev,
            exercises: prev.exercises.map((ex, i) =>
              i === exIdx ? { ...ex, rest } : ex
            ),
          }
        : prev
    );
  };

  const setExerciseSuperset = (exIdx: number, superset: string | undefined) => {
    setWorkout((prev) => {
      if (!prev) return prev;
      const updated = prev.exercises.map((exercise, index) =>
        index === exIdx ? { ...exercise, superset } : exercise
      );
      return { ...prev, exercises: arrangeSupersetExercises(updated) };
    });
  };

  const addExercise = (name = "", suppliedDetails?: LibraryExercise) => {
    const id = uuidv4();
    const details =
      suppliedDetails ??
      library.find((exercise) => exercise.name.trim().toLowerCase() === name.trim().toLowerCase());
    const unit =
      details?.defaultUnit ??
      getExerciseDefaultUnit(name) ??
      (details && isBodyweightExercise(details) ? "bw" : "kg");
    const movementPattern = details ? getMovementPattern(details) : undefined;
    setWorkout((prev) =>
      prev
        ? {
            ...prev,
            exercises: [
              ...prev.exercises,
              {
                id,
                name,
                movementPattern,
                unilateral: details?.unilateral ?? movementPattern === "lunge",
                sets: [
                  {
                    id: uuidv4(),
                    reps: 1,
                    value: unit === "bw" ? "BW" : "",
                    unit,
                    status: "pending",
                  },
                ],
              },
            ],
          }
        : prev
    );
    // Bring the new exercise into view (and briefly highlight it) so adding one
    // mid-workout keeps you in place instead of leaving it below the fold.
    setHighlightExId(id);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        document
          .querySelector(`[data-exercise-id="${id}"]`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      })
    );
    window.setTimeout(() => setHighlightExId((cur) => (cur === id ? null : cur)), 1800);
  };

  const removeExercise = (exIdx: number) => {
    setWorkout((prev) =>
      prev
        ? { ...prev, exercises: prev.exercises.filter((_, i) => i !== exIdx) }
        : prev
    );
  };

  const requestRemoveExercise = (exIdx: number) => {
    const ex = workout?.exercises[exIdx];
    if (!ex) return;
    const hasData =
      !!ex.name.trim() ||
      ex.sets.some((s) => s.status === "done");
    if (hasData) {
      setConfirmRemoveExIdx(exIdx);
    } else {
      removeExercise(exIdx);
    }
  };

  const addSet = (exIdx: number, copyPrevious: boolean) => {
    setWorkout((prev) =>
      prev
        ? {
            ...prev,
            exercises: prev.exercises.map((ex, i) => {
              if (i !== exIdx) return ex;
              const last = ex.sets[ex.sets.length - 1];
              const nextSet =
                copyPrevious && last
                  ? {
                      id: uuidv4(),
                      reps: last.reps,
                      value: last.value,
                      unit: last.unit ?? "kg",
                      type: last.type,
                      dropStages: last.dropStages?.map((stage) => ({
                        ...stage,
                        id: uuidv4(),
                      })),
                      status: "pending" as SetStatus,
                    }
                  : {
                      id: uuidv4(),
                      reps: 1,
                      value: "",
                      unit: "kg" as const,
                      status: "pending" as SetStatus,
                    };
              return { ...ex, sets: [...ex.sets, nextSet] };
            }),
          }
        : prev
    );
  };

  const removeSet = (exIdx: number, setIdx: number) => {
    setWorkout((prev) =>
      prev
        ? {
            ...prev,
            exercises: prev.exercises.map((ex, i) =>
              i !== exIdx ? ex : { ...ex, sets: ex.sets.filter((_, j) => j !== setIdx) }
            ),
          }
        : prev
    );
  };

  const updateExerciseName = (exIdx: number, name: string) => {
    // Custom exercises carry a default measurement unit — apply it to the sets.
    const unit = getExerciseDefaultUnit(name);
    setWorkout((prev) =>
      prev
        ? {
            ...prev,
            exercises: prev.exercises.map((ex, i) =>
              i !== exIdx
                ? ex
                : {
                    ...ex,
                    name,
                    sets: unit
                      ? ex.sets.map((s) => ({
                          ...s,
                          unit,
                          value: unit === "bw" ? "BW" : s.value === "BW" ? "" : s.value,
                          dropStages: s.dropStages?.map((stage) => ({
                            ...stage,
                            unit,
                            value:
                              unit === "bw" ? "BW" : stage.value === "BW" ? "" : stage.value,
                          })),
                        }))
                      : ex.sets,
                  }
            ),
          }
        : prev
    );
  };

  const applyExerciseReplacement = (
    exerciseIndex: number,
    replacement: LibraryExercise
  ) => {
    const current = workout?.exercises[exerciseIndex];
    if (!current) return;

    const currentUnit = current.sets[0]?.unit ?? inferUnit(current.sets[0]?.value ?? "");
    const nextUnit =
      replacement.defaultUnit ??
      getExerciseDefaultUnit(replacement.name) ??
      (isBodyweightExercise(replacement) ? "bw" : currentUnit === "bw" ? "kg" : currentUnit);
    const movementPattern = getMovementPattern(replacement);

    setWorkout((previous) =>
      previous
        ? {
            ...previous,
            exercises: previous.exercises.map((exercise, index) =>
              index !== exerciseIndex
                ? exercise
                : {
                    ...exercise,
                    name: replacement.name,
                    movementPattern,
                    unilateral: replacement.unilateral ?? movementPattern === "lunge",
                    sets: exercise.sets.map((set) => ({
                      ...set,
                      id: uuidv4(),
                      unit: nextUnit,
                      value: nextUnit === "bw" ? "BW" : "",
                      dropStages: set.dropStages?.map((stage) => ({
                        ...stage,
                        id: uuidv4(),
                        unit: nextUnit,
                        value: nextUnit === "bw" ? "BW" : "",
                      })),
                      status: "pending" as const,
                      rpe: undefined,
                    })),
                  }
            ),
          }
        : previous
    );
    const accordionId = current.id ?? `exercise-${exerciseIndex}`;
    setCollapsedExerciseIds((collapsed) => {
      if (!collapsed.has(accordionId)) return collapsed;
      const next = new Set(collapsed);
      next.delete(accordionId);
      return next;
    });
    toast.success(`Replaced ${current.name} with ${replacement.name}`);
  };

  const handleReplacementSelection = (replacement: LibraryExercise) => {
    if (replaceExerciseIndex === null) return;
    const current = workout?.exercises[replaceExerciseIndex];
    if (!current) return;
    if (current.sets.some((set) => set.status !== "pending")) {
      setPendingReplacement({ exerciseIndex: replaceExerciseIndex, replacement });
      return;
    }
    applyExerciseReplacement(replaceExerciseIndex, replacement);
  };

  const handleComplete = (exIdx: number, setIdx: number, trigger: HTMLButtonElement) => {
    const set = workout?.exercises[exIdx]?.sets[setIdx];
    // A second tap undoes completion without introducing a separate skipped
    // state. Users can delete a set when they do not intend to perform it.
    if (set?.status === "done") {
      markSet(exIdx, setIdx, "pending");
      return;
    }
    if (!set) return;
    const invalidStage = getSetStages(set).find(
      (stage) =>
        !Number.isFinite(stage.reps) ||
        stage.reps < 1 ||
        ((stage.unit ?? inferUnit(stage.value)) !== "bw" && !stage.value.trim())
    );
    if (invalidStage) {
      toast.error("Enter reps and a value for every stage before marking this set done.");
      return;
    }
    const completedTarget = { exerciseIndex: exIdx, setIndex: setIdx };
    const nextTarget = workout
      ? getNextPendingSessionSet(workout.exercises, completedTarget)
      : null;
    const supersetGroup = workout?.exercises[exIdx]?.superset?.trim();
    const isSupersetExercise = Boolean(
      supersetGroup &&
        (workout?.exercises.filter(
          (exercise) => exercise.superset?.trim() === supersetGroup
        ).length ?? 0) > 1
    );
    const continuesSupersetRound = workout
      ? isSameSupersetRound(workout.exercises, completedTarget, nextTarget)
      : false;
    markSet(exIdx, setIdx, "done");
    if (isSupersetExercise && nextTarget) focusSessionSet(nextTarget);

    // Rotate through each exercise in a superset round without resting. Once
    // the round is complete, focus returns to the first pending set and rests.
    if (continuesSupersetRound) {
      const nextName = nextTarget
        ? workout?.exercises[nextTarget.exerciseIndex]?.name
        : undefined;
      toast(nextName ? `Straight into ${nextName} — no rest` : "Straight to the next exercise — no rest");
      return;
    }

    const eff = effectiveRestSeconds(
      workout?.exercises[exIdx]?.rest,
      restSeconds ? String(restSeconds) : ""
    );
    if (!eff) return;
    restReturnFocusRef.current = trigger;
    // Completing a set may leave its number input focused on iOS. Dismiss that
    // keyboard before starting rest, and never restore input focus on close.
    if (document.activeElement instanceof HTMLElement && document.activeElement.matches("input, textarea, [contenteditable=true]")) {
      document.activeElement.blur();
    }
    const label = nextUpLabel(exIdx, setIdx);
    const endsAt = Date.now() + eff * 1000;
    setRestNextLabel(label);
    setCountdown(eff);
    setRestEndsAt(endsAt);
    setRestMinimized(true);
    setResting(true);
    persistRestTimer({ endsAt, nextLabel: label ?? undefined });
    // This runs from a user tap, so play the start sound and unlock the end
    // sound so it can autoplay when the rest timer finishes.
    playAudio(restStartAudioRef.current);
    unlockAudio(restEndAudioRef.current);
  };

  const handleFinish = () => {
    if (!workout) {
      router.push(ROUTES.dashboard);
      return;
    }

    // Total kg lifted this session = reps × weight over completed working sets
    // (warm-ups excluded).
    const volume = workout.exercises.reduce(
      (sum, ex) =>
        sum +
        ex.sets.reduce(
          (s, set) =>
            s +
            (set.status === "done" && set.type !== "warmup"
              ? setTotalVolumeKg(set)
              : 0),
          0
        ),
      0
    );

    // Total reps over completed working sets (warm-ups excluded).
    const totalReps = workout.exercises.reduce(
      (sum, ex) =>
        sum +
        ex.sets.reduce(
          (s, set) =>
            s + (set.status === "done" && set.type !== "warmup" ? setTotalReps(set) : 0),
          0
        ),
      0
    );

    // Elapsed session time.
    const startedMs = new Date(workout.startedAt).getTime();
    const durationSec = Number.isFinite(startedMs)
      ? Math.max(0, Math.round((Date.now() - startedMs) / 1000))
      : undefined;

    // Snapshot of what was performed (for the history detail view).
    const snapshot = workout.exercises.map((ex) => ({
      name: ex.name,
      sets: ex.sets.map((set) => ({
        reps: set.reps,
        value: set.value,
        unit: set.unit,
        status: set.status,
        type: set.type,
        dropStages: set.dropStages?.map(({ reps, value, unit }) => ({ reps, value, unit })),
        rpe: set.rpe,
      })),
    }));

    const completedAt = new Date().toISOString();
    addCompletedWorkout({
      workoutId: workout.workoutId,
      title: workout.title,
      date: completedAt,
      volume,
      totalReps,
      durationSec,
      exercises: snapshot,
      notes: finishNotes.trim() || undefined,
      rpe: finishRpe ?? undefined,
      calories: parseInt(finishCalories, 10) || undefined,
      avgHeartRate: parseInt(finishAvgBpm, 10) || undefined,
      maxHeartRate: parseInt(finishMaxBpm, 10) || undefined,
    });

    let painfulFeedbackCount = 0;
    for (const exercise of workout.exercises) {
      const exerciseId = getExerciseStableIdByName(library, exercise.name);
      const difficulty = exerciseDifficulty[exerciseId];
      if (!difficulty) continue;
      const workingSets = exercise.sets.filter((set) => set.type !== "warmup");
      const completedSets = workingSets.filter((set) => set.status === "done");
      const topWeightKg = completedSets.reduce(
        (top, set) => Math.max(top, setTopWeightKg(set)),
        0
      );
      addPerformanceFeedback({
        workoutId: workout.workoutId,
        exerciseId,
        exerciseName: exercise.name,
        completedAt,
        difficulty,
        completedWorkingSets: completedSets.length,
        plannedWorkingSets: workingSets.length,
        topWeightKg: topWeightKg > 0 ? topWeightKg : undefined,
        completedReps: completedSets.map(setTotalReps),
      });
      if (difficulty === "painful") {
        painfulFeedbackCount += 1;
        setExercisePreference({
          exerciseId,
          exerciseName: exercise.name,
          level: "avoid",
          reason: "discomfort",
        });
      }
    }
    if (painfulFeedbackCount > 0) {
      toast.warning(
        `${painfulFeedbackCount} painful exercise${painfulFeedbackCount === 1 ? " was" : "s were"} excluded from future generated workouts. Stop if an exercise causes pain.`
      );
    }

    // Persist edited reps/values/units back onto the saved workout (strip statuses).
    const workouts = getWorkouts();
    const idx = workouts.findIndex((w) => w.id === workoutId);
    if (idx !== -1) {
      workouts[idx] = {
        ...workouts[idx],
        exercises: workout.exercises.map((ex) => ({
          id: ex.id,
          name: ex.name,
          rest: ex.rest,
          superset: ex.superset,
          movementPattern: ex.movementPattern,
          unilateral: ex.unilateral,
          sets: ex.sets.map((set) => ({
            id: set.id,
            reps: set.reps,
            value: set.value,
            unit: set.unit,
            type: set.type,
            dropStages: set.dropStages?.map((stage) => ({ ...stage })),
          })),
        })),
        updatedAt: new Date().toISOString(),
      };
      saveWorkouts(workouts);
    }

    clearActiveSession();

    // Show a celebratory summary instead of navigating away immediately.
    const setsDone = workout.exercises.reduce(
      (s, ex) => s + ex.sets.filter((x) => x.status === "done").length,
      0
    );
    const prs = [
      ...getLivePersonalRecords(workout, prSnapshotRef.current).values(),
    ].map((record) => record.exerciseName);
    setSummary({ volume: Math.round(volume), totalReps, setsDone, durationSec, prs });
    setShowFinishConfirm(false);
    setShowSummary(true);
  };

  const requestExit = () => {
    // Always confirm once a session is underway — the timer is running even if
    // no sets are checked yet, so leaving silently would lose that progress.
    setShowExitConfirm(true);
  };

  const leaveSession = (deleteSession: boolean) => {
    setShowExitConfirm(false);
    if (deleteSession) clearActiveSession();
    router.push(ROUTES.dashboard);
  };

  const requestFinish = () => {
    // Block finishing while an exercise is incomplete (no name, or a set with no value).
    const incomplete = workout?.exercises.some((ex) => {
      if (!ex.name.trim()) return true;
      return ex.sets.some((set) =>
        getSetStages(set).some(
          (stage) =>
            !Number.isFinite(stage.reps) ||
            stage.reps < 1 ||
            ((stage.unit ?? inferUnit(stage.value)) !== "bw" && !stage.value.trim())
        )
      );
    });
    if (incomplete) {
      toast.error("Finish incomplete exercise", {
        description: "Name every exercise and fill in each set — or remove the empty one.",
      });
      return;
    }
    // Always open the finish dialog so notes / RPE can be logged.
    setShowFinishConfirm(true);
  };

  if (loaded && !workout) {
    return (
      <div className="mt-20 flex h-full flex-col items-center justify-center gap-5 p-6 text-center">
        <h1 className="text-2xl font-semibold">{honkFont("No Workout Found")}</h1>
        <p className="mt-4 text-muted-foreground">
          Please go back and select a workout to start.
        </p>
        <Button onClick={() => router.push(ROUTES.dashboard)} className="mt-6">
          Go Back Home
        </Button>
      </div>
    );
  }

  if (!workout) return null;

  return (
    <PageContainer hasBottomBar className={resting ? "pb-[calc(11rem+env(safe-area-inset-bottom))]" : "pb-[calc(7rem+env(safe-area-inset-bottom))]"}>
      <div className="mb-3 flex items-center justify-between">
        <Button variant="ghost" size="sm" className="gap-1 px-2" onClick={requestExit}>
          <ArrowLeft className="size-4" />
          Go Back
        </Button>
        {workout.exercises.length > 1 && (
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => setReorderOpen(true)}
          >
            <ArrowUpDown className="size-4" />
            Reorder
          </Button>
        )}
      </div>

      <h1 className="break-words text-center text-4xl font-bold">
        {honkFont(workout.title)}
      </h1>

      {/* Progress (sticky so it stays visible while scrolling exercises) */}
      <div className="sticky top-0 z-30 -mx-4 mt-4 border-b border-border/60 bg-background/90 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/75">
        <div className="mb-1.5 flex items-center justify-between text-sm text-muted-foreground">
          <span className="tabular-nums">
            ⏱ {formatClock(elapsedSec)}
            <span className="text-muted-foreground/70">
              {" "}
              / {formatEstimate(targetSec)}
              {typicalSec != null && " (your avg)"}
            </span>
          </span>
          <span>
            {progress.done} / {progress.total} sets
          </span>
        </div>
        <Progress value={progress.percent} aria-label="Workout progress" />
      </div>

      {muscleHighlightData && (
        <Accordion
          type="single"
          collapsible
          defaultValue="muscles"
          className="mt-4 rounded-lg border px-4"
        >
          <AccordionItem value="muscles" className="border-b-0">
            <AccordionTrigger className="hover:no-underline">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <Flame className="size-4 text-orange-500" />
                Muscles worked
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <MuscleMapView highlights={muscleHighlightData} gender={gender} />
              <p className="mt-1 text-center text-xs text-muted-foreground">
                Lights up as you complete sets — primary muscles solid, secondary paler.
              </p>
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      )}

      <div className="mt-6 space-y-4">
        {workout.exercises.map((exercise, exIdx) => {
          const exerciseAccordionId = exercise.id ?? `exercise-${exIdx}`;
          const stableExerciseId = getExerciseStableIdByName(library, exercise.name);
          const handledSetCount = exercise.sets.filter(
            (set) => set.status !== "pending"
          ).length;
          const exerciseComplete =
            exercise.sets.length > 0 && handledSetCount === exercise.sets.length;
          const exerciseCollapsed = collapsedExerciseIds.has(exerciseAccordionId);
          const group = exercise.superset;
          const prevGroup = exIdx > 0 ? workout.exercises[exIdx - 1]?.superset : undefined;
          const nextGroup = workout.exercises[exIdx + 1]?.superset;
          const inGroup = !!group && (group === prevGroup || group === nextGroup);
          const isGroupStart = inGroup && group !== prevGroup;
          const isCurrentExercise = exIdx === currentExercise.index;
          const currentGroup =
            currentExercise.index >= 0
              ? workout.exercises[currentExercise.index]?.superset?.trim()
              : undefined;
          const isActiveSupersetMember = Boolean(
            currentGroup &&
              inGroup &&
              exercise.superset?.trim() === currentGroup
          );
          return (
            <div
              key={exercise.id ?? exIdx}
              data-exercise-id={exercise.id}
              className={cn(inGroup && "rounded-l-lg border-l-2 border-primary/60 pl-2")}
            >
              {isGroupStart && (
                <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-primary">
                  <ListChecks className="size-3.5" />
                  Superset {group} · no rest between these
                </div>
              )}
              <Accordion
                type="single"
                collapsible
                value={exerciseCollapsed ? "" : "details"}
                onValueChange={(value) =>
                  setCollapsedExerciseIds((current) => {
                    const next = new Set(current);
                    if (value) next.delete(exerciseAccordionId);
                    else next.add(exerciseAccordionId);
                    return next;
                  })
                }
                className={cn(
                  "rounded-xl border bg-card text-card-foreground shadow-sm",
                  (isCurrentExercise || isActiveSupersetMember) &&
                    "border-violet-700 bg-violet-500/[0.04] dark:border-violet-400",
                  isCurrentExercise &&
                    "ring-2 ring-violet-700/25 dark:ring-violet-400/25",
                  exercise.id === highlightExId &&
                    "ring-2 ring-primary ring-offset-2 transition-shadow"
                )}
                aria-current={isCurrentExercise ? "step" : undefined}
              >
                <AccordionItem value="details" className="border-b-0">
                  <AccordionTrigger
                    className="min-w-0 gap-2 overflow-hidden py-3 pl-4 pr-2 hover:no-underline"
                    action={
                      <span className="flex shrink-0 items-center gap-1 pr-2">
                        {isCurrentExercise ? (
                          <Badge
                            variant="outline"
                            className="min-h-8 shrink-0 border-violet-700/40 bg-violet-700/10 px-2 text-violet-800 dark:border-violet-400/40 dark:text-violet-300"
                          >
                            Current
                          </Badge>
                        ) : isActiveSupersetMember ? (
                          <Badge
                            variant="outline"
                            className="min-h-8 shrink-0 border-violet-700/30 bg-violet-700/5 px-2 text-violet-800 dark:border-violet-400/30 dark:text-violet-300"
                          >
                            Superset
                          </Badge>
                        ) : !exerciseComplete ? (
                          <Badge
                            asChild
                            variant="outline"
                            className="min-h-8 cursor-pointer border-primary/40 bg-primary/5 px-2 text-primary hover:bg-primary/10"
                          >
                            <button type="button" onClick={() => makeExerciseCurrent(exIdx)}>
                              Make current
                            </button>
                          </Badge>
                        ) : null}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          className="shrink-0 self-center text-muted-foreground hover:text-destructive"
                          aria-label={`Remove ${exercise.name || `exercise ${exIdx + 1}`}`}
                          onClick={() => requestRemoveExercise(exIdx)}
                        >
                          <X className="size-4" />
                        </Button>
                      </span>
                    }
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                      <span className="min-w-0 flex-1 text-left">
                        <span className="block truncate text-base font-semibold">
                          {exercise.name || `Exercise ${exIdx + 1}`}
                        </span>
                        <span className="block text-xs font-normal text-muted-foreground">
                          {handledSetCount}/{exercise.sets.length} sets
                        </span>
                      </span>
                      {exerciseComplete && (
                        <Badge className="shrink-0 bg-lime-600 px-1.5 text-white hover:bg-lime-600 sm:px-2.5">
                          Complete
                        </Badge>
                      )}
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="border-t pb-0">
                <CardContent className="space-y-3 p-4">
                  <div className="min-w-0">
                      <ExerciseCombobox
                        value={exercise.name}
                        onChange={(value) => updateExerciseName(exIdx, value)}
                        placeholder="Search for an exercise..."
                        recommendForName={
                          exercise.name ||
                          workout.exercises
                            .slice(0, exIdx)
                            .reverse()
                            .find((e) => e.name)?.name ||
                          ""
                        }
                      />
                  </div>
              <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => openInfoModal(exercise.name)}
                >
                  <Info className="size-4 text-primary" />
                  How to
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setReplaceExerciseIndex(exIdx)}
                >
                  <RefreshCw className="size-4 text-primary" />
                  Replace
                </Button>
                <ExercisePreferenceControl
                  exerciseId={stableExerciseId}
                  exerciseName={exercise.name}
                />
                <ExerciseNotesDialog
                  key={stableExerciseId}
                  exerciseId={stableExerciseId}
                  exerciseName={exercise.name}
                  hasNote={exerciseNotes.some((note) =>
                    note.exerciseId === stableExerciseId && Boolean(note.text)
                  )}
                  onSaved={(note) => setExerciseNotes((current) => [
                    ...current.filter((entry) => entry.exerciseId !== note.exerciseId), note,
                  ])}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t pt-2">
                <Select
                  value={exercise.rest === undefined || exercise.rest === "" ? "default" : exercise.rest}
                  onValueChange={(v) =>
                    setExerciseRest(exIdx, v === "default" ? undefined : v)
                  }
                >
                  <SelectTrigger
                    size="sm"
                    className="w-auto gap-1.5"
                    aria-label="Rest timer for this exercise"
                  >
                    <Timer className="size-4 text-primary" />
                    <SelectValue>{restTriggerLabel(exercise.rest, restSeconds)}</SelectValue>
                  </SelectTrigger>
                  <SelectContent className="max-h-72">
                    {EXERCISE_REST_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={exercise.superset || "none"}
                  onValueChange={(v) =>
                    setExerciseSuperset(exIdx, v === "none" ? undefined : v)
                  }
                >
                  <SelectTrigger
                    size="sm"
                    className="w-auto gap-1.5"
                    aria-label="Superset group"
                  >
                    <Layers className="size-4 text-primary" />
                    <SelectValue>
                      {exercise.superset ? `Superset ${exercise.superset}` : "Superset"}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No superset</SelectItem>
                    {["A", "B", "C", "D", "E", "F"].map((g) => (
                      <SelectItem key={g} value={g}>
                        Superset {g}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              </div>

              {exercise.name.trim() && (
                <ExerciseStatsLine
                  name={exercise.name}
                  history={history}
                  onApply={(w) => applySuggestedWeight(exIdx, w)}
                />
              )}

              {(() => {
                const exUnit =
                  exercise.sets[0]?.unit ?? inferUnit(exercise.sets[0]?.value ?? "");
                const lastSets = lastSetsByName[normalizeExName(exercise.name)] ?? [];
                return (
                  <div className="space-y-2">
                    {exercise.sets.map((set, setIdx) => {
                      const rowStyle =
                        set.status === "done"
                          ? "border-lime-400/60 bg-lime-50 dark:bg-lime-500/10"
                          : "";
                      const lastRef = lastSets[setIdx];
                      const setKey = `${exIdx}-${setIdx}`;
                      const curType = set.type ?? "working";
                      return (
                        <div
                          key={set.id ?? setIdx}
                          data-session-set={`${exIdx}-${setIdx}`}
                          className={cn("rounded-lg border p-2.5", rowStyle)}
                        >
                          {/* Header: tappable set-type chip + delete */}
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <Popover
                              open={typeMenuFor === setKey}
                              onOpenChange={(o) => setTypeMenuFor(o ? setKey : null)}
                            >
                              <PopoverTrigger asChild>
                                <button
                                  type="button"
                                  className="inline-flex items-center gap-1 rounded-md border bg-muted/40 px-2.5 py-1 text-xs font-medium hover:bg-accent"
                                  aria-label={`Set ${setIdx + 1} type — tap to change`}
                                >
                                  Set {setIdx + 1}
                                  {setTypeShort(set.type) && (
                                    <span className="uppercase text-amber-600">
                                      · {setTypeShort(set.type)}
                                    </span>
                                  )}
                                  <ChevronsUpDown className="size-3 opacity-60" />
                                </button>
                              </PopoverTrigger>
                              <PopoverContent align="start" className="w-40 p-1">
                                <p className="px-2 py-1 text-xs text-muted-foreground">Set type</p>
                                {SET_TYPES.map((t) => (
                                  <button
                                    key={t.value}
                                    type="button"
                                    onClick={() => {
                                      updateSetType(exIdx, setIdx, t.value);
                                      setTypeMenuFor(null);
                                    }}
                                    className={cn(
                                      "flex w-full items-center justify-between rounded px-2 py-1.5 text-sm hover:bg-accent",
                                      curType === t.value && "font-medium text-primary"
                                    )}
                                  >
                                    {t.label}
                                    {curType === t.value && <Check className="size-4" />}
                                  </button>
                                ))}
                              </PopoverContent>
                            </Popover>
                            {exercise.sets.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeSet(exIdx, setIdx)}
                                className="flex size-7 items-center justify-center rounded text-muted-foreground hover:text-destructive"
                                aria-label={`Delete set ${setIdx + 1}`}
                              >
                                <X className="size-4" />
                              </button>
                            )}
                          </div>

                          {/* Reps + value steppers + Done */}
                          <div className="flex items-start gap-2">
                            {/* Reps */}
                            <div className="min-w-0 flex-1">
                              <span className="mb-1 block text-center text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                                Reps
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => stepReps(exIdx, setIdx, -1)}
                                  className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted/40 text-muted-foreground hover:bg-accent active:scale-95"
                                  aria-label="Decrease reps"
                                >
                                  <Minus className="size-4" />
                                </button>
                                <Input
                                  type="number"
                                  inputMode="numeric"
                                  min={1}
                                  value={set.reps}
                                  onChange={(e) =>
                                    updateSetReps(exIdx, setIdx, parseInt(e.target.value) || 0)
                                  }
                                  className="h-9 w-full min-w-0 px-0.5 text-center"
                                  aria-label={`Reps for set ${setIdx + 1}`}
                                  onFocus={(event) => event.currentTarget.select()}
                                  onClick={(event) => event.currentTarget.select()}
                                />
                                <button
                                  type="button"
                                  onClick={() => stepReps(exIdx, setIdx, 1)}
                                  className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted/40 text-muted-foreground hover:bg-accent active:scale-95"
                                  aria-label="Increase reps"
                                >
                                  <Plus className="size-4" />
                                </button>
                              </div>
                              {lastRef && exUnit !== "time" && (
                                <SetDelta current={set.reps} last={lastRef.reps} />
                              )}
                            </div>

                            {/* Value */}
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => cycleExerciseUnit(exIdx)}
                                className="mx-auto mb-1 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground hover:text-foreground"
                                aria-label="Change unit"
                              >
                                {unitLabel(exUnit)}
                                <ChevronsUpDown className="size-3 opacity-60" />
                              </button>
                              {exUnit === "bw" ? (
                                <div className="flex h-9 items-center justify-center font-medium text-muted-foreground">
                                  BW
                                </div>
                              ) : exUnit === "time" ? (
                                <Input
                                  type="text"
                                  value={set.value}
                                  onChange={(e) => updateSetValue(exIdx, setIdx, e.target.value)}
                                  className="h-9 w-full text-center"
                                  placeholder={lastRef?.value || unitPlaceholder(exUnit)}
                                  aria-label="Value"
                                  onFocus={(event) => event.currentTarget.select()}
                                  onClick={(event) => event.currentTarget.select()}
                                />
                              ) : (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      stepValue(exIdx, setIdx, exUnit === "km" ? -0.5 : -2.5)
                                    }
                                    className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted/40 text-muted-foreground hover:bg-accent active:scale-95"
                                    aria-label="Decrease value"
                                  >
                                    <Minus className="size-4" />
                                  </button>
                                  <NumberInput
                                    decimal
                                    value={set.value}
                                    onChange={(e) => updateSetValue(exIdx, setIdx, e.target.value)}
                                    className="h-9 w-full min-w-0 px-0.5 text-center"
                                  placeholder={lastRef?.value || unitPlaceholder(exUnit)}
                                  aria-label="Value"
                                  onFocus={(event) => event.currentTarget.select()}
                                  onClick={(event) => event.currentTarget.select()}
                                />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      stepValue(exIdx, setIdx, exUnit === "km" ? 0.5 : 2.5)
                                    }
                                    className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted/40 text-muted-foreground hover:bg-accent active:scale-95"
                                    aria-label="Increase value"
                                  >
                                    <Plus className="size-4" />
                                  </button>
                                </div>
                              )}
                              {lastRef &&
                                exUnit !== "bw" &&
                                lastRef.value &&
                                lastRef.value !== "BW" && (
                                  <SetDelta
                                    current={set.value}
                                    last={lastRef.value}
                                    suffix={exUnit === "km" ? " km" : ""}
                                  />
                                )}
                            </div>

                            {/* Done */}
                            <div className="shrink-0">
                              <span className="mb-1 block text-[10px] leading-none" aria-hidden>
                                &nbsp;
                              </span>
                              <Button
                                variant={
                                  set.status === "done"
                                    ? "default"
                                    : "outline"
                                }
                                size="icon"
                                className="size-11"
                                onClick={(event) => handleComplete(exIdx, setIdx, event.currentTarget)}
                                aria-label={
                                  set.status === "done"
                                    ? "Set done — tap to undo"
                                    : "Mark set done"
                                }
                              >
                                <Check className="size-5" />
                              </Button>
                            </div>
                          </div>

                          {curType === "drop" && (
                            <div className="mt-3 space-y-2 border-t border-dashed pt-3">
                              <div>
                                <p className="text-xs font-semibold">Drop stages</p>
                                <p className="text-[11px] text-muted-foreground">
                                  Continue immediately at a lower load. The full chain counts as one
                                  set.
                                </p>
                              </div>

                              {set.dropStages?.map((stage, stageIdx) => {
                                const stageUnit = stage.unit ?? exUnit;
                                return (
                                  <div
                                    key={stage.id ?? stageIdx}
                                    className="flex items-start gap-2 rounded-md bg-amber-500/10 p-2"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <span className="mb-1 block text-center text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                                        Reps
                                      </span>
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            stepDropStageReps(exIdx, setIdx, stageIdx, -1)
                                          }
                                          className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted/40 text-muted-foreground hover:bg-accent active:scale-95"
                                          aria-label={`Decrease reps for drop stage ${stageIdx + 2}`}
                                        >
                                          <Minus className="size-4" />
                                        </button>
                                        <NumberInput
                                          value={String(stage.reps)}
                                          onChange={(event) =>
                                            updateDropStage(exIdx, setIdx, stageIdx, (current) => ({
                                              ...current,
                                              reps: Number.parseInt(event.target.value, 10) || 0,
                                            }))
                                          }
                                          className="h-9 w-full min-w-0 px-0.5 text-center"
                                          aria-label={`Reps for set ${setIdx + 1}, drop stage ${stageIdx + 2}`}
                                          onFocus={(event) => event.currentTarget.select()}
                                          onClick={(event) => event.currentTarget.select()}
                                        />
                                        <button
                                          type="button"
                                          onClick={() =>
                                            stepDropStageReps(exIdx, setIdx, stageIdx, 1)
                                          }
                                          className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted/40 text-muted-foreground hover:bg-accent active:scale-95"
                                          aria-label={`Increase reps for drop stage ${stageIdx + 2}`}
                                        >
                                          <Plus className="size-4" />
                                        </button>
                                      </div>
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <span className="mb-1 block text-center text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                                        {unitLabel(stageUnit)}
                                      </span>
                                      {stageUnit === "bw" ? (
                                        <span className="flex h-9 items-center justify-center font-medium text-muted-foreground">
                                          BW
                                        </span>
                                      ) : stageUnit === "time" ? (
                                        <Input
                                          value={stage.value}
                                          onChange={(event) =>
                                            updateDropStage(exIdx, setIdx, stageIdx, (current) => ({
                                              ...current,
                                              value: event.target.value,
                                            }))
                                          }
                                          className="h-9 min-w-0 text-center"
                                          placeholder={unitPlaceholder(stageUnit)}
                                          aria-label={`Value for set ${setIdx + 1}, drop stage ${stageIdx + 2}`}
                                          onFocus={(event) => event.currentTarget.select()}
                                          onClick={(event) => event.currentTarget.select()}
                                        />
                                      ) : (
                                        <div className="flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              stepDropStageValue(
                                                exIdx,
                                                setIdx,
                                                stageIdx,
                                                stageUnit === "km" ? -0.5 : -2.5
                                              )
                                            }
                                            className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted/40 text-muted-foreground hover:bg-accent active:scale-95"
                                            aria-label={`Decrease value for drop stage ${stageIdx + 2}`}
                                          >
                                            <Minus className="size-4" />
                                          </button>
                                          <NumberInput
                                            decimal
                                            value={stage.value}
                                            onChange={(event) =>
                                              updateDropStage(exIdx, setIdx, stageIdx, (current) => ({
                                                ...current,
                                                value: event.target.value,
                                              }))
                                            }
                                            className="h-9 w-full min-w-0 px-0.5 text-center"
                                            placeholder={unitPlaceholder(stageUnit)}
                                            aria-label={`Value for set ${setIdx + 1}, drop stage ${stageIdx + 2}`}
                                            onFocus={(event) => event.currentTarget.select()}
                                            onClick={(event) => event.currentTarget.select()}
                                          />
                                          <button
                                            type="button"
                                            onClick={() =>
                                              stepDropStageValue(
                                                exIdx,
                                                setIdx,
                                                stageIdx,
                                                stageUnit === "km" ? 0.5 : 2.5
                                              )
                                            }
                                            className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted/40 text-muted-foreground hover:bg-accent active:scale-95"
                                            aria-label={`Increase value for drop stage ${stageIdx + 2}`}
                                          >
                                            <Plus className="size-4" />
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                    <div className="shrink-0">
                                      <span className="mb-1 block text-[10px] leading-none" aria-hidden>
                                        &nbsp;
                                      </span>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="size-9 text-muted-foreground hover:text-destructive"
                                        onClick={() => removeDropStage(exIdx, setIdx, stageIdx)}
                                        aria-label={`Remove drop stage ${stageIdx + 2} from set ${setIdx + 1}`}
                                      >
                                        <X className="size-4" />
                                      </Button>
                                    </div>
                                  </div>
                                );
                              })}

                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="w-full gap-1 border-dashed"
                                onClick={() => addDropStage(exIdx, setIdx)}
                              >
                                <Plus className="size-4" />
                                Add drop
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              <Button
                variant="outline"
                onClick={() => setAddSetFor(exIdx)}
                className="w-full gap-1 border-dashed"
              >
                <Plus className="size-4" />
                Add Set
              </Button>
                </CardContent>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          variant="outline"
          onClick={() => addExercise()}
          className="flex-1 gap-2 border-dashed"
        >
          <Plus className="size-4" />
          Add Exercise
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => setShowAddByMuscle(true)}
          className="flex-1 gap-2 border-dashed"
        >
          <Target className="size-4" />
          Add by muscle
        </Button>
      </div>

      <AddExerciseByMuscleDialog
        open={showAddByMuscle}
        onOpenChange={setShowAddByMuscle}
        onPick={(name) => addExercise(name)}
      />

      <ReplaceExerciseDialog
        open={replaceExerciseIndex !== null}
        onOpenChange={(open) => {
          if (!open) setReplaceExerciseIndex(null);
        }}
        exerciseName={
          replaceExerciseIndex === null
            ? ""
            : workout.exercises[replaceExerciseIndex]?.name ?? ""
        }
        excludedNames={workout.exercises
          .filter((_exercise, index) => index !== replaceExerciseIndex)
          .map((exercise) => exercise.name)}
        onReplace={handleReplacementSelection}
      />

      <Dialog
        open={pendingReplacement !== null}
        onOpenChange={(open) => {
          if (!open) setPendingReplacement(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader className="text-left">
            <DialogTitle>Keep your completed sets?</DialogTitle>
            <DialogDescription>
              {pendingReplacement
                ? `You already logged sets for “${
                    workout.exercises[pendingReplacement.exerciseIndex]?.name ?? "this exercise"
                  }”. Replacing it will permanently reset that set progress.`
                : "Choose how to add this exercise."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Button
              onClick={() => {
                if (!pendingReplacement) return;
                addExercise(
                  pendingReplacement.replacement.name,
                  pendingReplacement.replacement
                );
                toast.success(
                  `Added ${pendingReplacement.replacement.name} as a new exercise`
                );
                setPendingReplacement(null);
              }}
            >
              Keep sets &amp; add as new
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (!pendingReplacement) return;
                applyExerciseReplacement(
                  pendingReplacement.exerciseIndex,
                  pendingReplacement.replacement
                );
                setPendingReplacement(null);
              }}
            >
              Replace &amp; reset set progress
            </Button>
            <Button variant="ghost" onClick={() => setPendingReplacement(null)}>
              Cancel
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ExerciseInfoDialog
        exerciseName={selectedExercise}
        open={showInfoModal}
        onOpenChange={setShowInfoModal}
        allowVideoEdit
        onVideoSaved={() => {
          void loadExerciseLibrary().then(setLibrary);
        }}
      />

      {/* Rest Timer — full dialog (minimizes to a pill instead of closing) */}
      <Dialog
        open={resting && !restMinimized}
        onOpenChange={(open) => {
          // Tapping outside / X minimizes to the pill; the countdown keeps going.
          if (!open) setRestMinimized(true);
        }}
      >
        <DialogContent
          viewportAware
          data-rest-timer-dialog
          className="max-h-[calc(100dvh-1rem)] w-[min(24rem,calc(100vw-1.5rem))] max-w-none gap-4 overflow-y-auto overscroll-contain p-4 text-center landscape:gap-2 landscape:py-3 sm:max-w-none sm:p-5"
          onInteractOutside={() => setRestMinimized(true)}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            restHeadingRef.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const returnFocus = restPillRef.current ?? restReturnFocusRef.current;
            if (returnFocus?.isConnected) {
              returnFocus.focus({ preventScroll: true });
            }
            // Superset focus changes wait until the modal and its scroll lock
            // have gone away instead of scrolling the document underneath it.
            scrollToPendingSessionSet();
          }}
        >
          <DialogDescription className="sr-only">Rest timer countdown</DialogDescription>
          <DialogTitle ref={restHeadingRef} tabIndex={-1} className="text-2xl font-bold outline-none landscape:text-xl">{honkFont("Rest Time")}</DialogTitle>
          <div className="font-mono text-6xl font-bold text-primary tabular-nums landscape:text-4xl">
            {countdown}s
          </div>
          {restNextLabel && (
            <div className="rounded-lg border bg-muted/40 px-3 py-2 text-sm">
              <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Next up
              </span>
              <p className="mt-0.5 break-words font-medium">{restNextLabel}</p>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 landscape:grid-cols-4">
            <Button
              variant="outline"
              size="lg"
              className="flex-1"
              onClick={() => adjustRest(-10)}
            >
              −10s
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="flex-1"
              onClick={() => adjustRest(10)}
            >
              +10s
            </Button>
            <Button variant="outline" className="flex-1" onClick={() => setRestMinimized(true)}>
              Minimize
            </Button>
            <Button variant="ghost" className="flex-1" onClick={stopRest}>
              Skip Rest
            </Button>
          </div>
          <div className="flex flex-col items-center gap-1.5 landscape:flex-row landscape:flex-wrap landscape:justify-center landscape:gap-4">
            <button
              type="button"
              onClick={() => {
                const next = !restSound;
                setRestSound(next);
                updateSettings({ restSound: next });
              }}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              aria-pressed={restSound}
            >
              {restSound ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />}
              Sound when rest ends: {restSound ? "On" : "Off"}
            </button>
            {vibrationSupported ? (
              <button
                type="button"
                onClick={() => {
                  const next = !restVibration;
                  setRestVibration(next);
                  updateSettings({ restVibration: next });
                }}
                className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                aria-pressed={restVibration}
              >
                {restVibration ? <Vibrate className="size-3.5" /> : <VibrateOff className="size-3.5" />}
                Vibrate when rest ends: {restVibration ? "On" : "Off"}
              </button>
            ) : (
              <p className="flex items-center gap-1.5 text-center text-xs text-muted-foreground">
                <VibrateOff className="size-3.5 shrink-0" />
                Vibration isn&apos;t supported on this device.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Minimized rest timer — floating pill that keeps counting down */}
      {resting && restMinimized && (
        <ViewportAnchor bottom="calc(5rem + env(safe-area-inset-bottom))" className="pointer-events-none z-40 flex justify-center px-4" data-rest-timer-pill>
          <div className="pointer-events-auto flex items-center gap-1 rounded-full border bg-background/95 py-1 pl-2 pr-1 shadow-lg backdrop-blur">
            <Button
              ref={restPillRef}
              variant="ghost"
              onClick={() => setRestMinimized(false)}
              className="h-11 gap-2 rounded-full px-3"
              aria-label="Open rest timer"
              aria-describedby="rest-pill-countdown"
              aria-haspopup="dialog"
            >
              <Timer className="size-4 text-primary" />
              <span id="rest-pill-countdown" className="font-mono tabular-nums text-primary">Rest {countdown}s</span>
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-11 rounded-full text-muted-foreground hover:text-destructive"
              onClick={stopRest}
              aria-label="Skip rest"
            >
              <X className="size-4" />
            </Button>
          </div>
        </ViewportAnchor>
      )}

      <Dialog open={confirmRemoveExIdx !== null} onOpenChange={(o) => !o && setConfirmRemoveExIdx(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader className="text-left">
            <DialogTitle>Remove this exercise?</DialogTitle>
            <DialogDescription>
              {confirmRemoveExIdx !== null && workout?.exercises[confirmRemoveExIdx]?.name
                ? `"${workout.exercises[confirmRemoveExIdx].name}" and its sets will be removed from this session.`
                : "This exercise and its sets will be removed from this session."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Button variant="outline" onClick={() => setConfirmRemoveExIdx(null)}>
              Keep it
            </Button>
            <Button
              variant="ghost"
              className="text-destructive hover:text-destructive"
              onClick={() => {
                if (confirmRemoveExIdx !== null) removeExercise(confirmRemoveExIdx);
                setConfirmRemoveExIdx(null);
              }}
            >
              Remove exercise
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showExitConfirm} onOpenChange={setShowExitConfirm}>
        <DialogContent className="max-w-sm">
          <DialogHeader className="text-left">
            <DialogTitle>Leave this workout?</DialogTitle>
            <DialogDescription>
              You can keep it in progress and resume later, or discard it.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Button onClick={() => setShowExitConfirm(false)}>Keep going</Button>
            <Button variant="outline" onClick={() => leaveSession(false)}>
              Leave &amp; keep for later
            </Button>
            <Button
              variant="ghost"
              className="text-destructive hover:text-destructive"
              onClick={() => leaveSession(true)}
            >
              Leave &amp; delete session
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ReorderExercisesDialog
        open={reorderOpen}
        onOpenChange={setReorderOpen}
        items={workout.exercises.map((ex, i) => ({
          id: ex.id ?? String(i),
          title: ex.name?.trim() || `Exercise ${i + 1}`,
        }))}
        onMove={moveExercise}
      />

      {/* Add set — copy previous or start fresh */}
      <Dialog
        open={addSetFor !== null}
        onOpenChange={(open) => {
          if (!open) setAddSetFor(null);
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader className="text-left">
            <DialogTitle>Add a set</DialogTitle>
            <DialogDescription>
              Reuse the previous set&apos;s values, or start a fresh empty set?
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Button
              onClick={() => {
                if (addSetFor !== null) addSet(addSetFor, true);
                setAddSetFor(null);
              }}
            >
              Copy previous set
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                if (addSetFor !== null) addSet(addSetFor, false);
                setAddSetFor(null);
              }}
            >
              New empty set
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Finish dialog — log session notes + RPE (and warn on unfinished sets) */}
      <Dialog open={showFinishConfirm} onOpenChange={setShowFinishConfirm}>
        <DialogContent className="max-h-[92vh] max-w-sm overflow-y-auto">
          <DialogHeader className="text-left">
            <DialogTitle>Finish workout?</DialogTitle>
            <DialogDescription>
              {progress.total - progress.done > 0
                ? `You still have ${progress.total - progress.done} set${
                    progress.total - progress.done === 1 ? "" : "s"
                  } left. Log it anyway?`
                : "Nice work! Add a note or how it felt (optional)."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <Accordion type="single" collapsible className="rounded-lg border px-3">
              <AccordionItem value="exercise-difficulty" className="border-b-0">
                <AccordionTrigger className="py-3 hover:no-underline">
                  <span className="text-left">
                    <span className="block text-sm font-medium">Exercise difficulty (optional)</span>
                    <span className="block text-xs font-normal text-muted-foreground">
                      {Object.values(exerciseDifficulty).filter(Boolean).length > 0
                        ? `${Object.values(exerciseDifficulty).filter(Boolean).length} rated`
                        : "Rate individual exercises"}
                    </span>
                  </span>
                </AccordionTrigger>
                <AccordionContent className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    This adjusts future load suggestions. Painful exercises will be avoided.
                  </p>
                  {workout.exercises.map((exercise) => {
                    const exerciseId = getExerciseStableIdByName(library, exercise.name);
                    return (
                      <div
                        key={exercise.id ?? exerciseId}
                        className="space-y-1.5 rounded-lg border p-2.5"
                      >
                        <p className="truncate text-sm font-medium">{exercise.name}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {EXERCISE_DIFFICULTIES.map((option) => (
                            <Button
                              key={option.value}
                              type="button"
                              size="xs"
                              variant={
                                exerciseDifficulty[exerciseId] === option.value
                                  ? option.value === "painful"
                                    ? "destructive"
                                    : "default"
                                  : "outline"
                              }
                              aria-pressed={exerciseDifficulty[exerciseId] === option.value}
                              onClick={() =>
                                setExerciseDifficulty((current) => ({
                                  ...current,
                                  [exerciseId]:
                                    current[exerciseId] === option.value ? undefined : option.value,
                                }))
                              }
                            >
                              {option.label}
                            </Button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </AccordionContent>
              </AccordionItem>
            </Accordion>

            <div className="space-y-1.5">
              <span className="text-sm font-medium">How did it feel? (RPE)</span>
              <div className="flex flex-wrap gap-1.5">
                {[6, 7, 8, 9, 10].map((n) => (
                  <Button
                    key={n}
                    type="button"
                    size="sm"
                    variant={finishRpe === n ? "default" : "outline"}
                    className="w-10"
                    onClick={() => setFinishRpe((cur) => (cur === n ? null : n))}
                  >
                    {n}
                  </Button>
                ))}
              </div>
            </div>
            <Textarea
              value={finishNotes}
              onChange={(e) => setFinishNotes(e.target.value)}
              placeholder="Notes — e.g. felt heavy, left knee tight…"
              rows={3}
              maxLength={500}
            />

            <div className="space-y-1.5">
              <span className="text-sm font-medium">From your watch (optional)</span>
              <div className="grid grid-cols-3 gap-2">
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={finishCalories}
                  onChange={(e) => setFinishCalories(e.target.value)}
                  placeholder="kcal"
                  aria-label="Calories burned"
                />
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={finishAvgBpm}
                  onChange={(e) => setFinishAvgBpm(e.target.value)}
                  placeholder="avg bpm"
                  aria-label="Average heart rate"
                />
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={finishMaxBpm}
                  onChange={(e) => setFinishMaxBpm(e.target.value)}
                  placeholder="max bpm"
                  aria-label="Max heart rate"
                />
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setShowFinishConfirm(false)}>
              Keep going
            </Button>
            <Button
              className="flex-1"
              onClick={() => {
                setShowFinishConfirm(false);
                handleFinish();
              }}
            >
              Finish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Workout summary — celebratory recap */}
      <Dialog
        open={showSummary}
        onOpenChange={(open) => {
          if (!open) {
            setShowSummary(false);
            router.push(ROUTES.dashboard);
          }
        }}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto text-center sm:max-w-md">
          <DialogHeader className="text-center sm:text-center">
            <DialogTitle className="text-2xl">
              {honkFont("Workout complete!")} 🎉
            </DialogTitle>
            <DialogDescription>Nice work — here&apos;s how it went.</DialogDescription>
          </DialogHeader>

          {summary && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border p-3">
                  <div className="text-2xl font-bold tabular-nums">
                    {summary.durationSec != null ? formatClock(summary.durationSec) : "—"}
                  </div>
                  <div className="text-xs text-muted-foreground">Time</div>
                </div>
                <div className="rounded-lg border p-3">
                  <div className="text-2xl font-bold tabular-nums">{summary.setsDone}</div>
                  <div className="text-xs text-muted-foreground">Sets done</div>
                </div>
                <div className="rounded-lg border p-3">
                  <div className="text-2xl font-bold tabular-nums">
                    {summary.volume.toLocaleString()}
                  </div>
                  <div className="text-xs text-muted-foreground">Volume (kg)</div>
                </div>
                <div className="rounded-lg border p-3">
                  <div className="text-2xl font-bold tabular-nums">{summary.totalReps}</div>
                  <div className="text-xs text-muted-foreground">Total reps</div>
                </div>
              </div>

              {summary.prs.length > 0 && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                  <p className="font-semibold">🏆 New personal record{summary.prs.length > 1 ? "s" : ""}!</p>
                  <p className="mt-0.5 text-muted-foreground">{summary.prs.join(", ")}</p>
                </div>
              )}

              {muscleHighlightData && muscleHighlightData.length > 0 && (
                <div>
                  <p className="mb-1 text-sm font-medium">Muscles worked</p>
                  <MuscleMapView highlights={muscleHighlightData} gender={gender} />
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              className="w-full"
              onClick={() => {
                setShowSummary(false);
                router.push(ROUTES.dashboard);
              }}
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BottomActionBar role="region" aria-label="Workout actions">
        <Button variant="outline" className="h-11 flex-1" onClick={requestExit}>
          Cancel
        </Button>
        <Button className="h-11 flex-1" onClick={requestFinish}>
          Finish Workout
        </Button>
      </BottomActionBar>
    </PageContainer>
  );
};

export default StartWorkoutComponent;
