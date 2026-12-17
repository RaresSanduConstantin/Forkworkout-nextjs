"use client";

import * as React from "react";
import Image from "next/image";
import { Dumbbell, ExternalLink, ImageOff, ListChecks, PlayCircle, Save, Target } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
} from "@/components/ui/carousel";

import {
  loadExerciseLibrary,
  getCachedLibrary,
  type ExerciseImage,
  type LibraryExercise,
} from "@/lib/exercises";
import {
  getExerciseVideoEmbed,
  getExerciseVideoUrl,
  resolveExerciseVideoUrl,
  type ExerciseVideoEmbed,
} from "@/lib/exercise-videos";
import { upsertCustomExercise } from "@/lib/storage/custom-exercises";
import { isBodyweightExercise } from "@/lib/smart-workout/exercise-eligibility";
import { toast } from "sonner";

function DemonstrationImage({ image, exerciseName, index }: { image: ExerciseImage; exerciseName: string; index: number }) {
  const [failed, setFailed] = React.useState(false);
  return (
    <AspectRatio ratio={image.width / image.height} className="overflow-hidden rounded-lg bg-white">
      {failed ? <div role="status" className="flex h-full flex-col items-center justify-center gap-2 bg-muted p-4 text-center text-sm text-muted-foreground">
        <ImageOff className="size-6" aria-hidden="true" />
        <p>Demonstration image unavailable. You can still follow the instructions below.</p>
      </div> : <Image
        unoptimized
        src={image.src}
        alt={`${exerciseName} demonstration ${index + 1}`}
        fill
        sizes="(min-width: 640px) 462px, calc(100vw - 80px)"
        className="object-contain"
        onError={() => setFailed(true)}
      />}
    </AspectRatio>
  );
}

/**
 * "How to do it" dialog for an exercise: images, level/equipment, muscles, and
 * step-by-step instructions. Looks the exercise up in the shared JSON library
 * by name. Reused by the workout builder and the live session.
 */
