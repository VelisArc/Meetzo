"use client";

import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  CircleAlert,
  LoaderCircle,
  RefreshCw,
  SwitchCamera,
  Video,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";

import type { VerificationSessionSnapshot } from "@/types/verification";

type VerificationJourneyProps = {
  sessionId: string;
  step: "photo" | "clip" | "result";
};

type DraftStatus = {
  photoReady: boolean;
  videoReady: boolean;
};

type CameraFacingMode = "user" | "environment";
type RenderableStillSource = HTMLImageElement | ImageBitmap;

const maxPhotoBytes = 8 * 1024 * 1024;
const maxPhotoInputBytes = 20 * 1024 * 1024;
const maxVideoBytes = 20 * 1024 * 1024;
const normalizedPhotoEdge = 1600;
const submitRequestTimeoutMs = 45_000;

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function getStepPath(step: VerificationJourneyProps["step"], sessionId: string, token: string) {
  const query = token ? `?token=${encodeURIComponent(token)}` : "";
  return `/verify/${sessionId}/${step}${query}`;
}

function getSupportedRecorderMimeType() {
  if (typeof MediaRecorder === "undefined") {
    return "";
  }

  const candidates = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"];
  return candidates.find((value) => MediaRecorder.isTypeSupported(value)) ?? "";
}

function getVideoExtension(mimeType: string) {
  if (mimeType.includes("mp4")) {
    return "mp4";
  }

  if (mimeType.includes("ogg")) {
    return "ogv";
  }

  if (mimeType.includes("quicktime")) {
    return "mov";
  }

  return "webm";
}

function isImageBitmapSource(source: RenderableStillSource): source is ImageBitmap {
  return typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap;
}

function loadImageElementFromFile(file: File) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    const url = URL.createObjectURL(file);

    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };

    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This photo could not be opened in the browser."));
    };

    image.src = url;
  });
}

async function loadStillSourceFromFile(file: File): Promise<RenderableStillSource> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file);
    } catch {
      // ignore
    }
  }

  return loadImageElementFromFile(file);
}

function getStillSourceDimensions(source: RenderableStillSource) {
  if (isImageBitmapSource(source)) {
    return { width: source.width, height: source.height };
  }

  return {
    width: source.naturalWidth || source.width,
    height: source.naturalHeight || source.height,
  };
}

function canvasToJpegBlob(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
          return;
        }

        reject(new Error("This photo could not be prepared for upload."));
      },
      "image/jpeg",
      0.92,
    );
  });
}

