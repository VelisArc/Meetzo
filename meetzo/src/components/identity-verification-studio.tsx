"use client";

import {
  Camera,
  CheckCircle2,
  CircleAlert,
  Copy,
  LoaderCircle,
  RefreshCcw,
  ScanFace,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from "lucide-react";
import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";

import { genderOptions, type ProfileGender, type UserProfile } from "@/types/profile";
import type { VerificationSessionSnapshot } from "@/types/verification";

type IdentityVerificationStudioProps = {
  uid: string;
  profile: UserProfile;
  onProfileUpdate: (changes: Partial<UserProfile>) => Promise<UserProfile | null>;
  onRefreshProfile: () => Promise<UserProfile | null>;
};

type VerificationGenderChoice = ProfileGender | "";

type StoredVerificationSession = {
  pageUrl: string | null;
  qrCodeDataUrl: string | null;
  session: VerificationSessionSnapshot | null;
};

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function formatSessionTime(value: string | null) {
  if (!value) {
    return "Not available";
  }

  const parsed = Date.parse(value);

  if (Number.isNaN(parsed)) {
    return "Not available";
  }

  return new Date(parsed).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

const sessionRequestTimeoutMs = 8000;

export function IdentityVerificationStudio({
  uid,
  profile,
  onProfileUpdate,
  onRefreshProfile,
}: IdentityVerificationStudioProps) {
  const storageKey = `meetzo:verification-session:${uid}`;
  const [selectedGender, setSelectedGender] = useState<VerificationGenderChoice>(profile.gender ?? "");
  const [session, setSession] = useState<VerificationSessionSnapshot | null>(null);
  const [sessionLink, setSessionLink] = useState<string | null>(null);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string | null>(null);
  const [creatingSession, setCreatingSession] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshedSessionRef = useRef<string | null>(null);
  const copyTimeoutRef = useRef<number | null>(null);

  const verificationBlocked = profile.moderationStatus !== "clear";
  const browserHasCameraAccess =
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia);

  useEffect(() => {
    setSelectedGender(profile.gender ?? "");
  }, [profile.gender]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    try {
      const raw = window.localStorage.getItem(storageKey);

      if (!raw) {
        return;
      }

      const parsed = JSON.parse(raw) as StoredVerificationSession;
      setSession(parsed.session ?? null);
      setSessionLink(typeof parsed.pageUrl === "string" ? parsed.pageUrl : null);
      setQrCodeDataUrl(typeof parsed.qrCodeDataUrl === "string" ? parsed.qrCodeDataUrl : null);

      if (parsed.session?.requestedGender) {
        setSelectedGender(parsed.session.requestedGender);
      }
    } catch {
      // Ignore unreadable cached verification payloads.
    }
  }, [storageKey]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    if (!session && !sessionLink && !qrCodeDataUrl) {
      window.localStorage.removeItem(storageKey);
      return;
    }

    const payload: StoredVerificationSession = {
      pageUrl: sessionLink,
      qrCodeDataUrl,
      session,
    };

    window.localStorage.setItem(storageKey, JSON.stringify(payload));
  }, [qrCodeDataUrl, session, sessionLink, storageKey]);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) {
        window.clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!session?.id || session.status !== "pending") {
      return;
    }

    const interval = window.setInterval(async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }

      try {
        const response = await fetch(
          `/api/verification/session?sessionId=${encodeURIComponent(session.id)}&uid=${encodeURIComponent(uid)}`,
          { cache: "no-store" },
        );
        const data = (await response.json().catch(() => null)) as
          | {
              error?: string;
              session?: VerificationSessionSnapshot;
            }
          | null;

        if (!response.ok || !data?.session) {
          return;
        }

        setSession(data.session);
      } catch {
        // Keep the UI stable while polling.
      }
    }, 3000);

    return () => window.clearInterval(interval);
  }, [session?.id, session?.status, uid]);

  useEffect(() => {
    if (!session || refreshedSessionRef.current === session.id) {
      return;
    }

    if (session.status === "verified" || session.status === "failed") {
      refreshedSessionRef.current = session.id;
      void onRefreshProfile();
    }
  }, [onRefreshProfile, session]);

  const sessionCards = useMemo(
    () => [
      {
        label: "Gender",
        detail: !selectedGender ? "Select first" : selectedGender === "prefer_not_to_say" ? "Hidden" : selectedGender.replace("_", " "),
        ready: Boolean(selectedGender),
      },
      {
        label: "Session",
        detail: session ? `Created ${formatSessionTime(session.createdAt)}` : "Not started",
        ready: Boolean(session),
      },
      {
        label: "Review",
        detail: session?.status === "verified" ? "Complete" : session?.status === "failed" ? "Retry needed" : "Waiting",
        ready: session?.status === "verified",
      },
    ],
    [selectedGender, session],
  );
  const genderRequired = !selectedGender;

  function fallbackCopyText(value: string) {
    if (typeof document === "undefined") {
      return false;
    }

    const textArea = document.createElement("textarea");
    textArea.value = value;
    textArea.setAttribute("readonly", "true");
    textArea.style.position = "fixed";
    textArea.style.opacity = "0";
    textArea.style.pointerEvents = "none";
    document.body.appendChild(textArea);
    textArea.select();

    let copied = false;

    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    } finally {
      document.body.removeChild(textArea);
    }

    return copied;
  }

  async function createSecureSession() {
    if (verificationBlocked) {
      setError("Verification is currently blocked on this account.");
      return;
    }

    if (!selectedGender) {
      setError("Select profile gender before creating the secure verification session.");
      setStatusMessage(null);
      return;
    }

    setCreatingSession(true);
    setError(null);
    setStatusMessage("Creating secure link...");

    try {
      void onProfileUpdate({ gender: selectedGender });

      const controller = new AbortController();
      const timeoutHandle = window.setTimeout(() => controller.abort(), sessionRequestTimeoutMs);

      let response: Response;

      try {
        response = await fetch("/api/verification/session", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          cache: "no-store",
          signal: controller.signal,
          body: JSON.stringify({
            uid,
            requestedGender: selectedGender,
            startedFrom: browserHasCameraAccess ? "desktop" : "desktop_no_camera",
          }),
        });
      } finally {
        window.clearTimeout(timeoutHandle);
      }

      const data = (await response.json().catch(() => null)) as
        | {
            error?: string;
            pageUrl?: string;
            qrCodeDataUrl?: string | null;
            qrCodeWarning?: string | null;
            session?: VerificationSessionSnapshot;
          }
        | null;

      if (!response.ok || !data?.session || !data.pageUrl) {
        throw new Error(data?.error || "Verification session could not be created.");
      }

      refreshedSessionRef.current = null;
      setSession(data.session);
      setSessionLink(data.pageUrl);
      setQrCodeDataUrl(data.qrCodeDataUrl ?? null);
      setStatusMessage(
        data.qrCodeWarning
          ? data.qrCodeWarning
          : browserHasCameraAccess
            ? "Secure link ready. Open it here or scan it on your phone."
            : "Secure link ready. Scan the QR on your phone.",
      );
    } catch (sessionError) {
      if (sessionError instanceof DOMException && sessionError.name === "AbortError") {
        setError("Verification server is taking too long. Try again in a few seconds.");
      } else {
        setError(sessionError instanceof Error ? sessionError.message : "Verification session could not be created.");
      }
      setStatusMessage(null);
    } finally {
      setCreatingSession(false);
    }
  }

  async function copyPrivateLink() {
    if (!sessionLink) {
      return;
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(sessionLink);
        setCopyState("copied");
      } else {
        setCopyState(fallbackCopyText(sessionLink) ? "copied" : "failed");
      }
    } catch {
      setCopyState(fallbackCopyText(sessionLink) ? "copied" : "failed");
    }

    if (copyTimeoutRef.current) {
      window.clearTimeout(copyTimeoutRef.current);
    }

    copyTimeoutRef.current = window.setTimeout(() => setCopyState("idle"), 1800);
  }

  function openPrivateLink() {
    if (!sessionLink) {
      return;
    }

    window.open(sessionLink, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-[2rem] border border-black/10 bg-white shadow-[0_30px_90px_rgba(15,23,42,0.06)]">
        <div className="grid gap-6 border-b border-black/10 bg-[radial-gradient(circle_at_top_left,_rgba(208,98,66,0.12),_transparent_34%),linear-gradient(180deg,#fffaf6_0%,#ffffff_100%)] px-6 py-7 sm:px-8 xl:grid-cols-[1.02fr_0.98fr]">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#f2ddd3] bg-white/90 px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#ab5a3c]">
              <ScanFace className="h-4 w-4" />
              Identity tools
            </div>
            <h2 className="mt-4 max-w-2xl font-heading text-4xl font-semibold tracking-tight text-slate-950">
              Open identity setup when you need it.
            </h2>
            <p className="mt-4 max-w-2xl text-sm leading-7 text-slate-600">Create one private link, then finish on desktop or mobile without cluttering the rest of your account.</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-1">
            <div className="rounded-[1.5rem] border border-black/10 bg-white/90 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Current state</p>
              <p className="mt-3 text-lg font-semibold text-slate-950">
                {profile.moderationStatus === "banned"
                  ? "Blocked"
                  : profile.moderationStatus === "verification_suspended"
                    ? "Suspended"
                    : profile.isVerified
                      ? "Verified"
                      : "Pending"}
              </p>
            </div>
            <div className="rounded-[1.5rem] border border-black/10 bg-white/90 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Avatar rule</p>
              <p className="mt-3 text-lg font-semibold text-slate-950">{profile.avatarLocked ? "Locked" : "Locks on success"}</p>
            </div>
            <div className="rounded-[1.5rem] border border-black/10 bg-white/90 p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Review path</p>
              <p className="mt-3 text-lg font-semibold text-slate-950">Cloud backend</p>
            </div>
          </div>
        </div>

        <div className="px-6 py-6 sm:px-8">
          <div className="grid gap-4 lg:grid-cols-3">
            {sessionCards.map((card) => (
              <div
                key={card.label}
                className={cn(
                  "rounded-[1.5rem] border p-5",
                  card.ready ? "border-emerald-200 bg-emerald-50/70" : "border-black/10 bg-[#fcfaf7]",
                )}
              >
                <p className="text-sm font-semibold text-slate-950">{card.label}</p>
                <p className="mt-3 text-sm leading-6 text-slate-600">{card.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="grid gap-6 2xl:grid-cols-[1.05fr_0.95fr]">
        <div className="space-y-6">
          <section className="rounded-[2rem] border border-black/10 bg-white p-6 shadow-[0_30px_90px_rgba(15,23,42,0.06)] sm:p-8">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Step 1</p>
                <h3 className="mt-2 font-heading text-3xl font-semibold tracking-tight text-slate-950">
                  Create the session.
                </h3>
                <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-600">Save your gender choice and generate one private link.</p>
              </div>
              <div className="rounded-full border border-black/10 bg-[#fcfaf7] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                {session?.status === "pending" ? "Session live" : "No active session"}
              </div>
            </div>

            <div className="mt-6 grid gap-5 xl:grid-cols-[0.95fr_1.05fr]">
              <div className="rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-5">
                <label className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <ShieldCheck className="h-4 w-4 text-[#d06242]" />
                  Profile gender
                </label>
                <p className="mt-2 text-sm leading-6 text-slate-600">Used for your profile and matching rules. Pick one before session controls unlock.</p>
                <select
                  value={selectedGender}
                  onChange={(event) => setSelectedGender((event.target.value || "") as VerificationGenderChoice)}
                  disabled={verificationBlocked || creatingSession}
                  className="mt-4 w-full rounded-2xl border border-black/10 bg-white px-4 py-3 text-base text-slate-900 outline-none transition focus:border-[#e6b29d] sm:text-sm"
                >
                  <option value="">Select gender</option>
                  {genderOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {genderRequired ? (
                  <p className="mt-3 text-sm font-medium text-amber-700">Session controls stay locked until you choose a gender value.</p>
                ) : null}
              </div>

              <div className="rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Sparkles className="h-4 w-4 text-[#d06242]" />
                  Session controls
                </p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {genderRequired ? "Choose profile gender first." : "Use a fresh link whenever you verify again."}
                </p>
                <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    onClick={createSecureSession}
                    disabled={verificationBlocked || creatingSession || genderRequired}
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {creatingSession ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}
                    {session ? "Create fresh link" : "Create secure link"}
                  </button>
                  <button
                    type="button"
                    onClick={copyPrivateLink}
                    disabled={!sessionLink}
                    className="inline-flex items-center justify-center gap-2 rounded-full border border-black/10 bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Copy className="h-4 w-4" />
                    {copyState === "copied" ? "Copied" : copyState === "failed" ? "Copy failed" : "Copy link"}
                  </button>
                </div>
              </div>
            </div>

            {profile.avatarUrl ? (
              <div className="mt-5 rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-950">Current locked photo</p>
                    <p className="text-sm text-slate-500">Changing it requires a new verification.</p>
                  </div>
                  <div className="rounded-full border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                    {profile.avatarLocked ? "Locked" : "Open"}
                  </div>
                </div>
                <Image
                  src={profile.avatarUrl}
                  alt="Current verified profile"
                  width={900}
                  height={640}
                  unoptimized
                  className="h-64 w-full rounded-[1.3rem] object-cover"
                />
              </div>
            ) : null}
          </section>

          <section className="rounded-[2rem] border border-black/10 bg-white p-6 shadow-[0_30px_90px_rgba(15,23,42,0.06)] sm:p-8">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Step 2</p>
                <h3 className="mt-2 font-heading text-3xl font-semibold tracking-tight text-slate-950">
                  Open the private runner.
                </h3>
                <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-600">Use this device or scan the QR if your desktop has no camera.</p>
              </div>
              <div
                className={cn(
                  "rounded-full border px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em]",
                  browserHasCameraAccess
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-amber-200 bg-amber-50 text-amber-700",
                )}
              >
                {browserHasCameraAccess ? "Camera-capable browser" : "Phone handoff recommended"}
              </div>
            </div>

            <div className="mt-6 grid gap-5 xl:grid-cols-2">
              <div className="rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="flex items-center gap-2 text-sm font-semibold text-slate-950">
                  <Camera className="h-4 w-4 text-[#d06242]" />
                  Same-device flow
                </p>
                <p className="mt-3 text-sm leading-6 text-slate-600">Open the runner in a new tab and keep this page open for status updates.</p>
                <button
                  type="button"
                  onClick={openPrivateLink}
                  disabled={!sessionLink}
                  className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ScanFace className="h-4 w-4" />
                  Open private runner
                </button>
              </div>

              <div className="rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="flex items-center gap-2 text-sm font-semibold text-slate-950">
                  <Smartphone className="h-4 w-4 text-[#d06242]" />
                  Phone handoff
                </p>
                <p className="mt-3 text-sm leading-6 text-slate-600">Scan from your phone to open the same private session there.</p>

                <div className="mt-5 flex min-h-[250px] items-center justify-center rounded-[1.4rem] border border-dashed border-black/10 bg-white p-4">
                  {qrCodeDataUrl ? (
                    <Image
                      src={qrCodeDataUrl}
                      alt="Verification QR code"
                      width={280}
                      height={280}
                      unoptimized
                      className="h-56 w-56 rounded-2xl"
                    />
                  ) : (
                    <div className="text-center text-sm leading-6 text-slate-500">
                      {sessionLink ? "QR unavailable. Use the secure link buttons instead." : "Create a secure link to generate the QR code."}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>

        <div className="space-y-6">
          <section className="rounded-[2rem] border border-black/10 bg-white p-6 shadow-[0_30px_90px_rgba(15,23,42,0.06)] sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Live monitor</p>
            <div className="mt-5 space-y-4">
              <div className="rounded-[1.5rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-sm font-semibold text-slate-950">Session status</p>
                <p className="mt-3 text-3xl font-semibold text-slate-950">
                  {session?.status === "verified"
                    ? "Verified"
                    : session?.status === "failed"
                      ? "Failed"
                      : session?.status === "expired"
                        ? "Expired"
                        : session?.status === "pending"
                          ? "Waiting"
                          : "Not started"}
                </p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {session?.resultMessage ||
                    session?.failureReason ||
                    "Create a session, then upload your photo and live clip."}
                </p>
              </div>

              <div className="rounded-[1.5rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-sm font-semibold text-slate-950">Session expiry</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {session ? `This link stays active until ${formatSessionTime(session.expiresAt)}.` : "No active session yet."}
                </p>
              </div>

              <div className="rounded-[1.5rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-sm font-semibold text-slate-950">Data handling</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Raw photo and video stay temporary and are removed after the backend review.
                </p>
              </div>
            </div>

            {session?.status === "verified" ? (
              <div className="mt-6 rounded-[1.6rem] border border-emerald-200 bg-emerald-50 p-5 text-emerald-700">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-emerald-800">Verification complete</p>
                    <p className="mt-2 text-sm leading-6">
                      Your account will refresh with the new verified state.
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            {(session?.status === "failed" || session?.status === "expired") && (
              <div className="mt-6 rounded-[1.6rem] border border-red-200 bg-red-50 p-5 text-red-700">
                <div className="flex items-start gap-3">
                  <CircleAlert className="mt-0.5 h-5 w-5 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-red-800">
                      {session.status === "expired" ? "Session expired" : "Verification did not pass"}
                    </p>
                    <p className="mt-2 text-sm leading-6">
                      {session.failureReason || "Create a fresh link and try again with better lighting."}
                    </p>
                  </div>
                </div>
              </div>
            )}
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
              Premium-member moderation signals have placed this account under review, so new verification sessions are disabled right now.
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