export function ExerciseInfoDialog({
  exerciseName,
  open,
  onOpenChange,
  allowVideoEdit = false,
  onVideoSaved,
}: {
  exerciseName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  allowVideoEdit?: boolean;
  onVideoSaved?: (exerciseName: string) => void;
}) {
  const [library, setLibrary] = React.useState<LibraryExercise[]>(getCachedLibrary());
  const [tab, setTab] = React.useState("how-to");
  const [videoUrl, setVideoUrl] = React.useState("");
  const [videoEmbed, setVideoEmbed] = React.useState<ExerciseVideoEmbed | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let active = true;
    loadExerciseLibrary().then((lib) => {
      if (active) setLibrary(lib);
    });
    return () => {
      active = false;
    };
  }, [open]);

  React.useEffect(() => {
    if (open) {
      setTab("how-to");
      setVideoUrl(getExerciseVideoUrl(exerciseName) ?? "");
      setVideoEmbed(getExerciseVideoEmbed(exerciseName));
    }
  }, [open, exerciseName]);

  const details = React.useMemo(
    () =>
      library.find((e) => e.name.toLowerCase() === exerciseName.toLowerCase()) ?? null,
    [library, exerciseName]
  );
  const openSearch = (url: string) =>
    window.open(url, "_blank", "noopener,noreferrer");

  const saveVideo = () => {
    const name = exerciseName.trim();
    const nextUrl = videoUrl.trim();
    const nextVideo = resolveExerciseVideoUrl(nextUrl);
    if (!name) return;
    if (nextUrl && !nextVideo) {
      toast.error("Enter a valid YouTube video or public Instagram Reel/post link.");
      return;
    }

    const exercise = details;
    const saved = upsertCustomExercise(name, {
      id: exercise?.id,
      name: exercise?.name ?? name,
      defaultUnit:
        exercise?.defaultUnit ?? (exercise && isBodyweightExercise(exercise) ? "bw" : "kg"),
      force: exercise?.force,
      level: exercise?.level,
      mechanic: exercise?.mechanic,
      category: exercise?.category,
      equipment: exercise?.equipment,
      primaryMuscles: exercise?.primaryMuscles,
      secondaryMuscles: exercise?.secondaryMuscles,
      instructions: exercise?.instructions,
      videoUrl: nextVideo?.canonicalUrl,
      sourceName:
        exercise?.sourceName ?? (exercise && !exercise.custom ? exercise.name : undefined),
    });
    if (!saved) {
      toast.error("Couldn't save the video. Storage may be full.");
      return;
    }

    setVideoUrl(saved.videoUrl ?? "");
    setVideoEmbed(getExerciseVideoEmbed(name));
    setLibrary(getCachedLibrary());
    onVideoSaved?.(saved.name);
    toast.success(nextUrl ? "Exercise video updated." : "Custom video removed.");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-lg flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="space-y-1 border-b p-6 pb-4 text-left">
          <DialogTitle className="break-words text-xl">{exerciseName || "Exercise"}</DialogTitle>
          <DialogDescription>Instructions, muscles worked, images, and video guidance.</DialogDescription>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={setTab}
          className="min-h-0 flex-1 gap-0 overflow-hidden"
        >
          <TabsList className="mx-6 mt-4 grid w-auto shrink-0 grid-cols-2">
            <TabsTrigger value="how-to">
              <ListChecks className="size-4" /> How to
            </TabsTrigger>
            <TabsTrigger value="video">
              <PlayCircle className="size-4" /> Video
            </TabsTrigger>
          </TabsList>

          <TabsContent value="how-to" className="min-h-0 overflow-y-auto p-6">
            {details ? (
              <div className="space-y-5">
              {details.images?.length ? (
                <Carousel key={details.sourceName ?? details.name} className="w-full" aria-label="Exercise demonstration images">
                  <CarouselContent>
                    {details.images.map((image, index) => (
                      <CarouselItem key={image.src} aria-label={`Demonstration ${index + 1} of ${details.images!.length}`}>
                        <DemonstrationImage image={image} exerciseName={exerciseName} index={index} />
                      </CarouselItem>
                    ))}
                  </CarouselContent>
                  {details.images.length > 1 && <>
                    <CarouselPrevious className="left-2 size-11" />
                    <CarouselNext className="right-2 size-11" />
                  </>}
                </Carousel>
              ) : <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">No demonstration images are available for this exercise.</p>}

              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary" className="capitalize">{details.level}</Badge>
                <Badge variant="secondary" className="capitalize">{details.category}</Badge>
                <Badge variant="secondary" className="gap-1 capitalize">
                  <Dumbbell className="size-3" />
                  {details.equipment || "No equipment"}
                </Badge>
              </div>

              <div className="space-y-3">
                <div>
                  <h4 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold">
                    <Target className="size-4 text-primary" /> Primary muscles
                  </h4>
                  <div className="flex flex-wrap gap-1.5">
                    {details.primaryMuscles.map((m) => (
                      <Badge key={m} className="capitalize">{m}</Badge>
                    ))}
                  </div>
                </div>

                {details.secondaryMuscles.length > 0 && (
                  <div>
                    <h4 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold">
                      <Target className="size-4 text-muted-foreground" /> Secondary muscles
                    </h4>
                    <div className="flex flex-wrap gap-1.5">
                      {details.secondaryMuscles.map((m) => (
                        <Badge key={m} variant="outline" className="capitalize">{m}</Badge>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <Separator />

              <div>
                <h4 className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
                  <ListChecks className="size-4 text-primary" /> Instructions
                </h4>
                <ol className="space-y-2 text-sm text-muted-foreground">
                  {details.instructions.map((instruction, index) => (
                    <li key={index} className="flex gap-2.5">
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                        {index + 1}
                      </span>
                      <span>{instruction}</span>
                    </li>
                  ))}
                </ol>
              </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <Dumbbell className="size-8 text-muted-foreground" />
                <p className="text-sm text-muted-foreground">
                  {exerciseName
                    ? "No detailed information available for this exercise."
                    : "Pick an exercise to see how to do it."}
                </p>
              </div>
            )}
          </TabsContent>

          <TabsContent value="video" className="min-h-0 overflow-y-auto p-6">
            {tab === "video" ? (
              <div className="space-y-3">
                {videoEmbed ? (
                  <div
                    className={
                      videoEmbed.provider === "instagram"
                        ? "relative mx-auto h-[min(65dvh,42rem)] w-full max-w-[28rem] overflow-hidden rounded-lg bg-white"
                        : "relative mx-auto aspect-video w-full overflow-hidden rounded-lg bg-black"
                    }
                  >
                    <iframe
                      key={`${videoEmbed.provider}-${videoEmbed.canonicalUrl}-${open}`}
                      className="absolute inset-0 h-full w-full"
                      src={videoEmbed.embedUrl}
                      title={`${exerciseName} demonstration on ${
                        videoEmbed.provider === "instagram" ? "Instagram" : "YouTube"
                      }`}
                      loading="lazy"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                    />
                  </div>
                ) : (
                  <div className="rounded-lg border bg-muted/40 p-4 text-center">
                    <PlayCircle className="mx-auto size-8 text-muted-foreground" />
                    <p className="mt-2 text-sm text-muted-foreground">
                      No saved demo yet. Search for form guidance in a new tab.
                    </p>
                  </div>
                )}
                <Button
                  variant="outline"
                  className="w-full justify-between"
                  onClick={() =>
                    openSearch(
                      `https://www.youtube.com/results?search_query=${encodeURIComponent(
                        `${exerciseName} exercise form`
                      )}`
                    )
                  }
                >
                  Search on YouTube
                  <ExternalLink className="size-4" />
                </Button>
                {!videoEmbed && (
                  <Button
                    className="w-full justify-between bg-neutral-900 text-white hover:bg-neutral-800"
                    onClick={() =>
                      openSearch(
                        `https://www.tiktok.com/search?q=${encodeURIComponent(
                          `${exerciseName} exercise form`
                        )}`
                      )
                    }
                  >
                    TikTok videos
                    <ExternalLink className="size-4" />
                  </Button>
                )}
                {allowVideoEdit && (
                  <div className="space-y-2 border-t pt-4">
                    <Label htmlFor="exercise-video-url">YouTube or Instagram video URL</Label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Input
                        id="exercise-video-url"
                        value={videoUrl}
                        onChange={(event) => setVideoUrl(event.target.value)}
                        placeholder="YouTube video or public Instagram Reel/post"
                        inputMode="url"
                      />
                      <Button type="button" className="shrink-0 gap-1.5" onClick={saveVideo}>
                        <Save className="size-4" />
                        Save video
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Instagram videos must be public and allow embedding. No
                      Instagram login is required.
                    </p>
                  </div>
                )}
              </div>
            ) : null}
          </TabsContent>
        </Tabs>

        <DialogFooter className="border-t p-4">
          <Button variant="outline" className="w-full" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
