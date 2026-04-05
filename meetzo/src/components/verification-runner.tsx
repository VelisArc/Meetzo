"use client";

import { Camera, CheckCircle2, CircleAlert, LoaderCircle, QrCode, ScanFace, Upload, Video } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useSearchParams } from "next/navigation";

import type { ProfileGender } from "@/types/profile";
import type { VerificationSessionSnapshot } from "@/types/verification";

type VerificationRunnerProps = {
  sessionId: string;
};
type CameraFacingMode = "user" | "environment";

const maxPhotoBytes = 8 * 1024 * 1024;
const maxPhotoInputBytes = 20 * 1024 * 1024;
const maxVideoBytes = 20 * 1024 * 1024;
const normalizedPhotoEdge = 1600;
const submitRequestTimeoutMs = 45_000;

type RenderableStillSource = HTMLImageElement | ImageBitmap;

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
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
      // Fall back to an image element loader below.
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

async function createNormalizedPhotoFile(
  source: CanvasImageSource,
  width: number,
  height: number,
  fileName: string,
) {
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

  return new File([blob], `${baseName}.jpg`, {
    type: "image/jpeg",
    lastModified: Date.now(),
  });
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

export function VerificationRunner({ sessionId }: VerificationRunnerProps) {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordingTimeoutRef = useRef<number | null>(null);

  const [session, setSession] = useState<VerificationSessionSnapshot | null>(null);
  const [selectedGender, setSelectedGender] = useState<ProfileGender>("prefer_not_to_say");
  const [loadingSession, setLoadingSession] = useState(true);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoPreviewMirrored, setPhotoPreviewMirrored] = useState(false);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [videoBlob, setVideoBlob] = useState<Blob | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [videoPreviewMirrored, setVideoPreviewMirrored] = useState(false);
  const [preparingVideoUpload, setPreparingVideoUpload] = useState(false);
  const [videoMimeType, setVideoMimeType] = useState("video/webm");
  const [cameraFacingMode, setCameraFacingMode] = useState<CameraFacingMode>("user");
  const [cameraReady, setCameraReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const browserHasCameraAccess =
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia);
  const browserHasRecorder = typeof window !== "undefined" && typeof MediaRecorder !== "undefined";

  const sessionReady = Boolean(session && session.status === "pending");
  const progressCards = useMemo(
    () => [
      {
        label: "Link",
        detail: token ? "Ready" : "Missing",
        ready: Boolean(token),
      },
      {
        label: "Photo",
        detail: preparingPhoto ? "Optimizing" : photoFile ? "Added" : "Needed",
        ready: Boolean(photoFile) && !preparingPhoto,
      },
      {
        label: "Clip",
        detail: videoBlob ? "Recorded" : "Needed",
        ready: Boolean(videoBlob),
      },
    ],
    [photoFile, preparingPhoto, token, videoBlob],
  );

  useEffect(() => {
    async function loadSession() {
      if (!token) {
        setError("This private verification link is incomplete. Open the latest secure link from your account.");
        setLoadingSession(false);
        return;
      }

      try {
        const response = await fetch(
          `/api/verification/session?sessionId=${encodeURIComponent(sessionId)}&token=${encodeURIComponent(token)}`,
          { cache: "no-store" },
        );
        const data = (await response.json().catch(() => null)) as { error?: string; session?: VerificationSessionSnapshot } | null;

        if (!response.ok || !data?.session) {
          throw new Error(data?.error || "Verification session could not be loaded.");
        }

        setSession(data.session);
        setSelectedGender(data.session.requestedGender as ProfileGender);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Verification session could not be loaded.");
      } finally {
        setLoadingSession(false);
      }
    }

    void loadSession();
  }, [sessionId, token]);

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

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }

    setCameraReady(false);
  }

  function applyPreparedPhoto(file: File, message: string, mirrored = false) {
    if (photoPreview?.startsWith("blob:")) {
      URL.revokeObjectURL(photoPreview);
    }

    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
    setPhotoPreviewMirrored(mirrored);
    setStatusMessage(message);
    setError(null);
  }

  async function startCamera(nextFacingMode: CameraFacingMode = cameraFacingMode) {
    setError(null);

    if (!browserHasCameraAccess) {
      setError("This browser does not expose camera access here. Open the private link on another browser or phone.");
      return;
    }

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
      setStatusMessage("Camera ready. Capture a live photo or record a short clip.");
    } catch {
      setError("Camera access is required for verification. Allow access and try again.");
      setCameraReady(false);
    }
  }

  function recordClip() {
    if (!streamRef.current) {
      setError("Start the camera before recording.");
      return;
    }

    if (!browserHasRecorder) {
      setError("This browser cannot record video here. Upload a short live clip instead.");
      return;
    }

    setError(null);
    setStatusMessage("Recording your live clip...");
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
      setError("This browser could not start live recording. Try the private link on another browser or phone.");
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
      const nextMimeType = recorder.mimeType || recorderMimeType || "video/webm";

      if (chunks.length === 0) {
        setRecording(false);
        setError("The live clip was empty. Please record again.");
        return;
      }

      const nextBlob = new Blob(chunks, { type: nextMimeType });

      if (videoPreviewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(videoPreviewUrl);
      }

      if (nextBlob.size > maxVideoBytes) {
        setVideoBlob(null);
        setVideoPreviewUrl(null);
        setVideoMimeType("video/webm");
        setRecording(false);
        setError("Recorded clip is too large. Record a shorter clip and try again.");
        return;
      }

      setVideoBlob(nextBlob);
      setVideoMimeType(nextMimeType);
      setVideoPreviewMirrored(cameraFacingMode === "user");
      setVideoPreviewUrl(URL.createObjectURL(nextBlob));
      setRecording(false);
      setStatusMessage("Live clip recorded. Review it, then submit.");
    };

    if (recordingTimeoutRef.current) {
      window.clearTimeout(recordingTimeoutRef.current);
    }

    recorder.start();
    recordingTimeoutRef.current = window.setTimeout(() => recorder.stop(), 3200);
  }

  async function capturePhotoFromCamera() {
    if (!sessionReady) {
      setError("This verification session is not active anymore. Return to your account and create a new one.");
      return;
    }

    if (!cameraReady || !liveVideoRef.current) {
      setError("Start the camera first, then capture a live photo.");
      return;
    }

    const video = liveVideoRef.current;
    const width = video.videoWidth;
    const height = video.videoHeight;

    if (!width || !height) {
      setError("Camera preview is not ready yet. Wait a moment and try again.");
      return;
    }

    setPreparingPhoto(true);
    setError(null);
    setStatusMessage("Capturing live photo...");

    try {
      const capturedPhoto = await createNormalizedPhotoFile(video, width, height, "live-camera-photo");

      if (capturedPhoto.size > maxPhotoBytes) {
        throw new Error("Captured photo is too large. Move a little closer and try again.");
      }

      applyPreparedPhoto(capturedPhoto, "Live photo captured. Record the live clip next.", cameraFacingMode === "user");
    } catch (photoError) {
      setError(photoError instanceof Error ? photoError.message : "Live photo could not be captured.");
      setStatusMessage(null);
    } finally {
      setPreparingPhoto(false);
    }
  }

  async function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const nextFile = event.target.files?.[0] ?? null;
    event.target.value = "";

    if (!nextFile) {
      return;
    }

    if (!nextFile.type.startsWith("image/")) {
      setError("Use a valid image file for the verification photo.");
      return;
    }

    if (nextFile.size > maxPhotoInputBytes) {
      setError("Photo file is too large. Keep the original upload under 20 MB.");
      return;
    }

    setPreparingPhoto(true);
    setError(null);
    setStatusMessage("Preparing your photo for secure upload...");

    try {
      const normalizedPhoto = await normalizePhotoFile(nextFile);

      if (normalizedPhoto.size > maxPhotoBytes) {
        throw new Error("Photo is still too large after optimization. Use a slightly smaller image and try again.");
      }

      applyPreparedPhoto(normalizedPhoto, "Photo ready. Record the live clip next.");
    } catch (photoError) {
      setError(
        photoError instanceof Error
          ? `${photoError.message} Use a clear JPG, PNG, WebP, or export the phone photo again.`
          : "Photo could not be prepared. Use a clear JPG, PNG, or WebP image and try again.",
      );
      setStatusMessage(null);
    } finally {
      setPreparingPhoto(false);
    }
  }

  async function handleVideoUploadChange(event: ChangeEvent<HTMLInputElement>) {
    const nextFile = event.target.files?.[0] ?? null;
    event.target.value = "";

    if (!nextFile) {
      return;
    }

    if (!nextFile.type.startsWith("video/")) {
      setError("Use a valid video file for the live clip.");
      return;
    }

    if (nextFile.size > maxVideoBytes) {
      setError("Video file is too large. Keep the clip under 20 MB.");
      return;
    }

    setPreparingVideoUpload(true);
    setError(null);
    setStatusMessage("Preparing uploaded clip...");

    try {
      if (videoPreviewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(videoPreviewUrl);
      }

      setVideoBlob(nextFile);
      setVideoMimeType(nextFile.type || "video/webm");
      setVideoPreviewMirrored(false);
      setVideoPreviewUrl(URL.createObjectURL(nextFile));
      setStatusMessage("Clip ready. Submit when both photo and clip look correct.");
    } catch {
      setError("Uploaded clip could not be prepared. Try another short video.");
      setStatusMessage(null);
    } finally {
      setPreparingVideoUpload(false);
    }
  }

  async function submitVerification() {
    if (!sessionReady) {
      setError("This verification session is not active anymore. Return to your account and create a new one.");
      return;
    }

    if (!photoFile || !videoBlob) {
      setError("Upload one photo and record one live clip before submitting.");
      return;
    }

    if (preparingPhoto) {
      setError("Wait for the photo to finish preparing before submitting.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setStatusMessage("Uploading to the verification service...");

    try {
      const formData = new FormData();
      const normalizedVideoMimeType = videoMimeType || videoBlob.type || "video/webm";
      formData.set("sessionId", sessionId);
      formData.set("token", token);
      formData.set("requestedGender", selectedGender);
      formData.set("photo", photoFile);
      formData.set("video", new File([videoBlob], `live.${getVideoExtension(normalizedVideoMimeType)}`, { type: normalizedVideoMimeType }));
      const controller = new AbortController();
      const timeoutHandle = window.setTimeout(() => controller.abort(), submitRequestTimeoutMs);

      let response: Response;

      try {
        response = await fetch("/api/verification/submit", {
          method: "POST",
          body: formData,
          cache: "no-store",
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeoutHandle);
      }

      const data = (await response.json().catch(() => null)) as
        | {
            error?: string;
            session?: VerificationSessionSnapshot;
          }
        | null;

      if (!response.ok || !data?.session) {
        setSession(data?.session ?? null);
        throw new Error(data?.error || "Verification could not be completed.");
      }

      setSession(data.session);
      setStatusMessage("Verification complete. You can return to your account.");
      stopCamera();
    } catch (submitError) {
      if (submitError instanceof DOMException && submitError.name === "AbortError") {
        setError("Verification server is taking too long. Try again in a few seconds.");
      } else {
        setError(submitError instanceof Error ? submitError.message : "Verification could not be completed.");
      }
      setStatusMessage(null);
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingSession) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <div className="rounded-[2rem] border border-glass-border bg-glass backdrop-blur-xl p-5 text-white shadow-[0_30px_90px_rgba(15,23,42,0.06)]">
          <p className="text-sm font-medium text-muted">Loading your private verification workspace...</p>
        </div>
      </div>
    );
  }

  if (error && !session) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <div className="rounded-[2rem] border border-red-200 bg-red-500/10 p-5 text-red-400 shadow-[0_30px_90px_rgba(15,23,42,0.06)]">
          <p className="text-lg font-semibold">Verification link unavailable</p>
          <p className="mt-3 text-sm leading-7">{error}</p>
          <Link
            href="/account"
            className="mt-6 inline-flex rounded-full bg-brand-pink hover:bg-brand-pink/80 px-5 py-3 text-sm font-semibold text-white"
          >
            Return to account
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
      <div className="grid gap-6 xl:grid-cols-[0.95fr_1.05fr]">
        <section className="rounded-[2rem] border border-glass-border bg-glass backdrop-blur-xl p-4 shadow-[0_30px_90px_rgba(15,23,42,0.06)] sm:p-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#edd7cb] bg-[#fff4ed] px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-brand-cyan">
            <QrCode className="h-4 w-4" />
            Private verification link
          </div>
          <h1 className="mt-5 font-heading text-lg font-semibold tracking-tight text-white font-medium">
            Finish verification.
          </h1>
          <p className="mt-4 text-sm leading-7 text-muted">Upload one photo, record one live clip, and submit.</p>

          <div className="mt-8 grid gap-3">
            {progressCards.map((card) => (
              <div
                key={card.label}
                className={cn(
                  "rounded-[1.4rem] border p-4",
                  card.ready ? "border-emerald-200 bg-emerald-500/10" : "border-glass-border bg-glass backdrop-blur-md",
                )}
              >
                <p className="text-sm font-semibold text-white font-medium">{card.label}</p>
                <p className="mt-2 text-sm text-muted">{card.detail}</p>
              </div>
            ))}
          </div>

          <div className="mt-6 rounded-[1.6rem] border border-glass-border bg-glass backdrop-blur-md p-5">
            <p className="text-sm font-semibold text-white font-medium">Verification state</p>
            <p className="mt-3 text-lg font-semibold text-white font-medium">
              {session?.status === "verified"
                ? "Verified"
                : session?.status === "failed"
                  ? "Needs retry"
                  : session?.status === "expired"
                    ? "Expired"
                    : "Pending"}
            </p>
            <p className="mt-2 text-sm leading-6 text-muted">
              {session?.resultMessage ||
                session?.failureReason ||
                "Upload one photo and one live clip to continue."}
            </p>
          </div>

          {(session?.status === "verified" || session?.status === "failed" || session?.status === "expired") && (
            <div
              className={cn(
                "mt-6 rounded-[1.6rem] border p-5",
                session.status === "verified" ? "border-emerald-200 bg-emerald-500/10" : "border-red-200 bg-red-500/10",
              )}
            >
              <div className="flex items-start gap-3">
                {session.status === "verified" ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-400" />
                ) : (
                  <CircleAlert className="mt-0.5 h-5 w-5 text-red-400" />
                )}
                <div>
                  <p className={cn("text-sm font-semibold", session.status === "verified" ? "text-emerald-800" : "text-red-800")}>
                    {session.status === "verified"
                      ? "Verification completed"
                      : "Go back to your account and start a new secure session"}
                  </p>
                  <p className={cn("mt-2 text-sm leading-6", session.status === "verified" ? "text-emerald-400" : "text-red-400")}>
                    {session.status === "verified"
                      ? "Your account page should update automatically."
                      : session.failureReason || "This private link is no longer active."}
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="space-y-6">
          <div className="rounded-[2rem] border border-glass-border bg-glass backdrop-blur-xl p-4 shadow-[0_30px_90px_rgba(15,23,42,0.06)] sm:p-5">
            <div className="grid gap-5 xl:grid-cols-2">
              <div className="rounded-[1.6rem] border border-glass-border bg-glass backdrop-blur-md p-5">
                <label className="flex items-center gap-2 text-sm font-semibold text-white">
                  <ScanFace className="h-4 w-4 text-brand-pink" />
                  Self-selected gender
                </label>
                <p className="mt-2 text-sm leading-6 text-muted">This value syncs back to your account.</p>
                <select
                  value={selectedGender}
                  onChange={(event) => setSelectedGender(event.target.value as ProfileGender)}
                  disabled={!sessionReady || submitting}
                  className="mt-4 w-full rounded-2xl border border-glass-border bg-glass backdrop-blur-xl px-4 py-3 text-sm text-white outline-none"
                >
                  <option value="woman">Woman</option>
                  <option value="man">Man</option>
                  <option value="non_binary">Non-binary</option>
                  <option value="prefer_not_to_say">Prefer not to say</option>
                </select>
              </div>

              <div className="rounded-[1.6rem] border border-glass-border bg-glass backdrop-blur-md p-5">
                <label className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Upload className="h-4 w-4 text-brand-pink" />
                  Upload one photo
                </label>
                 <p className="mt-2 text-sm leading-6 text-muted">Use a clear front-facing photo. We auto-optimize it to a secure JPG before upload.</p>
                 <input
                   type="file"
                   accept="image/*"
                   onChange={handlePhotoChange}
                   disabled={!sessionReady || submitting || preparingPhoto}
                   className="mt-4 block w-full rounded-2xl border border-dashed border-black/15 bg-glass backdrop-blur-xl px-4 py-3 text-sm text-white/80"
                 />
                <button
                   type="button"
                   onClick={() => {
                     if (cameraReady) {
                       void capturePhotoFromCamera();
                       return;
                     }

                     void startCamera();
                   }}
                   disabled={!sessionReady || submitting || preparingPhoto || !browserHasCameraAccess}
                   className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full border border-glass-border bg-glass backdrop-blur-xl px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10/5 disabled:cursor-not-allowed disabled:opacity-50"
                 >
                   <Camera className="h-4 w-4" />
                   {cameraReady ? "Capture live photo" : "Start camera for live photo"}
                 </button>
                 <p className="mt-3 text-sm leading-6 text-muted">
                   {browserHasCameraAccess
                     ? cameraReady
                       ? "Use the current camera frame as your verification photo."
                       : "Tap once to start the camera, then tap again to capture the live photo."
                     : "This browser does not expose camera capture APIs for live photo verification."}
                 </p>
                 {preparingPhoto ? (
                   <p className="mt-3 flex items-center gap-2 text-sm text-muted">
                     <LoaderCircle className="h-4 w-4 animate-spin" />
                     Optimizing photo...
                   </p>
                 ) : null}
                 {photoPreview ? (
                   <div className="mt-4 flex items-center gap-3 rounded-2xl border border-glass-border bg-glass backdrop-blur-xl p-3">
                     <Image
                       src={photoPreview}
                       alt="Verification photo preview"
                       width={96}
                       height={96}
                       unoptimized
                       className={cn("h-16 w-16 rounded-2xl object-cover", photoPreviewMirrored && "[transform:scaleX(-1)]")}
                     />
                     <div>
                       <p className="text-sm font-semibold text-white font-medium">Photo ready</p>
                       <p className="mt-1 text-sm leading-6 text-muted">You can retake it or continue with the clip.</p>
                     </div>
                   </div>
                 ) : null}
                </div>
             </div>
          </div>

          <div className="rounded-[2rem] border border-glass-border bg-glass backdrop-blur-xl p-4 shadow-[0_30px_90px_rgba(15,23,42,0.06)] sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-white font-medium">Live camera clip</p>
                <p className="mt-2 text-sm leading-6 text-muted">Keep your face centered and well lit.</p>
              </div>
              <div className="rounded-full border border-glass-border bg-glass backdrop-blur-md px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-muted">
                {cameraReady ? "Camera ready" : "Camera idle"}
              </div>
            </div>

            <div className="mx-auto mt-5 max-w-lg overflow-hidden rounded-[1.6rem] border border-glass-border bg-brand-pink hover:bg-brand-pink/80">
              <video
                ref={liveVideoRef}
                autoPlay
                muted
                playsInline
                className={cn("aspect-[3/4] w-full object-cover", cameraFacingMode === "user" && "[transform:scaleX(-1)]")}
              />
            </div>

            <div className="mt-5 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                  onClick={() => {
                    const nextFacingMode = cameraFacingMode === "user" ? "environment" : "user";
                    setCameraFacingMode(nextFacingMode);

                    if (cameraReady) {
                      void startCamera(nextFacingMode);
                    }
                  }}
                disabled={!sessionReady || submitting || !browserHasCameraAccess}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-glass-border bg-glass backdrop-blur-xl px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10/5 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {cameraFacingMode === "user" ? "Use rear camera" : "Use front camera"}
              </button>
              <button
                type="button"
                onClick={() => void startCamera()}
                disabled={!sessionReady || submitting || !browserHasCameraAccess}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-glass-border bg-glass backdrop-blur-xl px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10/5 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Camera className="h-4 w-4" />
                {cameraReady ? "Restart camera" : "Start camera"}
              </button>
              <button
                type="button"
                onClick={recordClip}
                disabled={!sessionReady || !cameraReady || !browserHasRecorder || recording || submitting || preparingPhoto}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-brand-pink hover:bg-brand-pink/80 px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-pink/80 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Video className="h-4 w-4" />
                {recording ? "Recording..." : browserHasRecorder ? "Record short clip" : "Upload clip instead"}
              </button>
            </div>

            <div className="mt-5 rounded-[1.6rem] border border-glass-border bg-glass backdrop-blur-md p-4">
              <p className="text-sm font-semibold text-white font-medium">Upload a clip instead</p>
              <p className="mt-2 text-sm leading-6 text-muted">
                If you already recorded a short live selfie clip, upload it here instead of recording again.
              </p>
              <input
                type="file"
                accept="video/*"
                onChange={handleVideoUploadChange}
                disabled={!sessionReady || submitting || recording || preparingPhoto || preparingVideoUpload}
                className="mt-4 block w-full rounded-2xl border border-dashed border-black/15 bg-glass backdrop-blur-xl px-4 py-3 text-sm text-white/80"
              />
              {preparingVideoUpload ? (
                <p className="mt-3 flex items-center gap-2 text-sm text-muted">
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  Preparing uploaded clip...
                </p>
              ) : null}
            </div>

            {videoPreviewUrl ? (
              <div className="mt-5 rounded-[1.6rem] border border-glass-border bg-glass backdrop-blur-md p-4">
                <p className="text-sm font-semibold text-white font-medium">Recorded clip</p>
                <video
                  src={videoPreviewUrl}
                  controls
                  className={cn(
                    "mx-auto mt-3 aspect-[3/4] max-w-lg w-full rounded-[1.3rem] object-cover",
                    videoPreviewMirrored && "[transform:scaleX(-1)]",
                  )}
                />
              </div>
            ) : null}

            <button
              type="button"
              onClick={submitVerification}
              disabled={!sessionReady || !photoFile || !videoBlob || submitting || preparingPhoto || preparingVideoUpload}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#d06242] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#bf5537] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ScanFace className="h-4 w-4" />}
              {submitting ? "Verifying..." : "Submit secure verification"}
            </button>
          </div>

          {error ? (
            <div className="rounded-[1.6rem] border border-red-200 bg-red-500/10 px-5 py-4 text-sm text-red-400">
              {error}
            </div>
          ) : null}

          {statusMessage ? (
            <div className="rounded-[1.6rem] border border-glass-border bg-slate-50 px-5 py-4 text-sm text-white/80">
              {statusMessage}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