async function createNormalizedPhotoFile(source: CanvasImageSource, width: number, height: number, fileName: string) {
  if (!width || !height) {
    throw new Error("This photo does not contain usable image dimensions.");
  }

  const scale = Math.min(1, normalizedPhotoEdge / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Canvas support is unavailable in this browser.");
  }

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, width, height, 0, 0, canvas.width, canvas.height);

  const blob = await canvasToJpegBlob(canvas);
  const baseName = fileName.replace(/\.[^.]+$/, "").trim() || "verification-photo";
  return new File([blob], `${baseName}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
}

async function normalizePhotoFile(file: File) {
  const source = await loadStillSourceFromFile(file);

  try {
    const { width, height } = getStillSourceDimensions(source);
    return createNormalizedPhotoFile(source as CanvasImageSource, width, height, file.name);
  } finally {
    if (isImageBitmapSource(source)) {
      source.close();
    }
  }
}

async function fileFromBlob(blob: Blob, fileName: string) {
  return new File([blob], fileName, {
    type: blob.type || "video/webm",
    lastModified: Date.now(),
  });
}

function StepPill({
  label,
  state,
  href,
}: {
  label: string;
  state: "current" | "complete" | "upcoming";
  href?: string;
}) {
  const classes =
    state === "current"
      ? "border-brand-pink bg-brand-pink hover:bg-brand-pink/80 text-white"
      : state === "complete"
        ? "border-emerald-200 bg-emerald-500/10 text-emerald-400"
        : "border-glass-border bg-[#f6f4ef] text-muted";
  const content = <span className={cn("inline-flex items-center border px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.18em]", classes)}>{label}</span>;

  if (!href || state === "current") {
    return content;
  }

  return <Link href={href}>{content}</Link>;
}

function Shell({
  title,
  description,
  children,
  sessionId,
  token,
  step,
}: {
  title: string;
  description: string;
  children: ReactNode;
  sessionId: string;
  token: string;
  step: VerificationJourneyProps["step"];
}) {
  return (
    <div className="mx-auto max-w-6xl px-3 py-5 text-[92%] sm:px-5 lg:px-6 lg:py-6">
      <div className="border border-glass-border bg-glass backdrop-blur-xl shadow-[0_18px_50px_rgba(15,23,42,0.05)]">
        <div className="border-b border-glass-border px-4 py-4 sm:px-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">Identity verify</p>
              <h1 className="mt-2 font-heading text-lg font-semibold text-white font-medium sm:text-xl">{title}</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{description}</p>
            </div>
            <Link href="/account/identity" className="inline-flex items-center gap-2 border border-glass-border bg-[#f6f4ef] px-4 py-3 text-sm font-semibold text-white">
              <ArrowLeft className="h-4 w-4" />
              Back to identity
            </Link>
          </div>
        </div>
        <div className="border-b border-glass-border px-4 py-3 sm:px-5">
          <div className="flex flex-wrap gap-2">
            <StepPill label="Photo" state={step === "photo" ? "current" : "upcoming"} href={getStepPath("photo", sessionId, token)} />
            <StepPill label="Clip" state={step === "clip" ? "current" : "upcoming"} href={getStepPath("clip", sessionId, token)} />
            <StepPill label="Result" state={step === "result" ? "current" : "upcoming"} href={getStepPath("result", sessionId, token)} />
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

export function VerificationJourney({ sessionId, step }: VerificationJourneyProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordingTimeoutRef = useRef<number | null>(null);
  const finalizingRef = useRef(false);

  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<VerificationSessionSnapshot | null>(null);
  const [draft, setDraft] = useState<DraftStatus>({ photoReady: false, videoReady: false });
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraFacingMode, setCameraFacingMode] = useState<CameraFacingMode>("user");
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoPreviewMirrored, setPhotoPreviewMirrored] = useState(false);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [videoPreviewMirrored, setVideoPreviewMirrored] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);

  const browserHasCameraAccess =
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia);
  const browserHasRecorder = typeof window !== "undefined" && typeof MediaRecorder !== "undefined";
  const sessionActive = session?.status === "pending";

  const fetchSessionState = useCallback(async () => {
    if (!token) {
      throw new Error("Verification token missing. Open the latest secure link again.");
    }

    const response = await fetch(
      `/api/verification/draft?sessionId=${encodeURIComponent(sessionId)}&token=${encodeURIComponent(token)}`,
      { cache: "no-store" },
    );
    const data = (await response.json().catch(() => null)) as
      | { error?: string; session?: VerificationSessionSnapshot; draft?: DraftStatus }
      | null;

    if (!response.ok || !data?.session) {
      throw new Error(data?.error || "Verification session could not be loaded.");
    }

    setSession(data.session);
    setDraft(data.draft ?? { photoReady: false, videoReady: false });
    return data;
  }, [sessionId, token]);

  useEffect(() => {
    void (async () => {
      try {
        setLoading(true);
        setError(null);
        await fetchSessionState();
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Verification session could not be loaded.");
      } finally {
        setLoading(false);
      }
    })();
  }, [fetchSessionState]);

  useEffect(() => {
    return () => {
      if (recordingTimeoutRef.current) {
        window.clearTimeout(recordingTimeoutRef.current);
      }

      streamRef.current?.getTracks().forEach((track) => track.stop());

      if (photoPreview?.startsWith("blob:")) {
        URL.revokeObjectURL(photoPreview);
      }

      if (videoPreviewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(videoPreviewUrl);
      }
    };
  }, [photoPreview, videoPreviewUrl]);

  useEffect(() => {
    if (step !== "result" || !sessionActive || !draft.photoReady || !draft.videoReady || finalizingRef.current) {
      return;
    }

    finalizingRef.current = true;
    setBusyLabel("Final verification is running...");
    setStatusMessage("The server is comparing the photo and live clip.");
    setError(null);

    void (async () => {
      try {
        const controller = new AbortController();
        const timeoutHandle = window.setTimeout(() => controller.abort(), submitRequestTimeoutMs);

        let response: Response;

        try {
          response = await fetch("/api/verification/finalize", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            cache: "no-store",
            signal: controller.signal,
            body: JSON.stringify({
              sessionId,
              token,
              requestedGender: session?.requestedGender,
            }),
          });
        } finally {
          window.clearTimeout(timeoutHandle);
        }

        const data = (await response.json().catch(() => null)) as
          | { error?: string; session?: VerificationSessionSnapshot }
          | null;

        if (!response.ok || !data?.session) {
          throw new Error(data?.error || "Verification could not be completed.");
        }

        setSession(data.session);
        setStatusMessage(data.session.resultMessage || "Verification complete.");
      } catch (finalizeError) {
        if (finalizeError instanceof DOMException && finalizeError.name === "AbortError") {
          setError("Verification service took too long. Refresh and try again.");
        } else {
          setError(finalizeError instanceof Error ? finalizeError.message : "Verification could not be completed.");
        }
      } finally {
        setBusyLabel(null);
      }
    })();
  }, [draft.photoReady, draft.videoReady, session?.requestedGender, sessionActive, sessionId, step, token]);

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }

    setCameraReady(false);
  }

  async function startCamera(nextFacingMode: CameraFacingMode = cameraFacingMode) {
    if (!browserHasCameraAccess) {
      setError("Camera access is not available in this browser. Open the secure link in another browser or on your phone.");
      return;
    }

    setError(null);
    setBusyLabel("Starting camera...");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 960 },
          height: { ideal: 1280 },
          aspectRatio: { ideal: 0.75 },
          facingMode: { ideal: nextFacingMode },
        },
        audio: false,
      });

      stopCamera();
      streamRef.current = stream;

      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        await liveVideoRef.current.play().catch(() => null);
      }

      setCameraReady(true);
      setCameraFacingMode(nextFacingMode);
      setStatusMessage(nextFacingMode === "user" ? "Front camera ready." : "Rear camera ready.");
    } catch {
      setError("Allow camera access and try again.");
      setCameraReady(false);
    } finally {
      setBusyLabel(null);
    }
  }

  async function saveDraft(kind: "photo" | "video", file: File) {
    const formData = new FormData();
    formData.set("sessionId", sessionId);
    formData.set("token", token);
    formData.set("kind", kind);
    formData.set("file", file);

    const response = await fetch("/api/verification/draft", {
      method: "POST",
      body: formData,
      cache: "no-store",
    });

    const data = (await response.json().catch(() => null)) as
      | { error?: string; draft?: DraftStatus; session?: VerificationSessionSnapshot }
      | null;

    if (!response.ok) {
      throw new Error(data?.error || "Draft could not be saved.");
    }

    setDraft(data?.draft ?? { photoReady: kind === "photo", videoReady: kind === "video" });
    if (data?.session) {
      setSession(data.session);
    }
  }

  async function handlePhotoInput(event: ChangeEvent<HTMLInputElement>) {
    const nextFile = event.target.files?.[0] ?? null;
    event.target.value = "";

    if (!nextFile) {
      return;
    }

    if (!nextFile.type.startsWith("image/")) {
      setError("Use a valid image file.");
      return;
    }

    if (nextFile.size > maxPhotoInputBytes) {
      setError("Keep the source photo under 20 MB.");
      return;
    }

    setBusyLabel("Preparing photo...");
    setError(null);

    try {
      const normalizedPhoto = await normalizePhotoFile(nextFile);

      if (normalizedPhoto.size > maxPhotoBytes) {
        throw new Error("The optimized photo is still too large. Use a smaller source image.");
      }

      await saveDraft("photo", normalizedPhoto);

      if (photoPreview?.startsWith("blob:")) {
        URL.revokeObjectURL(photoPreview);
      }

      setPhotoPreview(URL.createObjectURL(normalizedPhoto));
      setPhotoPreviewMirrored(false);
      setStatusMessage("Photo saved. You can continue to the clip step.");
    } catch (photoError) {
      setError(photoError instanceof Error ? photoError.message : "The photo could not be prepared.");
    } finally {
      setBusyLabel(null);
    }
  }

  async function captureLivePhoto() {
    if (!cameraReady || !liveVideoRef.current) {
      setError("Start the camera first.");
      return;
    }

    const video = liveVideoRef.current;
    const width = video.videoWidth;
    const height = video.videoHeight;

    if (!width || !height) {
      setError("The camera preview is not ready yet. Wait a moment and try again.");
      return;
    }

    setBusyLabel("Capturing live photo...");
    setError(null);

    try {
      const capturedPhoto = await createNormalizedPhotoFile(video, width, height, "live-camera-photo");

      if (capturedPhoto.size > maxPhotoBytes) {
        throw new Error("The captured photo is too large. Try again with a steadier frame.");
      }

      await saveDraft("photo", capturedPhoto);

      if (photoPreview?.startsWith("blob:")) {
        URL.revokeObjectURL(photoPreview);
      }

      setPhotoPreview(URL.createObjectURL(capturedPhoto));
      setPhotoPreviewMirrored(cameraFacingMode === "user");
      setStatusMessage("Live photo saved. Open the clip step next.");
    } catch (photoError) {
      setError(photoError instanceof Error ? photoError.message : "The live photo could not be saved.");
    } finally {
      setBusyLabel(null);
    }
  }

  async function handleClipInput(event: ChangeEvent<HTMLInputElement>) {
    const nextFile = event.target.files?.[0] ?? null;
    event.target.value = "";

    if (!nextFile) {
      return;
    }

    if (!nextFile.type.startsWith("video/")) {
      setError("Use a valid video file.");
      return;
    }

    if (nextFile.size > maxVideoBytes) {
      setError("Keep the clip under 20 MB.");
      return;
    }

    setBusyLabel("Preparing clip upload...");
    setError(null);

    try {
      await saveDraft("video", nextFile);

      if (videoPreviewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(videoPreviewUrl);
      }

      setVideoPreviewUrl(URL.createObjectURL(nextFile));
      setVideoPreviewMirrored(false);
      setStatusMessage("Clip saved. Open the result step next.");
    } catch (clipError) {
      setError(clipError instanceof Error ? clipError.message : "The clip could not be saved.");
    } finally {
      setBusyLabel(null);
    }
  }

  function recordClip() {
    if (!streamRef.current) {
      setError("Start the camera first.");
      return;
    }

    if (!browserHasRecorder) {
      setError("Live recording is not available in this browser. Upload a saved clip instead.");
      return;
    }

    setError(null);
    setStatusMessage("Recording a short live clip...");
    setRecording(true);

    const chunks: BlobPart[] = [];
    const recorderMimeType = getSupportedRecorderMimeType();
    let recorder: MediaRecorder;

    try {
      recorder = recorderMimeType
        ? new MediaRecorder(streamRef.current, { mimeType: recorderMimeType })
        : new MediaRecorder(streamRef.current);
    } catch {
      setRecording(false);
      setError("Recording could not start. Use clip upload instead.");
      return;
    }

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        chunks.push(event.data);
      }
    };

    recorder.onerror = () => {
      setRecording(false);
      setError("Recording failed. Restart the camera and try again.");
    };

    recorder.onstop = () => {
      void (async () => {
        const nextMimeType = recorder.mimeType || recorderMimeType || "video/webm";

        if (!chunks.length) {
          setRecording(false);
          setError("The clip was empty. Record it again.");
          return;
        }

        const nextBlob = new Blob(chunks, { type: nextMimeType });

        if (nextBlob.size > maxVideoBytes) {
          setRecording(false);
          setError("The recorded clip is too large. Record a shorter clip.");
          return;
        }

        const nextFile = await fileFromBlob(nextBlob, `live.${getVideoExtension(nextMimeType)}`);

        try {
          setBusyLabel("Saving clip...");
          await saveDraft("video", nextFile);

          if (videoPreviewUrl?.startsWith("blob:")) {
            URL.revokeObjectURL(videoPreviewUrl);
          }

          setVideoPreviewUrl(URL.createObjectURL(nextBlob));
          setVideoPreviewMirrored(cameraFacingMode === "user");
          setStatusMessage("Live clip saved. Continue to the result step.");
        } catch (clipError) {
          setError(clipError instanceof Error ? clipError.message : "The live clip could not be saved.");
        } finally {
          setBusyLabel(null);
          setRecording(false);
        }
      })();
    };

    if (recordingTimeoutRef.current) {
      window.clearTimeout(recordingTimeoutRef.current);
    }

    recorder.start();
    recordingTimeoutRef.current = window.setTimeout(() => recorder.stop(), 3200);
  }

  const content = (() => {
    if (loading) {
      return (
        <div className="px-4 py-8 sm:px-5">
          <div className="border border-glass-border bg-[#f6f4ef] px-4 py-4 text-sm text-muted">Loading verification workspace...</div>
        </div>
      );
    }

    if (error && !session) {
      return (
        <div className="px-4 py-8 sm:px-5">
          <div className="border border-red-200 bg-red-500/10 px-4 py-4 text-sm text-red-400">{error}</div>
        </div>
      );
    }

    if (step === "photo") {
      return (
        <div className="grid gap-5 px-4 py-4 lg:grid-cols-[1.12fr_0.88fr] sm:px-5">
          <div className="border border-glass-border bg-[#0f172a] p-4 text-white">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/60">Photo screen</p>
              <span className="border border-white/10 px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/70">
                {cameraReady ? "Camera ready" : "Camera off"}
              </span>
            </div>
            <div className="mt-4 overflow-hidden border border-white/10 bg-black">
              {photoPreview ? (
                <div className="flex min-h-[420px] items-center justify-center bg-black">
                  <Image
                    src={photoPreview}
                    alt="Verification photo preview"
                    width={820}
                    height={1080}
                    unoptimized
                    className={cn("h-full w-full max-h-[560px] object-contain", photoPreviewMirrored && "[transform:scaleX(-1)]")}
                  />
                </div>
              ) : (
                <video
                  ref={liveVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={cn("aspect-[3/4] w-full object-cover", cameraFacingMode === "user" && "[transform:scaleX(-1)]")}
                />
              )}
            </div>
            <p className="mt-3 text-sm leading-6 text-white/70">This screen is dedicated to photo capture only. The clip preview does not appear here.</p>
          </div>

          <div className="space-y-4">
            <div className="border border-glass-border bg-glass backdrop-blur-xl p-4">
              <p className="text-sm font-semibold text-white font-medium">Upload photo</p>
              <p className="mt-2 text-sm leading-6 text-muted">Choose a clear face photo from your device.</p>
              <input
                type="file"
                accept="image/*"
                onChange={handlePhotoInput}
                disabled={!sessionActive || Boolean(busyLabel)}
                className="mt-4 block w-full border border-dashed border-black/15 bg-[#f6f4ef] px-4 py-3 text-sm text-white/80"
              />
            </div>

            <div className="border border-glass-border bg-glass backdrop-blur-xl p-4">
              <p className="text-sm font-semibold text-white font-medium">Live photo</p>
              <p className="mt-2 text-sm leading-6 text-muted">Or capture a live photo directly with your camera.</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  disabled={!sessionActive || Boolean(busyLabel) || !browserHasCameraAccess}
                  className="inline-flex items-center justify-center gap-2 border border-glass-border bg-[#f6f4ef] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
                >
                  <Camera className="h-4 w-4" />
                  {cameraReady ? "Restart camera" : "Start camera"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextFacingMode = cameraFacingMode === "user" ? "environment" : "user";
                    setCameraFacingMode(nextFacingMode);
                    if (cameraReady) {
                      void startCamera(nextFacingMode);
                    }
                  }}
                  disabled={!sessionActive || Boolean(busyLabel) || !browserHasCameraAccess}
                  className="inline-flex items-center justify-center gap-2 border border-glass-border bg-[#f6f4ef] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
                >
                  <SwitchCamera className="h-4 w-4" />
                  {cameraFacingMode === "user" ? "Use rear" : "Use front"}
                </button>
              </div>
              <button
                type="button"
                onClick={() => void captureLivePhoto()}
                disabled={!sessionActive || !cameraReady || Boolean(busyLabel)}
                className="mt-3 inline-flex w-full items-center justify-center gap-2 bg-brand-pink hover:bg-brand-pink/80 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
              >
                <Camera className="h-4 w-4" />
                Capture live photo
              </button>
            </div>

            <div className="border border-glass-border bg-[#f6f4ef] p-4">
              <p className="text-sm font-semibold text-white font-medium">Next step</p>
              <p className="mt-2 text-sm leading-6 text-muted">Once the photo is saved, continue to the clip page.</p>
              <button
                type="button"
                onClick={() => router.push(getStepPath("clip", sessionId, token))}
                disabled={!draft.photoReady}
                className="mt-4 inline-flex w-full items-center justify-center gap-2 bg-[#d06242] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
              >
                Continue to clip
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (step === "clip") {
      return (
        <div className="grid gap-5 px-4 py-4 lg:grid-cols-[1.12fr_0.88fr] sm:px-5">
          <div className="border border-glass-border bg-[#0f172a] p-4 text-white">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/60">Clip screen</p>
              <span className="border border-white/10 px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/70">
                {cameraReady ? "Camera ready" : "Camera off"}
              </span>
            </div>
            <div className="mt-4 overflow-hidden border border-white/10 bg-black">
              {videoPreviewUrl ? (
                <video
                  src={videoPreviewUrl}
                  controls
                  className={cn("aspect-[3/4] w-full object-cover", videoPreviewMirrored && "[transform:scaleX(-1)]")}
                />
              ) : (
                <video
                  ref={liveVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={cn("aspect-[3/4] w-full object-cover", cameraFacingMode === "user" && "[transform:scaleX(-1)]")}
                />
              )}
            </div>
            <p className="mt-3 text-sm leading-6 text-white/70">This screen is dedicated to the live clip. The photo preview does not appear here.</p>
          </div>

          <div className="space-y-4">
            {!draft.photoReady ? <div className="border border-amber-200 bg-amber-500/10 p-4 text-sm text-amber-800">Complete the photo step first, then record or upload a clip.</div> : null}

            <div className="border border-glass-border bg-glass backdrop-blur-xl p-4">
              <p className="text-sm font-semibold text-white font-medium">Record live clip</p>
              <p className="mt-2 text-sm leading-6 text-muted">Record a short live selfie clip.</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  disabled={!sessionActive || Boolean(busyLabel) || !browserHasCameraAccess}
                  className="inline-flex items-center justify-center gap-2 border border-glass-border bg-[#f6f4ef] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
                >
                  <Camera className="h-4 w-4" />
                  {cameraReady ? "Restart camera" : "Start camera"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextFacingMode = cameraFacingMode === "user" ? "environment" : "user";
                    setCameraFacingMode(nextFacingMode);
                    if (cameraReady) {
                      void startCamera(nextFacingMode);
                    }
                  }}
                  disabled={!sessionActive || Boolean(busyLabel) || !browserHasCameraAccess}
                  className="inline-flex items-center justify-center gap-2 border border-glass-border bg-[#f6f4ef] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
                >
                  <SwitchCamera className="h-4 w-4" />
                  {cameraFacingMode === "user" ? "Use rear" : "Use front"}
                </button>
              </div>
              <button
                type="button"
                onClick={recordClip}
                disabled={!draft.photoReady || !sessionActive || !cameraReady || !browserHasRecorder || recording || Boolean(busyLabel)}
                className="mt-3 inline-flex w-full items-center justify-center gap-2 bg-brand-pink hover:bg-brand-pink/80 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
              >
                <Video className="h-4 w-4" />
                {recording ? "Recording..." : "Record short clip"}
              </button>
            </div>

            <div className="border border-glass-border bg-glass backdrop-blur-xl p-4">
              <p className="text-sm font-semibold text-white font-medium">Upload saved clip</p>
              <p className="mt-2 text-sm leading-6 text-muted">If you already have a short live clip, upload it here.</p>
              <input
                type="file"
                accept="video/*"
                onChange={handleClipInput}
                disabled={!draft.photoReady || !sessionActive || Boolean(busyLabel)}
                className="mt-4 block w-full border border-dashed border-black/15 bg-[#f6f4ef] px-4 py-3 text-sm text-white/80 disabled:opacity-50"
              />
            </div>

            <div className="border border-glass-border bg-[#f6f4ef] p-4">
              <p className="text-sm font-semibold text-white font-medium">Next step</p>
              <p className="mt-2 text-sm leading-6 text-muted">When the clip is ready, the result page will run backend verification automatically.</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <Link href={getStepPath("photo", sessionId, token)} className="inline-flex items-center justify-center border border-glass-border bg-glass backdrop-blur-xl px-4 py-3 text-sm font-semibold text-white">
                  Back to photo
                </Link>
                <button
                  type="button"
                  onClick={() => router.push(getStepPath("result", sessionId, token))}
                  disabled={!draft.videoReady}
                  className="inline-flex items-center justify-center bg-[#d06242] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"
                >
                  Continue to result
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="grid gap-5 px-4 py-4 lg:grid-cols-[1fr_0.95fr] sm:px-5">
        <div className="border border-glass-border bg-glass backdrop-blur-xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">Result</p>
          <h2 className="mt-3 font-heading text-xl font-semibold text-white font-medium">Verification result</h2>
          <div className="mt-5 border border-glass-border bg-[#f6f4ef] p-5">
            {busyLabel ? (
              <div className="flex items-center gap-3 text-sm text-white/80">
                <LoaderCircle className="h-5 w-5 animate-spin" />
                {busyLabel}
              </div>
            ) : session?.status === "verified" ? (
              <div className="flex items-start gap-3 text-emerald-400">
                <CheckCircle2 className="mt-0.5 h-5 w-5" />
                <div>
                  <p className="text-lg font-semibold">Verification complete</p>
                  <p className="mt-2 text-sm leading-6">{session.resultMessage || "Your account is now verified."}</p>
                </div>
              </div>
            ) : session?.status === "failed" || session?.status === "expired" ? (
              <div className="flex items-start gap-3 text-red-400">
                <CircleAlert className="mt-0.5 h-5 w-5" />
                <div>
                  <p className="text-lg font-semibold">Verification did not pass</p>
                  <p className="mt-2 text-sm leading-6">{error || session.failureReason || "Start a fresh session from account."}</p>
                </div>
              </div>
            ) : (
              <div className="text-sm leading-6 text-muted">
                {draft.photoReady && draft.videoReady ? "Server verification has started." : "Both the photo and clip must be ready."}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="border border-glass-border bg-glass backdrop-blur-xl p-4">
            <p className="text-sm font-semibold text-white font-medium">Checklist</p>
            <div className="mt-4 grid gap-3">
              <div className={cn("border px-4 py-3 text-sm", draft.photoReady ? "border-emerald-200 bg-emerald-500/10 text-emerald-400" : "border-glass-border bg-[#f6f4ef] text-muted")}>Photo {draft.photoReady ? "ready" : "missing"}</div>
              <div className={cn("border px-4 py-3 text-sm", draft.videoReady ? "border-emerald-200 bg-emerald-500/10 text-emerald-400" : "border-glass-border bg-[#f6f4ef] text-muted")}>Clip {draft.videoReady ? "ready" : "missing"}</div>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Link href={getStepPath("photo", sessionId, token)} className="inline-flex items-center justify-center border border-glass-border bg-glass backdrop-blur-xl px-4 py-3 text-sm font-semibold text-white">
              Edit photo
            </Link>
            <Link href={getStepPath("clip", sessionId, token)} className="inline-flex items-center justify-center border border-glass-border bg-glass backdrop-blur-xl px-4 py-3 text-sm font-semibold text-white">
              Edit clip
            </Link>
          </div>
          <Link href="/account/identity" className="inline-flex w-full items-center justify-center gap-2 bg-brand-pink hover:bg-brand-pink/80 px-4 py-3 text-sm font-semibold text-white">
            <RefreshCw className="h-4 w-4" />
            Back to identity workspace
          </Link>
        </div>
      </div>
    );
  })();

  return (
    <Shell
      title={step === "photo" ? "Add your photo" : step === "clip" ? "Add your live clip" : "See your result"}
      description={
        step === "photo"
          ? "Choose a photo first or capture one live."
          : step === "clip"
            ? "Next, record a short live clip or upload one."
            : "The result page completes backend verification and shows the final outcome."
      }
      sessionId={sessionId}
      token={token}
      step={step}
    >
      {content}
      {(statusMessage || error) && session ? (
        <div className="border-t border-glass-border px-4 py-4 sm:px-5">
          {statusMessage ? <p className="text-sm text-muted">{statusMessage}</p> : null}
          {error && step !== "result" ? <p className="mt-2 text-sm text-red-400">{error}</p> : null}
        </div>
      ) : null}
    </Shell>
  );
}
