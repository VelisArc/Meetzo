"use client";

import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { Camera, CircleAlert, LoaderCircle, ScanFace, Upload, Video } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import { storage } from "@/lib/firebase";
import { verifyUploadedIdentity } from "@/lib/face-verification";
import { genderOptions, type ProfileGender, type UserProfile } from "@/types/profile";

type IdentityVerificationStudioProps = {
  uid: string;
  profile: UserProfile;
  onProfileUpdate: (changes: Partial<UserProfile>) => Promise<UserProfile | null>;
};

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

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (photoPreview?.startsWith("blob:")) {
        URL.revokeObjectURL(photoPreview);
      }
      if (videoPreviewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(videoPreviewUrl);
      }
    };
  }, [photoPreview, videoPreviewUrl]);

  async function startCamera() {
    setError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 960 },
          height: { ideal: 720 },
          facingMode: "user",
        },
        audio: false,
      });

      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = stream;

      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
      }

      setCameraReady(true);
    } catch {
      setError("Camera access denied. Allow access and try again.");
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
      setStatusMessage("Live clip recorded. You can now submit verification.");
    };

    recorder.start();
    window.setTimeout(() => recorder.stop(), 2600);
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
    setStatusMessage("Photo selected. Record a live clip to continue.");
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

      setStatusMessage("Identity verification complete. Your profile photo is now locked to this verified identity.");
    } catch (submissionError) {
      setError(submissionError instanceof Error ? submissionError.message : "Verification failed unexpectedly.");
      setStatusMessage(null);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rounded-[2rem] border border-black/10 bg-white p-6 shadow-[0_24px_80px_rgba(15,23,42,0.06)] md:p-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[#f2ddd3] bg-[#fff4ed] px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#ab5a3c]">
            <ScanFace className="h-4 w-4" />
            Identity verification
          </div>
          <h2 className="mt-4 font-heading text-3xl font-semibold tracking-tight text-slate-950">
            Verify with one photo and one live camera clip
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-600">
            We use a local open-source face match in your browser to compare your uploaded photo against your live
            clip. We do not use AI to infer or validate your gender from your face.
          </p>
        </div>
        <div className="rounded-3xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
          {profile.moderationStatus === "banned"
            ? "Account blocked"
            : profile.moderationStatus === "verification_suspended"
              ? "Verification suspended"
              : profile.isVerified
                ? "Verified profile photo is locked"
                : "Verification required before chat"}
        </div>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
        <div className="space-y-5">
          <div className="rounded-[1.5rem] border border-black/10 bg-[#faf8f5] p-5">
            <label className="block text-sm font-semibold text-slate-900">Profile gender</label>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              This is self-selected and powers the girls or boys filter. It is stored with your verification record.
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

          <div className="rounded-[1.5rem] border border-black/10 bg-[#faf8f5] p-5">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Upload className="h-4 w-4 text-[#d06242]" />
              Upload one clear photo
            </label>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Use a recent front-facing photo with only your face visible. This photo becomes your locked profile
              photo after verification.
            </p>
            <input
              type="file"
              accept="image/*"
              onChange={handlePhotoChange}
              disabled={verificationBlocked}
              className="mt-4 block w-full rounded-2xl border border-dashed border-black/15 bg-white px-4 py-3 text-sm text-slate-700"
            />
            {photoPreview ? (
              <div className="mt-4 overflow-hidden rounded-[1.5rem] border border-black/10 bg-white p-3">
                <Image
                  src={photoPreview}
                  alt="Verification preview"
                  width={800}
                  height={640}
                  unoptimized
                  className="h-64 w-full rounded-2xl object-cover"
                />
              </div>
            ) : null}
          </div>
        </div>

        <div className="space-y-5">
          <div className="rounded-[1.5rem] border border-black/10 bg-[#faf8f5] p-5">
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Camera className="h-4 w-4 text-[#d06242]" />
              Record a live camera clip
            </label>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Start the front camera, look into the lens, and record a short clip so the local face matcher can verify
              that the live face matches the uploaded photo.
            </p>

            <div className="mt-4 overflow-hidden rounded-[1.5rem] border border-black/10 bg-slate-950">
              <video ref={liveVideoRef} autoPlay muted playsInline className="aspect-[4/3] w-full object-cover" />
            </div>

            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={startCamera}
                disabled={verificationBlocked}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-black/10 bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-50"
              >
                <Camera className="h-4 w-4" />
                {cameraReady ? "Restart camera" : "Start camera"}
              </button>
              <button
                type="button"
                disabled={!cameraReady || recording || verificationBlocked}
                onClick={recordClip}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Video className="h-4 w-4" />
                {recording ? "Recording..." : "Record 3 second clip"}
              </button>
            </div>

            {videoPreviewUrl ? (
              <div className="mt-4 rounded-[1.5rem] border border-black/10 bg-white p-3">
                <video src={videoPreviewUrl} controls className="aspect-[4/3] w-full rounded-2xl object-cover" />
              </div>
            ) : null}
          </div>

          <div className="rounded-[1.5rem] border border-[#ecd4ca] bg-[#fff6f1] p-5 text-sm leading-6 text-[#7b4a38]">
            <div className="flex items-start gap-3">
              <CircleAlert className="mt-0.5 h-5 w-5 shrink-0" />
              <p>
                Your profile photo cannot be edited directly after verification. If you want to replace it later, you
                must complete this identity verification flow again with a new photo and a new live clip.
              </p>
            </div>
          </div>
        </div>
      </div>

      {error ? (
        <div className="mt-6 rounded-[1.5rem] border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-700">{error}</div>
      ) : null}

      {statusMessage ? (
        <div className="mt-6 rounded-[1.5rem] border border-black/10 bg-slate-50 px-4 py-4 text-sm text-slate-700">
          {statusMessage}
        </div>
      ) : null}

      {verificationBlocked ? (
        <div className="mt-6 rounded-[1.5rem] border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-700">
          Premium-member moderation reports have placed this account under review, so verification tools are currently
          disabled.
        </div>
      ) : null}

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm leading-6 text-slate-500">
          Verification runs locally in the browser first, then the approved photo and live clip are uploaded to your
          Firebase project for recordkeeping.
        </p>
        <button
          type="button"
          disabled={submitting || !photoFile || !videoBlob || verificationBlocked}
          onClick={submitVerification}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-[#d06242] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#bf5537] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ScanFace className="h-4 w-4" />}
          {profile.isVerified ? "Re-run verification" : "Verify identity"}
        </button>
      </div>
    </div>
  );
}
