"use client";

import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  CircleAlert,
  LoaderCircle,
  RefreshCw,
  Scan,
  ScanFace,
  Shield,
  SwitchCamera,
  Video,
  XCircle,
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
const verificationLockMessage = "Finish this verification flow before leaving this secure screen.";

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function getStepPath(step: VerificationJourneyProps["step"], sessionId: string, token: string) {
  const query = token ? `?token=${encodeURIComponent(token)}` : "";
  return `/verify/${sessionId}/${step}${query}`;
}

function rememberVerificationCompletion(uid: string | null | undefined, status: VerificationSessionSnapshot["status"]) {
  if (typeof window === "undefined" || !uid || (status !== "verified" && status !== "failed" && status !== "expired")) {
    return;
  }

  window.localStorage.setItem(
    `meetzo:verification-sync:${uid}`,
    JSON.stringify({
      status,
      updatedAt: new Date().toISOString(),
    }),
  );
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
      ? "border-primary bg-surface-1 border-border text-foreground"
      : state === "complete"
        ? "border-emerald-200 bg-emerald-500/10 text-emerald-400"
        : "border-border bg-surface-2 text-muted";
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
  navigationLocked,
}: {
  title: string;
  description: string;
  children: ReactNode;
  sessionId: string;
  token: string;
  step: VerificationJourneyProps["step"];
  navigationLocked: boolean;
}) {
  return (
    <div className="mx-auto flex min-h-[calc(100dvh-4rem)] max-w-5xl items-center px-3 py-3 text-[92%] sm:px-5 sm:py-4 lg:px-6">
      <div className="w-full overflow-hidden rounded-[28px] border border-border bg-surface-1 shadow-lg">
        <div className="border-b border-border px-4 py-4 sm:px-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">Identity verify</p>
              <h1 className="mt-2 font-heading text-lg font-semibold text-foreground font-medium sm:text-xl">{title}</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">{description}</p>
            </div>
            {navigationLocked ? (
              <div className="inline-flex items-center gap-2 rounded-full border border-border bg-surface-2 px-4 py-3 text-sm font-semibold text-muted">
                <Shield className="h-4 w-4" />
                Locked until finished
              </div>
            ) : (
              <Link href="/account/identity" className="inline-flex items-center gap-2 rounded-full border border-border bg-surface-2 px-4 py-3 text-sm font-semibold text-foreground">
                <ArrowLeft className="h-4 w-4" />
                Back to identity
              </Link>
            )}
          </div>
        </div>
        <div className="border-b border-border px-4 py-3 sm:px-5">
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

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }

    const previousHtmlOverflow = document.documentElement.style.overflow;
    const previousBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";

    return () => {
      document.documentElement.style.overflow = previousHtmlOverflow;
      document.body.style.overflow = previousBodyOverflow;
    };
  }, []);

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

  useEffect(() => {
    if (!session?.uid || !session?.status) {
      return;
    }

    rememberVerificationCompletion(session.uid, session.status);
  }, [session?.status, session?.uid]);

  useEffect(() => {
    if (typeof window === "undefined" || session?.status !== "pending") {
      return;
    }

    const sessionPathPrefix = `/verify/${sessionId}/`;
    const pushLockedHistoryState = () => {
      window.history.pushState({ meetzoVerificationLock: true }, "", window.location.href);
    };

    pushLockedHistoryState();

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = verificationLockMessage;
    };

    const handlePopState = () => {
      pushLockedHistoryState();
      setStatusMessage(null);
      setError(verificationLockMessage);
    };

    const handleDocumentClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest("a") : null;

      if (!target) {
        return;
      }

      const href = target.getAttribute("href");

      if (!href) {
        return;
      }

      const nextUrl = new URL(href, window.location.href);
      const isSameLockedSession =
        nextUrl.pathname.startsWith(sessionPathPrefix) &&
        nextUrl.searchParams.get("token") === token;

      if (isSameLockedSession) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      setStatusMessage(null);
      setError(verificationLockMessage);
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("popstate", handlePopState);
    document.addEventListener("click", handleDocumentClick, true);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("popstate", handlePopState);
      document.removeEventListener("click", handleDocumentClick, true);
    };
  }, [session?.status, sessionId, token]);

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }

    setCameraReady(false);
  }

  const startCamera = useCallback(async (nextFacingMode: CameraFacingMode = cameraFacingMode) => {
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

      // Set camera ready first so video element renders
      setCameraReady(true);
      setCameraFacingMode(nextFacingMode);
      setStatusMessage(nextFacingMode === "user" ? "Front camera ready." : "Rear camera ready.");

      // Wait for next render cycle then play video
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (liveVideoRef.current) {
            liveVideoRef.current.srcObject = stream;
            void liveVideoRef.current.play().catch(() => null);
          }
        });
      });
    } catch {
      setError("Allow camera access and try again.");
      setCameraReady(false);
    } finally {
      setBusyLabel(null);
    }
  }, [browserHasCameraAccess, cameraFacingMode]);

  // Auto-start camera when entering photo or clip step
  useEffect(() => {
    if ((step === "photo" || step === "clip") && browserHasCameraAccess && !cameraReady && !photoPreview && !videoPreviewUrl) {
      const timer = setTimeout(() => {
        void startCamera();
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [step, browserHasCameraAccess, cameraReady, photoPreview, videoPreviewUrl, startCamera]);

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
          <div className="border border-border bg-surface-2 px-4 py-4 text-sm text-muted">Loading verification workspace...</div>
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
        <div className="px-4 py-4 sm:px-6">
          {/* Unified Camera Interface - Optimized for Desktop */}
          <div className="mx-auto max-w-md">
            {/* Header */}
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-foreground">Take a photo</h2>
                <p className="text-xs text-muted">Position your face in the frame</p>
              </div>
              <span className={cn(
                "rounded-full px-2 py-0.5 text-xs font-medium",
                cameraReady ? "bg-secondary/10 text-secondary" : "bg-muted/10 text-muted"
              )}>
                {cameraReady ? "Ready" : "Off"}
              </span>
            </div>

            {/* Camera Preview / Photo Preview - Compact Container */}
            <div className="relative overflow-hidden rounded-xl border border-border bg-surface-2 shadow-lg">
              {photoPreview ? (
                <div className="relative aspect-[3/4] max-h-[440px] bg-surface-2 sm:aspect-[4/5]">
                  <Image
                    src={photoPreview}
                    alt="Verification photo preview"
                    width={640}
                    height={480}
                    unoptimized
                    className={cn("h-full w-full object-contain", photoPreviewMirrored && "[transform:scaleX(-1)]")}
                  />
                  {/* Preview Overlay Controls */}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-4">
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoPreview(null);
                        setDraft((prev) => ({ ...prev, photoReady: false }));
                        void startCamera();
                      }}
                      className="inline-flex items-center gap-2 rounded-full bg-white/20 px-4 py-2 text-sm font-medium text-white backdrop-blur-sm transition hover:bg-white/30"
                    >
                      <RefreshCw className="h-4 w-4" />
                      Retake photo
                    </button>
                  </div>
                </div>
              ) : (
                <div className="relative aspect-[3/4] max-h-[440px] bg-surface-2 sm:aspect-[4/5]">
                  {!cameraReady ? (
                    /* Camera Off State - Show Start Button */
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
                      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-surface-1">
                        <Camera className="h-8 w-8 text-muted" />
                      </div>
                      <p className="text-xs text-muted">Camera is off</p>
                      <button
                        type="button"
                        onClick={() => void startCamera()}
                        disabled={!sessionActive || Boolean(busyLabel) || !browserHasCameraAccess}
                        className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-primary/90 disabled:opacity-50"
                      >
                        <Camera className="h-4 w-4" />
                        Start Camera
                      </button>
                      {!browserHasCameraAccess && (
                        <p className="max-w-xs text-center text-xs text-red-500">
                          Camera access is not available. Please use a device with a camera.
                        </p>
                      )}
                    </div>
                  ) : (
                    <>
                      <video
                        ref={liveVideoRef}
                        autoPlay
                        muted
                        playsInline
                        disablePictureInPicture
                        controls={false}
                        className={cn(
                          "absolute inset-0 h-full w-full bg-black object-contain object-center",
                          cameraFacingMode === "user" && "[transform:scaleX(-1)]",
                        )}
                      />
                      {/* Camera Overlay - Face Guide */}
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <div className="h-32 w-32 rounded-full border-2 border-white/40" />
                      </div>
                      {/* Camera Controls Overlay */}
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-3">
                        <div className="flex items-center justify-center gap-3">
                          {/* Switch Camera Button */}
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
                            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur-sm transition hover:bg-white/30 disabled:opacity-50"
                          >
                            <SwitchCamera className="h-4 w-4" />
                          </button>
                          
                          {/* Capture Button */}
                          <button
                            type="button"
                            onClick={() => void captureLivePhoto()}
                            disabled={!sessionActive || !cameraReady || Boolean(busyLabel)}
                            className="flex h-14 w-14 items-center justify-center rounded-full bg-white text-foreground shadow-lg transition hover:scale-105 disabled:opacity-50"
                          >
                            <div className="h-10 w-10 rounded-full border-4 border-foreground" />
                          </button>
                          
                          {/* Placeholder for symmetry */}
                          <div className="h-10 w-10" />
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Alternative: Upload Option */}
            {!photoPreview && (
              <div className="mt-3 text-center">
                <p className="text-xs text-muted">Or upload from device</p>
                <label className="mt-1.5 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface-1 px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-surface-2">
                  <Camera className="h-3.5 w-3.5" />
                  Choose photo
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoInput}
                    disabled={!sessionActive || Boolean(busyLabel)}
                    className="hidden"
                  />
                </label>
              </div>
            )}

            {/* Continue Button */}
            <div className="mt-4">
              <button
                type="button"
                onClick={() => router.push(getStepPath("clip", sessionId, token))}
                disabled={!draft.photoReady}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-white transition hover:bg-primary/90 disabled:opacity-50"
              >
                Continue to video clip
                <ArrowLeft className="h-4 w-4 rotate-180" />
              </button>
              {!draft.photoReady && (
                <p className="mt-1.5 text-center text-xs text-muted">Take or upload a photo to continue</p>
              )}
            </div>
          </div>
        </div>
      );
    }

    if (step === "clip") {
      return (
        <div className="px-4 py-4 sm:px-6">
          {/* Unified Video Recording Interface - Optimized for Desktop */}
          <div className="mx-auto max-w-md">
            {/* Header */}
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-foreground">Record a video clip</h2>
                <p className="text-xs text-muted">Record a short selfie video</p>
              </div>
              <span className={cn(
                "rounded-full px-2 py-0.5 text-xs font-medium",
                cameraReady ? "bg-secondary/10 text-secondary" : "bg-muted/10 text-muted"
              )}>
                {recording ? "Rec..." : cameraReady ? "Ready" : "Off"}
              </span>
            </div>

            {/* Warning if photo not ready */}
            {!draft.photoReady && (
              <div className="mb-3 rounded-lg border border-amber-200 bg-amber-500/10 p-3 text-xs text-amber-800">
                Complete the photo step first, then record or upload a clip.
              </div>
            )}

            {/* Video Preview / Recording Preview - Compact Container */}
            <div className="relative overflow-hidden rounded-xl border border-border bg-surface-2 shadow-lg">
              {videoPreviewUrl ? (
                <div className="relative aspect-[3/4] max-h-[440px] bg-surface-2 sm:aspect-[4/5]">
                  <video
                    src={videoPreviewUrl}
                    controls
                    className={cn("h-full w-full object-contain", videoPreviewMirrored && "[transform:scaleX(-1)]")}
                  />
                  {/* Preview Overlay Controls */}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-3">
                    <button
                      type="button"
                      onClick={() => {
                        setVideoPreviewUrl(null);
                        setDraft((prev) => ({ ...prev, videoReady: false }));
                        void startCamera();
                      }}
                      className="inline-flex items-center gap-2 rounded-full bg-white/20 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm transition hover:bg-white/30"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Record again
                    </button>
                  </div>
                </div>
              ) : (
                <div className="relative aspect-[3/4] max-h-[440px] bg-surface-2 sm:aspect-[4/5]">
                  {!cameraReady ? (
                    /* Camera Off State - Show Start Button */
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
                      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-surface-1">
                        <Video className="h-8 w-8 text-muted" />
                      </div>
                      <p className="text-xs text-muted">Camera is off</p>
                      <button
                        type="button"
                        onClick={() => void startCamera()}
                        disabled={!sessionActive || Boolean(busyLabel) || !browserHasCameraAccess}
                        className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-primary/90 disabled:opacity-50"
                      >
                        <Video className="h-4 w-4" />
                        Start Camera
                      </button>
                      {!browserHasCameraAccess && (
                        <p className="max-w-xs text-center text-xs text-red-500">
                          Camera access is not available. Please use a device with a camera.
                        </p>
                      )}
                    </div>
                  ) : (
                    <>
                      <video
                        ref={liveVideoRef}
                        autoPlay
                        muted
                        playsInline
                        disablePictureInPicture
                        controls={false}
                        className={cn(
                          "absolute inset-0 h-full w-full bg-black object-contain object-center",
                          cameraFacingMode === "user" && "[transform:scaleX(-1)]",
                        )}
                      />
                      {/* Recording Overlay */}
                      {recording && (
                        <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-red-500 px-2.5 py-0.5 text-xs font-medium text-white">
                          <div className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                          Rec...
                        </div>
                      )}
                      {/* Camera Controls Overlay */}
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-3">
                        <div className="flex items-center justify-center gap-3">
                          {/* Switch Camera Button */}
                          <button
                            type="button"
                            onClick={() => {
                              const nextFacingMode = cameraFacingMode === "user" ? "environment" : "user";
                              setCameraFacingMode(nextFacingMode);
                              if (cameraReady) {
                                void startCamera(nextFacingMode);
                              }
                            }}
                            disabled={!sessionActive || Boolean(busyLabel) || !browserHasCameraAccess || recording}
                            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur-sm transition hover:bg-white/30 disabled:opacity-50"
                          >
                            <SwitchCamera className="h-4 w-4" />
                          </button>
                          
                          {/* Record Button */}
                          <button
                            type="button"
                            onClick={recordClip}
                            disabled={!draft.photoReady || !sessionActive || !cameraReady || !browserHasRecorder || recording || Boolean(busyLabel)}
                            className={cn(
                              "flex h-14 w-14 items-center justify-center rounded-full shadow-lg transition hover:scale-105 disabled:opacity-50",
                              recording ? "bg-red-500" : "bg-red-500"
                            )}
                          >
                            {recording ? (
                              <div className="h-5 w-5 rounded-sm bg-white" />
                            ) : (
                              <div className="h-10 w-10 rounded-full border-4 border-white bg-red-500" />
                            )}
                          </button>
                          
                          {/* Placeholder for symmetry */}
                          <div className="h-10 w-10" />
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Alternative: Upload Option */}
            {!videoPreviewUrl && (
              <div className="mt-3 text-center">
                <p className="text-xs text-muted">Or upload from device</p>
                <label className="mt-1.5 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface-1 px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-surface-2 disabled:opacity-50">
                  <Video className="h-3.5 w-3.5" />
                  Choose video
                  <input
                    type="file"
                    accept="video/*"
                    onChange={handleClipInput}
                    disabled={!draft.photoReady || !sessionActive || Boolean(busyLabel)}
                    className="hidden"
                  />
                </label>
              </div>
            )}

            {/* Navigation Buttons */}
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <Link 
                href={getStepPath("photo", sessionId, token)} 
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-border bg-surface-1 px-5 py-3 text-sm font-semibold text-foreground transition hover:bg-surface-2"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to photo
              </Link>
              <button
                type="button"
                onClick={() => router.push(getStepPath("result", sessionId, token))}
                disabled={!draft.videoReady}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-white transition hover:bg-primary/90 disabled:opacity-50"
              >
                Continue to result
                <ArrowLeft className="h-4 w-4 rotate-180" />
              </button>
            </div>
            {!draft.videoReady && (
              <p className="mt-1.5 text-center text-xs text-muted">Record or upload a video to continue</p>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className="px-4 py-4 sm:px-6">
        <div className="mx-auto max-w-2xl">
          {/* Verification Status Card */}
          <div className="rounded-2xl border border-border bg-surface-1 p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-4">
              <div className={cn(
                "flex h-12 w-12 items-center justify-center rounded-full",
                session?.status === "verified" ? "bg-emerald-500/10" :
                session?.status === "failed" || session?.status === "expired" ? "bg-red-500/10" :
                busyLabel ? "bg-primary/10" : "bg-amber-500/10"
              )}>
                {busyLabel ? (
                  <ScanFace className="h-6 w-6 text-primary animate-pulse" />
                ) : session?.status === "verified" ? (
                  <Shield className="h-6 w-6 text-emerald-500" />
                ) : session?.status === "failed" || session?.status === "expired" ? (
                  <XCircle className="h-6 w-6 text-red-500" />
                ) : (
                  <Scan className="h-6 w-6 text-amber-500" />
                )}
              </div>
              <div>
                <h2 className="text-lg font-semibold text-foreground">
                  {busyLabel ? "Verifying your identity..." :
                   session?.status === "verified" ? "Identity Verified" :
                   session?.status === "failed" ? "Verification Failed" :
                   session?.status === "expired" ? "Session Expired" :
                   "Ready to Verify"}
                </h2>
                <p className="text-sm text-muted">
                  {busyLabel ? "Please wait while we analyze your submission" :
                   session?.status === "verified" ? "Your account is now verified" :
                   session?.status === "failed" ? "We could not verify your identity" :
                   session?.status === "expired" ? "Session expired, please restart" :
                   "Submit photo and clip to start"}
                </p>
              </div>
            </div>

            {/* Verification Progress */}
            {busyLabel && (
              <div className="mb-6 rounded-xl border border-border bg-surface-2 p-5">
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary/10">
                    <LoaderCircle className="h-6 w-6 animate-spin text-primary" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground">{busyLabel}</p>
                    <p className="mt-1 text-xs text-muted">Photo, clip, and account state are being checked in one pass.</p>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-1">
                      <div className="h-full w-2/3 animate-[pulse_1.6s_ease-in-out_infinite] rounded-full bg-primary/70" />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Result Message */}
            {!busyLabel && (
              <div className={cn(
                "mb-6 rounded-xl p-4",
                session?.status === "verified" ? "bg-emerald-500/10 border border-emerald-200" :
                session?.status === "failed" || session?.status === "expired" ? "bg-red-500/10 border border-red-200" :
                "bg-surface-2 border border-border"
              )}>
                <div className="flex items-start gap-3">
                  {session?.status === "verified" ? (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-500" />
                  ) : session?.status === "failed" || session?.status === "expired" ? (
                    <CircleAlert className="mt-0.5 h-5 w-5 text-red-500" />
                  ) : (
                    <LoaderCircle className="mt-0.5 h-5 w-5 text-muted" />
                  )}
                  <div>
                    <p className="font-medium text-foreground">
                      {session?.status === "verified" ? "Success!" :
                       session?.status === "failed" ? "Verification Unsuccessful" :
                       session?.status === "expired" ? "Session Expired" :
                       "Pending Submission"}
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      {session?.resultMessage || error || session?.failureReason ||
                       (draft.photoReady && draft.videoReady ? "Ready for verification. Click verify below." : "Upload both photo and clip to proceed.")}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Verification Report */}
            <div className="mb-6 rounded-xl border border-border bg-surface-2 p-4">
              <h3 className="mb-3 text-sm font-semibold text-foreground">Verification Report</h3>
              <div className="space-y-2">
                <div className="flex items-center justify-between rounded-lg bg-surface-1 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <div className={cn("h-2 w-2 rounded-full", draft.photoReady ? "bg-emerald-500" : "bg-amber-500")} />
                    <span className="text-sm text-foreground">Photo Submitted</span>
                  </div>
                  <span className={cn("text-xs font-medium", draft.photoReady ? "text-emerald-500" : "text-amber-500")}>
                    {draft.photoReady ? "✓ Ready" : "Pending"}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-surface-1 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <div className={cn("h-2 w-2 rounded-full", draft.videoReady ? "bg-emerald-500" : "bg-amber-500")} />
                    <span className="text-sm text-foreground">Live Clip Submitted</span>
                  </div>
                  <span className={cn("text-xs font-medium", draft.videoReady ? "text-emerald-500" : "text-amber-500")}>
                    {draft.videoReady ? "✓ Ready" : "Pending"}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-surface-1 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <div className={cn("h-2 w-2 rounded-full", session?.status === "verified" ? "bg-emerald-500" : session?.status === "failed" ? "bg-red-500" : "bg-muted")} />
                    <span className="text-sm text-foreground">Face Match Analysis</span>
                  </div>
                  <span className={cn("text-xs font-medium",
                    session?.status === "verified" ? "text-emerald-500" :
                    session?.status === "failed" ? "text-red-500" :
                    "text-muted"
                  )}>
                    {session?.status === "verified" ? "✓ Matched" :
                     session?.status === "failed" ? "✗ Failed" :
                     "Waiting"}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-surface-1 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <div className={cn("h-2 w-2 rounded-full", session?.status === "verified" ? "bg-emerald-500" : "bg-muted")} />
                    <span className="text-sm text-foreground">Account Status</span>
                  </div>
                  <span className={cn("text-xs font-medium",
                    session?.status === "verified" ? "text-emerald-500" : "text-muted"
                  )}>
                    {session?.status === "verified" ? "✓ Verified" : "Not Verified"}
                  </span>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="grid gap-3 sm:grid-cols-2">
              <Link
                href={getStepPath("photo", sessionId, token)}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-border bg-surface-2 px-4 py-2.5 text-sm font-medium text-foreground transition hover:bg-surface-1"
              >
                <Camera className="h-4 w-4" />
                {draft.photoReady ? "Edit Photo" : "Add Photo"}
              </Link>
              <Link
                href={getStepPath("clip", sessionId, token)}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-border bg-surface-2 px-4 py-2.5 text-sm font-medium text-foreground transition hover:bg-surface-1"
              >
                <Video className="h-4 w-4" />
                {draft.videoReady ? "Edit Clip" : "Add Clip"}
              </Link>
            </div>

            {/* Back Link */}
            {sessionActive ? (
              <div className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-border bg-surface-2 px-4 py-2.5 text-sm font-medium text-muted">
                <Shield className="h-4 w-4" />
                Locked until review completes
              </div>
            ) : (
              <Link
                href="/account/identity"
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-border bg-surface-1 px-4 py-2.5 text-sm font-medium text-foreground transition hover:bg-surface-2"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to Identity Workspace
              </Link>
            )}
          </div>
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
      navigationLocked={sessionActive}
    >
      {content}
      {(statusMessage || error) && session ? (
        <div className="border-t border-border px-4 py-4 sm:px-5">
          {statusMessage ? <p className="text-sm text-muted">{statusMessage}</p> : null}
          {error && step !== "result" ? <p className="mt-2 text-sm text-red-400">{error}</p> : null}
        </div>
      ) : null}
    </Shell>
  );
}
