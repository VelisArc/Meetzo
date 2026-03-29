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

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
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
  const [videoBlob, setVideoBlob] = useState<Blob | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const browserHasCameraApis =
    typeof window !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  const sessionReady = Boolean(session && session.status === "pending");
  const progressCards = useMemo(
    () => [
      {
        label: "Private link",
        detail: token ? "Secure session attached" : "Missing secure token",
        ready: Boolean(token),
      },
      {
        label: "Photo",
        detail: photoFile ? "Uploaded" : "Still needed",
        ready: Boolean(photoFile),
      },
      {
        label: "Live clip",
        detail: videoBlob ? "Recorded" : "Still needed",
        ready: Boolean(videoBlob),
      },
    ],
    [photoFile, token, videoBlob],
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

  async function startCamera() {
    setError(null);

    if (!browserHasCameraApis) {
      setError("This browser does not support live recording. Open the private link on a newer phone browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: "user",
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
      setStatusMessage("Camera ready. Keep your face in the frame and record a short live clip.");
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

    setError(null);
    setStatusMessage("Recording your live clip...");
    setRecording(true);

    const chunks: BlobPart[] = [];
    const recorder = new MediaRecorder(streamRef.current, {
      mimeType: MediaRecorder.isTypeSupported("video/webm") ? "video/webm" : undefined,
    });

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        chunks.push(event.data);
      }
    };

    recorder.onstop = () => {
      const nextBlob = new Blob(chunks, { type: "video/webm" });

      if (videoPreviewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(videoPreviewUrl);
      }

      setVideoBlob(nextBlob);
      setVideoPreviewUrl(URL.createObjectURL(nextBlob));
      setRecording(false);
      setStatusMessage("Live clip recorded. Review it once, then submit.");
    };

    recorder.start();
    recordingTimeoutRef.current = window.setTimeout(() => recorder.stop(), 3200);
  }

  function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const nextFile = event.target.files?.[0] ?? null;

    if (!nextFile) {
      return;
    }

    if (photoPreview?.startsWith("blob:")) {
      URL.revokeObjectURL(photoPreview);
    }

    setPhotoFile(nextFile);
    setPhotoPreview(URL.createObjectURL(nextFile));
    setStatusMessage("Photo attached. Record the live clip next.");
    setError(null);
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

    setSubmitting(true);
    setError(null);
    setStatusMessage("Uploading to the cloud verification service...");

    try {
      const formData = new FormData();
      formData.set("sessionId", sessionId);
      formData.set("token", token);
      formData.set("requestedGender", selectedGender);
      formData.set("photo", photoFile);
      formData.set("video", new File([videoBlob], "live.webm", { type: "video/webm" }));

      const response = await fetch("/api/verification/submit", {
        method: "POST",
        body: formData,
      });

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
      setError(submitError instanceof Error ? submitError.message : "Verification could not be completed.");
      setStatusMessage(null);
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingSession) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <div className="rounded-[2rem] border border-black/10 bg-white p-8 text-slate-900 shadow-[0_30px_90px_rgba(15,23,42,0.06)]">
          <p className="text-sm font-medium text-slate-500">Loading your private verification workspace...</p>
        </div>
      </div>
    );
  }

  if (error && !session) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <div className="rounded-[2rem] border border-red-200 bg-red-50 p-8 text-red-700 shadow-[0_30px_90px_rgba(15,23,42,0.06)]">
          <p className="text-lg font-semibold">Verification link unavailable</p>
          <p className="mt-3 text-sm leading-7">{error}</p>
          <Link
            href="/account"
            className="mt-6 inline-flex rounded-full bg-slate-950 px-5 py-3 text-sm font-semibold text-white"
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
        <section className="rounded-[2rem] border border-black/10 bg-white p-6 shadow-[0_30px_90px_rgba(15,23,42,0.06)] sm:p-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#edd7cb] bg-[#fff4ed] px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#ab5a3c]">
            <QrCode className="h-4 w-4" />
            Private verification link
          </div>
          <h1 className="mt-5 font-heading text-4xl font-semibold tracking-tight text-slate-950">
            Finish identity verification securely.
          </h1>
          <p className="mt-4 text-sm leading-7 text-slate-600">
            Yeh page QR ya private link se khola gaya hai. Photo aur live clip backend par process honge, aur raw media
            verification ke baad delete kar diya jayega.
          </p>

          <div className="mt-8 grid gap-3">
            {progressCards.map((card) => (
              <div
                key={card.label}
                className={cn(
                  "rounded-[1.4rem] border p-4",
                  card.ready ? "border-emerald-200 bg-emerald-50/70" : "border-black/10 bg-[#fcfaf7]",
                )}
              >
                <p className="text-sm font-semibold text-slate-950">{card.label}</p>
                <p className="mt-2 text-sm text-slate-600">{card.detail}</p>
              </div>
            ))}
          </div>

          <div className="mt-6 rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-5">
            <p className="text-sm font-semibold text-slate-950">Verification state</p>
            <p className="mt-3 text-2xl font-semibold text-slate-950">
              {session?.status === "verified"
                ? "Verified"
                : session?.status === "failed"
                  ? "Needs retry"
                  : session?.status === "expired"
                    ? "Expired"
                    : "Pending"}
            </p>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              {session?.resultMessage ||
                session?.failureReason ||
                "Upload one photo and one live clip to finish the identity check."}
            </p>
          </div>

          {(session?.status === "verified" || session?.status === "failed" || session?.status === "expired") && (
            <div
              className={cn(
                "mt-6 rounded-[1.6rem] border p-5",
                session.status === "verified" ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50",
              )}
            >
              <div className="flex items-start gap-3">
                {session.status === "verified" ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-700" />
                ) : (
                  <CircleAlert className="mt-0.5 h-5 w-5 text-red-700" />
                )}
                <div>
                  <p className={cn("text-sm font-semibold", session.status === "verified" ? "text-emerald-800" : "text-red-800")}>
                    {session.status === "verified"
                      ? "Verification completed"
                      : "Go back to your account and start a new secure session"}
                  </p>
                  <p className={cn("mt-2 text-sm leading-6", session.status === "verified" ? "text-emerald-700" : "text-red-700")}>
                    {session.status === "verified"
                      ? "Your desktop account page should update automatically."
                      : session.failureReason || "This private link is no longer active."}
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="space-y-6">
          <div className="rounded-[2rem] border border-black/10 bg-white p-6 shadow-[0_30px_90px_rgba(15,23,42,0.06)] sm:p-8">
            <div className="grid gap-5 xl:grid-cols-2">
              <div className="rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-5">
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <ScanFace className="h-4 w-4 text-[#d06242]" />
                  Self-selected gender
                </label>
                <p className="mt-2 text-sm leading-6 text-slate-600">This value travels back to your account profile.</p>
                <select
                  value={selectedGender}
                  onChange={(event) => setSelectedGender(event.target.value as ProfileGender)}
                  disabled={!sessionReady || submitting}
                  className="mt-4 w-full rounded-2xl border border-black/10 bg-white px-4 py-3 text-sm text-slate-900 outline-none"
                >
                  <option value="woman">Woman</option>
                  <option value="man">Man</option>
                  <option value="non_binary">Non-binary</option>
                  <option value="prefer_not_to_say">Prefer not to say</option>
                </select>
              </div>

              <div className="rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-5">
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Upload className="h-4 w-4 text-[#d06242]" />
                  Upload one photo
                </label>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Use a recent, front-facing photo with a clearly visible face.
                </p>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoChange}
                  disabled={!sessionReady || submitting}
                  className="mt-4 block w-full rounded-2xl border border-dashed border-black/15 bg-white px-4 py-3 text-sm text-slate-700"
                />
              </div>
            </div>

            {photoPreview ? (
              <div className="mt-5 rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-4">
                <p className="text-sm font-semibold text-slate-950">Photo preview</p>
                <Image
                  src={photoPreview}
                  alt="Verification photo preview"
                  width={960}
                  height={720}
                  unoptimized
                  className="mt-3 h-64 w-full rounded-[1.3rem] object-cover"
                />
              </div>
            ) : null}
          </div>

          <div className="rounded-[2rem] border border-black/10 bg-white p-6 shadow-[0_30px_90px_rgba(15,23,42,0.06)] sm:p-8">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-950">Live camera clip</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  The recording area is wider now so face framing feels more natural on desktop and mobile.
                </p>
              </div>
              <div className="rounded-full border border-black/10 bg-[#fcfaf7] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                {cameraReady ? "Camera ready" : "Camera idle"}
              </div>
            </div>

            <div className="mt-5 overflow-hidden rounded-[1.6rem] border border-black/10 bg-slate-950">
              <video ref={liveVideoRef} autoPlay muted playsInline className="aspect-[4/3] w-full object-cover" />
            </div>

            <div className="mt-5 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={startCamera}
                disabled={!sessionReady || submitting || !browserHasCameraApis}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-black/10 bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Camera className="h-4 w-4" />
                {cameraReady ? "Restart camera" : "Start camera"}
              </button>
              <button
                type="button"
                onClick={recordClip}
                disabled={!sessionReady || !cameraReady || recording || submitting}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Video className="h-4 w-4" />
                {recording ? "Recording..." : "Record 3 second clip"}
              </button>
            </div>

            {videoPreviewUrl ? (
              <div className="mt-5 rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-4">
                <p className="text-sm font-semibold text-slate-950">Recorded clip</p>
                <video src={videoPreviewUrl} controls className="mt-3 aspect-[4/3] w-full rounded-[1.3rem] object-cover" />
              </div>
            ) : null}

            <button
              type="button"
              onClick={submitVerification}
              disabled={!sessionReady || !photoFile || !videoBlob || submitting}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#d06242] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#bf5537] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ScanFace className="h-4 w-4" />}
              {submitting ? "Verifying..." : "Submit secure verification"}
            </button>
          </div>

          {error ? (
            <div className="rounded-[1.6rem] border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700">
              {error}
            </div>
          ) : null}

          {statusMessage ? (
            <div className="rounded-[1.6rem] border border-black/10 bg-slate-50 px-5 py-4 text-sm text-slate-700">
              {statusMessage}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
