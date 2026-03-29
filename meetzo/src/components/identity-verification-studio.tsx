"use client";

import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { Camera, CircleAlert, LoaderCircle, ScanFace, ShieldCheck, Upload, Video } from "lucide-react";
import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";

import { storage } from "@/lib/firebase";
import { verifyUploadedIdentity } from "@/lib/face-verification";
import { genderOptions, type ProfileGender, type UserProfile } from "@/types/profile";

type IdentityVerificationStudioProps = {
  uid: string;
  profile: UserProfile;
  onProfileUpdate: (changes: Partial<UserProfile>) => Promise<UserProfile | null>;
};

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function fileExtension(file: File) {
  const fileNameExtension = file.name.split(".").pop()?.toLowerCase();

  if (fileNameExtension) {
    return fileNameExtension;
  }

  if (file.type.includes("png")) {
    return "png";
  }

  return "jpg";
}

export function IdentityVerificationStudio({
  uid,
  profile,
  onProfileUpdate,
}: IdentityVerificationStudioProps) {
  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordingTimeoutRef = useRef<number | null>(null);
  const [selectedGender, setSelectedGender] = useState<ProfileGender>(profile.gender ?? "prefer_not_to_say");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(profile.avatarUrl);
  const [videoBlob, setVideoBlob] = useState<Blob | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const verificationBlocked = profile.moderationStatus !== "clear";
  const browserHasCameraApis =
    typeof window !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  useEffect(() => {
    setSelectedGender(profile.gender ?? "prefer_not_to_say");
  }, [profile.gender]);

  useEffect(() => {
    if (!photoFile) {
      setPhotoPreview(profile.avatarUrl);
    }
  }, [photoFile, profile.avatarUrl]);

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

  const verificationSteps = useMemo(
    () => [
      {
        id: "profile",
        title: "Choose profile gender",
        ready: Boolean(selectedGender),
        detail: "This is self-selected and controls premium girls or boys filters.",
      },
      {
        id: "photo",
        title: "Upload a clear photo",
        ready: Boolean(photoFile || profile.avatarUrl),
        detail: "Use a front-facing recent image with one visible face.",
      },
      {
        id: "video",
        title: "Record a live clip",
        ready: Boolean(videoBlob || profile.verificationVideoUrl),
        detail: "A short front-camera clip helps the local face matcher compare both captures.",
      },
    ],
    [photoFile, profile.avatarUrl, profile.verificationVideoUrl, selectedGender, videoBlob],
  );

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
      setError("This browser does not support the required live camera recording APIs.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 960 },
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
      setStatusMessage("Camera ready. Record a short clip when you are centered in frame.");
    } catch {
      setError("Camera access denied. Allow access and try again.");
      setCameraReady(false);
    }
  }

  async function recordClip() {
    if (!streamRef.current) {
      setError("Start the camera before recording a live verification clip.");
      return;
    }

    setError(null);
    setStatusMessage("Recording a short live verification clip...");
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
      const nextVideoBlob = new Blob(chunks, { type: "video/webm" });

      if (videoPreviewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(videoPreviewUrl);
      }

      setVideoBlob(nextVideoBlob);
      setVideoPreviewUrl(URL.createObjectURL(nextVideoBlob));
      setRecording(false);
      setStatusMessage("Live clip recorded. Submit verification when both captures look correct.");
    };

    recorder.start();
    recordingTimeoutRef.current = window.setTimeout(() => recorder.stop(), 2600);
  }

  async function handlePhotoChange(event: React.ChangeEvent<HTMLInputElement>) {
    const nextFile = event.target.files?.[0] ?? null;

    if (!nextFile) {
      return;
    }

    if (photoPreview?.startsWith("blob:")) {
      URL.revokeObjectURL(photoPreview);
    }

    setPhotoFile(nextFile);
    setPhotoPreview(URL.createObjectURL(nextFile));
    setStatusMessage("Photo selected. Start the live camera step next.");
    setError(null);
  }

  async function submitVerification() {
    if (verificationBlocked) {
      setError("Verification is currently blocked on this account. Contact support to continue.");
      return;
    }

    if (!photoFile) {
      setError("Upload a clear front-facing photo first.");
      return;
    }

    if (!videoBlob) {
      setError("Record a live camera clip before submitting.");
      return;
    }

    if (!storage) {
      setError("Firebase Storage is not configured.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setStatusMessage("Running local face match on your device...");

    try {
      const result = await verifyUploadedIdentity(photoFile, videoBlob);

      if (!result.success) {
        if (!profile.isVerified) {
          await onProfileUpdate({
            gender: selectedGender,
            verificationStatus: "failed",
            verificationNote: result.message,
            verificationConfidence: result.bestDistance,
          });
        }

        setError(result.message);
        setStatusMessage(null);
        return;
      }

      const stamp = Date.now();
      const photoStorageRef = ref(storage, `users/${uid}/identity/${stamp}-verified.${fileExtension(photoFile)}`);
      const videoStorageRef = ref(storage, `users/${uid}/identity/${stamp}-live.webm`);

      await uploadBytes(photoStorageRef, photoFile, { contentType: photoFile.type || "image/jpeg" });
      await uploadBytes(videoStorageRef, videoBlob, { contentType: "video/webm" });

      const avatarUrl = await getDownloadURL(photoStorageRef);
      const videoUrl = await getDownloadURL(videoStorageRef);

      await onProfileUpdate({
        gender: selectedGender,
        avatarUrl,
        avatarLocked: true,
        isVerified: true,
        verificationStatus: "verified",
        verificationMethod: "local_face_match",
        verificationNote: "Photo and live camera clip matched locally before upload.",
        verificationConfidence: result.bestDistance,
        verificationCompletedAt: new Date().toISOString(),
        verificationPhotoPath: photoStorageRef.fullPath,
        verificationVideoPath: videoStorageRef.fullPath,
        verificationVideoUrl: videoUrl,
      });

      stopCamera();
      if (videoPreviewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(videoPreviewUrl);
      }

      setPhotoFile(null);
      setVideoBlob(null);
      setVideoPreviewUrl(null);
      setPhotoPreview(avatarUrl);
      setStatusMessage("Identity verification complete. Your profile photo is now locked to this verified identity.");
    } catch (submissionError) {
      setError(submissionError instanceof Error ? submissionError.message : "Verification failed unexpectedly.");
      setStatusMessage(null);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-[2rem] border border-black/10 bg-white shadow-[0_30px_90px_rgba(15,23,42,0.06)]">
        <div className="grid gap-6 border-b border-black/10 bg-[radial-gradient(circle_at_top_left,_rgba(208,98,66,0.12),_transparent_34%),linear-gradient(180deg,#fffaf6_0%,#ffffff_100%)] px-6 py-7 sm:px-8 xl:grid-cols-[1.04fr_0.96fr]">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#f2ddd3] bg-white/90 px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#ab5a3c]">
              <ScanFace className="h-4 w-4" />
              Identity verification workspace
            </div>
            <h2 className="mt-4 max-w-2xl font-heading text-4xl font-semibold tracking-tight text-slate-950">
              A cleaner step-by-step flow for your verified identity.
            </h2>
            <p className="mt-4 max-w-2xl text-sm leading-7 text-slate-600">
              Verification ko smaller steps me split kiya gaya hai so upload, camera, and review ek hi jagah clearly
              manage ho saken. Face matching browser me locally run hota hai before upload.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-1">
            <div className="rounded-[1.5rem] border border-black/10 bg-white/90 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Current state</p>
              <p className="mt-3 text-lg font-semibold text-slate-950">
                {profile.moderationStatus === "banned"
                  ? "Account blocked"
                  : profile.moderationStatus === "verification_suspended"
                    ? "Suspended"
                    : profile.isVerified
                      ? "Verified"
                      : "Verification pending"}
              </p>
            </div>
            <div className="rounded-[1.5rem] border border-black/10 bg-white/90 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Avatar rule</p>
              <p className="mt-3 text-lg font-semibold text-slate-950">{profile.avatarLocked ? "Locked" : "Will lock"}</p>
            </div>
            <div className="rounded-[1.5rem] border border-black/10 bg-white/90 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Model behavior</p>
              <p className="mt-3 text-lg font-semibold text-slate-950">Local match only</p>
            </div>
          </div>
        </div>

        <div className="px-6 py-6 sm:px-8">
          <div className="grid gap-4 lg:grid-cols-3">
            {verificationSteps.map((step, index) => (
              <div
                key={step.id}
                className={cn(
                  "rounded-[1.5rem] border p-5",
                  step.ready ? "border-emerald-200 bg-emerald-50/70" : "border-black/10 bg-[#fcfaf7]",
                )}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={cn(
                      "flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold",
                      step.ready ? "bg-emerald-100 text-emerald-700" : "bg-white text-slate-700",
                    )}
                  >
                    {index + 1}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-950">{step.title}</p>
                    <p className="text-xs uppercase tracking-[0.18em] text-slate-500">
                      {step.ready ? "Ready" : "Pending"}
                    </p>
                  </div>
                </div>
                <p className="mt-3 text-sm leading-6 text-slate-600">{step.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="grid gap-6 2xl:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-6">
          <section className="rounded-[2rem] border border-black/10 bg-white p-6 shadow-[0_30px_90px_rgba(15,23,42,0.06)] sm:p-8">
            <div className="grid gap-5 xl:grid-cols-2">
              <div className="rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-5">
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <ShieldCheck className="h-4 w-4 text-[#d06242]" />
                  Profile gender
                </label>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  This is self-selected and stored alongside the verification record.
                </p>
                <select
                  value={selectedGender}
                  onChange={(event) => setSelectedGender(event.target.value as ProfileGender)}
                  disabled={verificationBlocked}
                  className="mt-4 w-full rounded-2xl border border-black/10 bg-white px-4 py-3 text-base text-slate-900 outline-none ring-0 transition focus:border-[#e6b29d] sm:text-sm"
                >
                  {genderOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-5">
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Upload className="h-4 w-4 text-[#d06242]" />
                  Upload one clear photo
                </label>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Use a recent front-facing photo. This becomes your locked profile photo after approval.
                </p>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoChange}
                  disabled={verificationBlocked}
                  className="mt-4 block w-full rounded-2xl border border-dashed border-black/15 bg-white px-4 py-3 text-sm text-slate-700"
                />
              </div>
            </div>

            {photoPreview ? (
              <div className="mt-5 overflow-hidden rounded-[1.7rem] border border-black/10 bg-[#fcfaf7] p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-950">Photo preview</p>
                    <p className="text-sm text-slate-500">Check lighting and framing before you continue.</p>
                  </div>
                  <div className="rounded-full border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                    {profile.avatarLocked ? "Locked identity" : "Pending"}
                  </div>
                </div>
                <Image
                  src={photoPreview}
                  alt="Verification preview"
                  width={1000}
                  height={760}
                  unoptimized
                  className="h-72 w-full rounded-[1.35rem] object-cover"
                />
              </div>
            ) : null}
          </section>

          <section className="rounded-[2rem] border border-black/10 bg-white p-6 shadow-[0_30px_90px_rgba(15,23,42,0.06)] sm:p-8">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Camera className="h-4 w-4 text-[#d06242]" />
                  Record a live camera clip
                </label>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Start the front camera, stay centered, then record a short live clip for local comparison.
                </p>
              </div>
              <div className="rounded-full border border-black/10 bg-[#fcfaf7] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                {cameraReady ? "Camera ready" : "Camera idle"}
              </div>
            </div>

            <div className="mt-5 overflow-hidden rounded-[1.7rem] border border-black/10 bg-slate-950">
              <video ref={liveVideoRef} autoPlay muted playsInline className="aspect-[16/10] w-full object-cover" />
            </div>

            <div className="mt-5 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={startCamera}
                disabled={verificationBlocked || !browserHasCameraApis}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-black/10 bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Camera className="h-4 w-4" />
                {cameraReady ? "Restart camera" : "Start camera"}
              </button>
              <button
                type="button"
                onClick={recordClip}
                disabled={!cameraReady || recording || verificationBlocked}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Video className="h-4 w-4" />
                {recording ? "Recording..." : "Record 3 second clip"}
              </button>
            </div>

            {videoPreviewUrl ? (
              <div className="mt-5 rounded-[1.7rem] border border-black/10 bg-[#fcfaf7] p-4">
                <div className="mb-3">
                  <p className="text-sm font-semibold text-slate-950">Recorded clip</p>
                  <p className="text-sm text-slate-500">Replay once before you submit verification.</p>
                </div>
                <video src={videoPreviewUrl} controls className="aspect-[16/10] w-full rounded-[1.35rem] object-cover" />
              </div>
            ) : null}
          </section>
        </div>

        <div className="space-y-6">
          <section className="rounded-[2rem] border border-black/10 bg-white p-6 shadow-[0_30px_90px_rgba(15,23,42,0.06)] sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Before you submit</p>
            <div className="mt-5 space-y-4">
              <div className="rounded-[1.5rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-sm font-semibold text-slate-950">Matching rule</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  We compare your uploaded photo against the live clip locally in the browser before upload.
                </p>
              </div>
              <div className="rounded-[1.5rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-sm font-semibold text-slate-950">Avatar lock</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Once verified, your profile photo cannot be edited directly. A new photo requires a full rerun.
                </p>
              </div>
              <div className="rounded-[1.5rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-sm font-semibold text-slate-950">Current verification note</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {profile.verificationNote || "No note recorded yet. Submit a clean verification to generate one."}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={submitting || !photoFile || !videoBlob || verificationBlocked}
              onClick={submitVerification}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#d06242] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#bf5537] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ScanFace className="h-4 w-4" />}
              {profile.isVerified ? "Re-run verification" : "Verify identity"}
            </button>
          </section>

          {error ? (
            <section className="rounded-[1.7rem] border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700 shadow-[0_20px_60px_rgba(15,23,42,0.04)]">
              {error}
            </section>
          ) : null}

          {statusMessage ? (
            <section className="rounded-[1.7rem] border border-black/10 bg-slate-50 px-5 py-4 text-sm text-slate-700 shadow-[0_20px_60px_rgba(15,23,42,0.04)]">
              {statusMessage}
            </section>
          ) : null}

          {verificationBlocked ? (
            <section className="rounded-[1.7rem] border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700 shadow-[0_20px_60px_rgba(15,23,42,0.04)]">
              Premium-member moderation reports have placed this account under review, so verification tools are
              currently disabled.
            </section>
          ) : null}

          <section className="rounded-[1.7rem] border border-[#ecd4ca] bg-[#fff6f1] p-5 text-sm leading-6 text-[#7b4a38] shadow-[0_20px_60px_rgba(15,23,42,0.04)]">
            <div className="flex items-start gap-3">
              <CircleAlert className="mt-0.5 h-5 w-5 shrink-0" />
              <p>
                Verification runs locally in the browser first, then only the approved photo and live clip are uploaded
                to your Firebase project for recordkeeping.
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
