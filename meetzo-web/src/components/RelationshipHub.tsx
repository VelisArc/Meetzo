"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Album, ImagePlus, Loader2, Lock, RotateCcw, Sparkles, Trash2, X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { apiFetch, getMatches, getProfile } from "@/lib/database";
import {
  cancelRelationshipCoupleInvitation, createRelationshipCoupleInvitation,
  listRelationshipCoupleInvitations, listRelationshipCouples,
  respondToRelationshipCoupleInvitation,
  type RelationshipCouple, type RelationshipCoupleInvitation,
} from "@/lib/relationships";
import { useAuth } from "@/components/AuthProvider";
import ConnectionReadiness from "@/components/ConnectionReadiness";
import RelationshipHealthPanel from "@/components/RelationshipHealthPanel";
/**
 * Relationship depth hub: profile prompts, private albums and Spotlight.
 *
 * The three panels share one shell because they answer one question — "what
 * makes this profile worth a match" — and a member should not have to hunt three
 * separate settings screens to answer it. Every write goes to
 * `/api/relationship/*`, which enforces the limits the surface claims: three
 * prompts, one running spotlight, consent for every album grant.
 */
type Prompt = { id: string; category: string; promptText: string; hint: string; weight: number };
type PromptAnswer = { promptId: string; promptText: string; category: string; answerText: string; displayOrder: number; status: string };
type AlbumSummary = { id: string; title: string; description: string; status: string; grantExpiryHours: number; itemCount?: number };
type AlbumGrant = {
  id: string; albumId: string; ownerUid: string; granteeUid: string; status: string;
  expiresAt: string | null; ownerName?: string; granteeName?: string; albumTitle?: string;
};
type AvailableAlbum = {
  id: string; title: string; description: string; ownerUid: string; ownerName: string;
  matchId: string; itemCount: number; grantId: string | null; grantStatus: string | null;
  expiresAt: string | null;
};
type AlbumItem = { id: string; caption: string; position: number };
type SpotlightItem = { durationMinutes: number; coins: number };
type SpotlightSession = { id: string; durationMinutes: number; coinsSpent: number; impressions: number; taps: number; startedAt: string; endsAt: string } | null;
type SpotlightPayload = {
  catalog?: SpotlightItem[];
  coins?: number;
  active?: SpotlightSession;
  history?: Array<Record<string, unknown>>;
  daily?: Array<Record<string, unknown>>;
  error?: string;
};
type PromptsPayload = { prompts?: Prompt[]; answers?: PromptAnswer[]; error?: string };
type AlbumsPayload = { albums?: AlbumSummary[]; grants?: AlbumGrant[]; requests?: AlbumGrant[]; available?: AvailableAlbum[]; error?: string };
const MAX_PROMPT_ANSWERS = 3;
const MAX_ANSWER_LENGTH = 300;
function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
function newRequestKey(): string {
  return typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}
function PrivateAlbumPhoto({ src, alt, loadingText, errorText, caption }: {
  src: string; alt: string; loadingText: string; errorText: string; caption?: string;
}) {
  const container = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const element = container.current;
    if (!element || !("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: "160px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let objectUrl = "";
    void apiFetch(src).then(async (response) => {
      if (!response.ok) throw new Error("private_album_photo_unavailable");
      return response.blob();
    }).then((blob) => {
      if (cancelled) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src, visible]);
  return (
    <div ref={container} className="overflow-hidden rounded-xl border border-black/[0.07] bg-surface">
      {/* A private album photo is a blob URL fetched through apiFetch, because the
          route is authorised by the session token rather than by being a public
          `/photos/*` object — next/image cannot optimise a blob created at
          runtime, so the raw element is deliberate here. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url ? <img src={url} alt={alt} loading="lazy" className="aspect-square w-full object-cover" /> :
        <div className="flex aspect-square items-center justify-center p-3 text-center text-xs text-primary-muted">
          {failed ? errorText : loadingText}
        </div>}
      {caption ? <p className="p-2 text-xs text-primary-muted">{caption}</p> : null}
    </div>
  );
}
export default function RelationshipHub() {
  const t = useTranslations("relationship");
  const tc = useTranslations("common");
  const tci = useTranslations("connectionIntelligence");
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [tab, setTab] = useState<"prompts" | "albums" | "spotlight" | "couples">("prompts");
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [answers, setAnswers] = useState<PromptAnswer[]>([]);
  const [promptsLoading, setPromptsLoading] = useState(true);
  const [promptsError, setPromptsError] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [grants, setGrants] = useState<AlbumGrant[]>([]);
  const [requests, setRequests] = useState<AlbumGrant[]>([]);
  const [availableAlbums, setAvailableAlbums] = useState<AvailableAlbum[]>([]);
  const [viewingAlbum, setViewingAlbum] = useState<{ id: string; title: string; items: AlbumItem[] } | null>(null);
  const [viewingAlbumLoading, setViewingAlbumLoading] = useState(false);
  const [albumsLoading, setAlbumsLoading] = useState(true);
  const [albumsError, setAlbumsError] = useState("");
  const [newAlbumTitle, setNewAlbumTitle] = useState("");
  const [newAlbumExpiry, setNewAlbumExpiry] = useState(168);
  const [uploading, setUploading] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const uploadTarget = useRef<string | null>(null);
  const [spotlight, setSpotlight] = useState<SpotlightPayload>({});
  const [spotlightLoading, setSpotlightLoading] = useState(true);
  const [spotlightError, setSpotlightError] = useState("");
  const [couples, setCouples] = useState<RelationshipCouple[]>([]);
  const [coupleInvitations, setCoupleInvitations] = useState<RelationshipCoupleInvitation[]>([]);
  const [matchedPartnerUids, setMatchedPartnerUids] = useState<string[]>([]);
  const [partnerNames, setPartnerNames] = useState<Record<string, string>>({});
  const [selectedPartnerUid, setSelectedPartnerUid] = useState("");
  const [couplesLoading, setCouplesLoading] = useState(false);
  const [couplesBusy, setCouplesBusy] = useState(false);
  const [coupleBusyId, setCoupleBusyId] = useState<string | null>(null);
  const [couplesError, setCouplesError] = useState("");
  const [buying, setBuying] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const spotlightRequestKey = useRef<{ key: string; durationMinutes: number } | null>(null);
  const loadPrompts = useCallback(async () => {
    if (!user) return;
    setPromptsLoading(true);
    setPromptsError("");
    try {
      const response = await apiFetch("/api/profile/prompts");
      const payload = await response.json() as PromptsPayload;
      if (!response.ok) throw new Error(payload.error || t("prompts.loadFailed"));
      setPrompts(payload.prompts || []);
      setAnswers(payload.answers || []);
    } catch (error) {
      setPromptsError(messageOf(error, t("prompts.loadFailed")));
    } finally {
      setPromptsLoading(false);
    }
  }, [user, t]);
  const loadAlbums = useCallback(async () => {
    if (!user) return;
    setAlbumsLoading(true);
    setAlbumsError("");
    try {
      const response = await apiFetch("/api/relationship/albums");
      const payload = await response.json() as AlbumsPayload;
      if (!response.ok) throw new Error(payload.error || t("albums.loadFailed"));
      setAlbums(payload.albums || []);
      setGrants(payload.grants || []);
      setRequests(payload.requests || []);
      setAvailableAlbums(payload.available || []);
    } catch (error) {
      setAlbumsError(messageOf(error, t("albums.loadFailed")));
    } finally {
      setAlbumsLoading(false);
    }
  }, [user, t]);
  const loadSpotlight = useCallback(async () => {
    if (!user) return;
    setSpotlightLoading(true);
    setSpotlightError("");
    try {
      const response = await apiFetch("/api/relationship/spotlight");
      const payload = await response.json() as SpotlightPayload;
      if (!response.ok) throw new Error(payload.error || t("spotlight.loadFailed"));
      setSpotlight(payload);
    } catch (error) {
      setSpotlightError(messageOf(error, t("spotlight.loadFailed")));
    } finally {
      setSpotlightLoading(false);
    }
  }, [user, t]);
  const loadCouples = useCallback(async () => {
    if (!user) return;
    setCouplesLoading(true);
    setCouplesError("");
    try {
      const [coupleRows, invitationRows, matches] = await Promise.all([
        listRelationshipCouples(),
        listRelationshipCoupleInvitations(),
        getMatches(user.uid),
      ]);
      setCouples(coupleRows.filter((couple) => couple.status === "active"));
      setCoupleInvitations(invitationRows.invitations);
      const matchedUids = [...new Set(matches.flatMap((match) => match.users).filter((uid) => uid !== user.uid))];
      setMatchedPartnerUids(matchedUids);
      const relatedUids = [...new Set([
        ...matchedUids,
        ...invitationRows.invitations.map((invitation) => invitation.other_uid),
        ...coupleRows.flatMap((couple) => [couple.uid_a, couple.uid_b]).filter((uid) => uid !== user.uid),
      ])];
      const profiles = await Promise.all(relatedUids.map(async (uid) => {
        try {
          const profile = await getProfile(uid);
          return profile?.fullName.trim() ? [uid, profile.fullName.trim()] as const : null;
        } catch {
          return null;
        }
      }));
      setPartnerNames(Object.fromEntries(profiles.filter((entry): entry is readonly [string, string] => entry !== null)));
    } catch (error) {
      setCouplesError(messageOf(error, t("couples.loadFailed")));
    } finally {
      setCouplesLoading(false);
    }
  }, [user, t]);
  useEffect(() => { void loadPrompts(); }, [loadPrompts]);
  useEffect(() => { void loadSpotlight(); }, [loadSpotlight]);
  useEffect(() => { if (tab === "albums") void loadAlbums(); }, [tab, loadAlbums]);
  useEffect(() => { if (tab === "couples") void loadCouples(); }, [tab, loadCouples]);
  useEffect(() => { if (!authLoading && !user) router.push("/auth"); }, [authLoading, user, router]);
  const usedPromptIds = useMemo(() => new Set(answers.map((answer) => answer.promptId)), [answers]);
  const availablePrompts = useMemo(
    () => prompts.filter((prompt) => !usedPromptIds.has(prompt.id)),
    [prompts, usedPromptIds],
  );
  // An answer being written and an answer being edited are different drafts.
  // `edits` only ever holds text for a prompt the member already answered, so
  // a partially typed new draft can never overwrite a saved answer.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  function setDraft(promptId: string, value: string) {
    setDrafts((previous) => ({ ...previous, [promptId]: value.slice(0, MAX_ANSWER_LENGTH) }));
  }
  function setEdit(promptId: string, value: string) {
    setEdits((previous) => ({ ...previous, [promptId]: value.slice(0, MAX_ANSWER_LENGTH) }));
  }
  async function savePrompt(promptId: string) {
    const existing = answers.find((answer) => answer.promptId === promptId);
    const text = (existing ? (edits[promptId] ?? existing.answerText) : (drafts[promptId] ?? "")).trim();
    if (!text) { setPromptsError(t("prompts.emptyAnswer")); return; }
    setSaving(true);
    setPromptsError("");
    setMessage("");
    try {
      const response = await apiFetch(`/api/relationship/prompts/${promptId}`, {
        method: "PUT",
        body: JSON.stringify({ answerText: text }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error || t("prompts.saveFailed"));
      if (existing) {
        setAnswers((previous) => previous.map((answer) => answer.promptId === promptId ? { ...answer, answerText: text } : answer));
      } else {
        setAnswers((previous) => [...previous, {
          promptId, promptText: "", category: "", answerText: text, displayOrder: previous.length, status: "published",
        }]);
      }
      setDrafts((previous) => { const next = { ...previous }; delete next[promptId]; return next; });
      setMessage(t("prompts.saved"));
      if (!existing) await loadPrompts();
    } catch (error) {
      setPromptsError(messageOf(error, t("prompts.saveFailed")));
    } finally {
      setSaving(false);
    }
  }
  async function removePrompt(promptId: string) {
    setSaving(true);
    setPromptsError("");
    setMessage("");
    try {
      const response = await apiFetch(`/api/relationship/prompts/${promptId}`, { method: "DELETE" });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error || t("prompts.deleteFailed"));
      setAnswers((previous) => previous.filter((answer) => answer.promptId !== promptId));
      setMessage(t("prompts.deleted"));
    } catch (error) {
      setPromptsError(messageOf(error, t("prompts.deleteFailed")));
    } finally {
      setSaving(false);
    }
  }
  async function createAlbum() {
    const title = newAlbumTitle.trim();
    if (title.length < 2) { setAlbumsError(t("albums.titleRequired")); return; }
    setAlbumsError("");
    try {
      const response = await apiFetch("/api/relationship/albums", {
        method: "POST",
        body: JSON.stringify({ title, description: "", grantExpiryHours: newAlbumExpiry }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error || t("albums.createFailed"));
      setNewAlbumTitle("");
      setMessage(t("albums.created"));
      await loadAlbums();
    } catch (error) {
      setAlbumsError(messageOf(error, t("albums.createFailed")));
    }
  }
  function pickForUpload(albumId: string) {
    uploadTarget.current = albumId;
    fileInput.current?.click();
  }
  async function uploadPhoto(file: File) {
    const albumId = uploadTarget.current;
    if (!albumId) return;
    setUploading(albumId);
    setAlbumsError("");
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("caption", "");
      const response = await apiFetch(`/api/relationship/albums/${albumId}/items`, { method: "POST", body: form });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error || t("albums.uploadFailed"));
      await loadAlbums();
    } catch (error) {
      setAlbumsError(messageOf(error, t("albums.uploadFailed")));
    } finally {
      setUploading(null);
      uploadTarget.current = null;
    }
  }
  async function decideGrant(grantId: string, decision: "approved" | "declined") {
    setAlbumsError("");
    try {
      const response = await apiFetch(`/api/relationship/albums/grants/${grantId}`, {
        method: "PATCH",
        body: JSON.stringify({ decision }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error || t("albums.decisionFailed"));
      await loadAlbums();
    } catch (error) {
      setAlbumsError(messageOf(error, t("albums.decisionFailed")));
    }
  }
  async function revokeGrant(grantId: string) {
    setAlbumsError("");
    try {
      const response = await apiFetch(`/api/relationship/albums/grants/${grantId}`, { method: "DELETE" });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error || t("albums.decisionFailed"));
      await loadAlbums();
    } catch (error) {
      setAlbumsError(messageOf(error, t("albums.decisionFailed")));
    }
  }
  async function requestAlbumAccess(album: AvailableAlbum) {
    setAlbumsError("");
    try {
      const response = await apiFetch(`/api/relationship/albums/${album.id}/request`, {
        method: "POST",
        body: JSON.stringify({ matchId: album.matchId }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error || t("albums.requestFailed"));
      setMessage(t("albums.requestSent"));
      await loadAlbums();
    } catch (error) {
      setAlbumsError(messageOf(error, t("albums.requestFailed")));
    }
  }
  async function openSharedAlbum(album: AvailableAlbum) {
    setViewingAlbumLoading(true);
    setAlbumsError("");
    try {
      const response = await apiFetch(`/api/relationship/albums/${album.id}/items`);
      const payload = await response.json().catch(() => ({})) as { album?: { title?: string }; items?: AlbumItem[]; error?: string };
      if (!response.ok || !Array.isArray(payload.items)) throw new Error(payload.error || t("albums.viewFailed"));
      setViewingAlbum({ id: album.id, title: payload.album?.title || album.title, items: payload.items });
    } catch (error) {
      setAlbumsError(messageOf(error, t("albums.viewFailed")));
    } finally {
      setViewingAlbumLoading(false);
    }
  }
  async function archiveAlbum(albumId: string, restore: boolean) {
    setAlbumsError("");
    try {
      // Two literal verbs rather than one ternary: the parity audit resolves the
      // method from the call site, and `method: cond ? "PATCH" : "DELETE"` is
      // invisible to it, which reported the wrong default verb.
      const response = restore
        ? await apiFetch(`/api/relationship/albums/${albumId}`, {
            method: "PATCH",
            body: JSON.stringify({ restore: true }),
          })
        : await apiFetch(`/api/relationship/albums/${albumId}`, { method: "DELETE" });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error || t("albums.archiveFailed"));
      setMessage(t(restore ? "albums.restored" : "albums.archived"));
      await loadAlbums();
    } catch (error) {
      setAlbumsError(messageOf(error, t("albums.archiveFailed")));
    }
  }
  async function buySpotlight(durationMinutes: number) {
    setBuying(durationMinutes);
    setSpotlightError("");
    setMessage("");
    if (!spotlightRequestKey.current || spotlightRequestKey.current.durationMinutes !== durationMinutes) {
      spotlightRequestKey.current = { key: newRequestKey(), durationMinutes };
    }
    try {
      const response = await apiFetch("/api/relationship/spotlight", {
        method: "POST",
        headers: { "Idempotency-Key": spotlightRequestKey.current.key },
        body: JSON.stringify({ durationMinutes }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        if (response.status !== 429 && response.status !== 503) spotlightRequestKey.current = null;
        throw new Error(payload.error || t("spotlight.buyFailed"));
      }
      spotlightRequestKey.current = null;
      setMessage(t("spotlight.started"));
      await loadSpotlight();
    } catch (error) {
      setSpotlightError(messageOf(error, t("spotlight.buyFailed")));
    } finally {
      setBuying(null);
    }
  }
  async function cancelSpotlight() {
    setCancelling(true);
    setSpotlightError("");
    try {
      const response = await apiFetch("/api/relationship/spotlight/cancel", { method: "POST" });
      const payload = await response.json().catch(() => ({})) as { error?: string; refunded?: number };
      if (!response.ok) throw new Error(payload.error || t("spotlight.cancelFailed"));
      setMessage(t("spotlight.cancelled"));
      await loadSpotlight();
    } catch (error) {
      setSpotlightError(messageOf(error, t("spotlight.cancelFailed")));
    } finally {
      setCancelling(false);
    }
  }
  async function sendCoupleInvitation() {
    if (!selectedPartnerUid) return;
    setCouplesBusy(true);
    setCouplesError("");
    setMessage("");
    try {
      await createRelationshipCoupleInvitation(selectedPartnerUid);
      setSelectedPartnerUid("");
      setMessage(t("couples.sent"));
      await loadCouples();
    } catch (error) {
      setCouplesError(messageOf(error, t("couples.actionFailed")));
    } finally {
      setCouplesBusy(false);
    }
  }
  async function respondToCoupleInvitation(invitation: RelationshipCoupleInvitation, response: "accept" | "decline") {
    setCoupleBusyId(invitation.id);
    setCouplesError("");
    setMessage("");
    try {
      await respondToRelationshipCoupleInvitation(invitation.id, response);
      setMessage(t(response === "accept" ? "couples.accepted" : "couples.declined"));
      await loadCouples();
    } catch (error) {
      setCouplesError(messageOf(error, t("couples.actionFailed")));
    } finally {
      setCoupleBusyId(null);
    }
  }
  async function cancelCoupleInvitation(invitation: RelationshipCoupleInvitation) {
    setCoupleBusyId(invitation.id);
    setCouplesError("");
    setMessage("");
    try {
      await cancelRelationshipCoupleInvitation(invitation.id);
      setMessage(t("couples.cancelled"));
      await loadCouples();
    } catch (error) {
      setCouplesError(messageOf(error, t("couples.actionFailed")));
    } finally {
      setCoupleBusyId(null);
    }
  }
  const active = spotlight.active;
  const busy = saving || promptsLoading;
  const unavailablePartnerUids = new Set([
    ...couples.flatMap((couple) => [couple.uid_a, couple.uid_b].filter((uid) => uid !== user?.uid)),
    ...coupleInvitations.filter((invitation) => invitation.status === "pending").map((invitation) => invitation.other_uid),
  ]);
  const availablePartnerUids = matchedPartnerUids.filter((uid) => !unavailablePartnerUids.has(uid));
  function partnerLabel(uid: string) {
    return partnerNames[uid] || t("couples.matchedMember");
  }
  function invitationStatusLabel(status: RelationshipCoupleInvitation["status"]) {
    if (status === "pending") return t("couples.pending");
    if (status === "accepted") return t("couples.acceptedStatus");
    if (status === "declined") return t("couples.declinedStatus");
    return t("couples.cancelledStatus");
  }
  if (!authLoading && !user) return null;
  if (authLoading) return <p className="mx-auto max-w-3xl p-4 text-sm text-primary-muted">{tc("loading")}</p>;
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 p-4">
      <header className="space-y-1">
        <h1 className="text-lg font-semibold text-primary">{t("title")}</h1>
        <p className="text-sm text-primary-muted">{t("subtitle")}</p>
      </header>
      <ConnectionReadiness />
      <nav className="flex gap-2" role="tablist" aria-label={t("title")}>
        {([
          ["prompts", t("tabs.prompts"), Sparkles],
          ["albums", t("tabs.albums"), Album],
          ["spotlight", t("tabs.spotlight"), ImagePlus],
          ["couples", t("tabs.couples"), Lock],
        ] as const).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors ${tab === key ? "bg-primary text-white" : "bg-surface text-primary-muted hover:text-primary"}`}
          >
            <Icon size={16} aria-hidden="true" />
            {label}
          </button>
        ))}
      </nav>
      {message ? <p role="status" className="rounded-xl bg-surface px-3 py-2 text-sm text-primary-muted">{message}</p> : null}
      {tab === "prompts" ? (
        <section className="space-y-4" aria-label={t("tabs.prompts")}>
          {promptsError ? <p role="alert" className="text-sm text-rose-700">{promptsError}</p> : null}
          {promptsLoading ? <p className="text-sm text-primary-muted">{tc("loading")}</p> : null}
          {answers.length > 0 ? (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-primary">{t("prompts.published")}</h2>
              {answers.map((answer) => (
                <article key={answer.promptId} className="rounded-2xl border border-black/[0.07] bg-surface p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-primary-muted">{answer.category}</p>
                  <h3 className="mt-1 text-sm font-semibold text-primary">{answer.promptText || answer.promptId}</h3>
                  <textarea
                    value={edits[answer.promptId] ?? answer.answerText}
                    onChange={(event) => setEdit(answer.promptId, event.target.value)}
                    disabled={answer.status === "flagged"}
                    maxLength={MAX_ANSWER_LENGTH}
                    className="mt-2 w-full resize-y rounded-xl border border-black/[0.07] bg-white p-3 text-sm text-primary"
                    aria-label={t("prompts.answer")}
                  />
                  {answer.status === "flagged" ? (
                    <p role="status" className="mt-2 text-xs text-[var(--text-tertiary)]">{t("prompts.flagged")}</p>
                  ) : null}
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => savePrompt(answer.promptId)}
                      disabled={busy || answer.status === "flagged"}
                      className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {saving ? tc("saving") : tc("save")}
                    </button>
                    <button
                      type="button"
                      onClick={() => removePrompt(answer.promptId)}
                      disabled={busy || answer.status === "flagged"}
                      className="flex items-center gap-1 rounded-full border border-black/[0.07] px-3 py-2 text-xs text-primary-muted"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      {tc("delete")}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : null}
          {answers.length < MAX_PROMPT_ANSWERS && availablePrompts.length > 0 ? (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-primary">{t("prompts.available")}</h2>
              {availablePrompts.slice(0, 12).map((prompt) => (
                <article key={prompt.id} className="rounded-2xl border border-black/[0.07] bg-surface p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-primary-muted">{prompt.category}</p>
                  <h3 className="mt-1 text-sm font-semibold text-primary">{prompt.promptText}</h3>
                  {prompt.hint ? <p className="mt-1 text-xs text-primary-muted">{prompt.hint}</p> : null}
                  <textarea
                    value={drafts[prompt.id] || ""}
                    onChange={(event) => setDraft(prompt.id, event.target.value)}
                    placeholder={t("prompts.placeholder")}
                    maxLength={MAX_ANSWER_LENGTH}
                    className="mt-2 w-full resize-y rounded-xl border border-black/[0.07] bg-white p-3 text-sm text-primary"
                    aria-label={t("prompts.answer")}
                  />
                  <button
                    type="button"
                    onClick={() => savePrompt(prompt.id)}
                    disabled={busy || !(drafts[prompt.id] || "").trim()}
                    className="mt-2 rounded-full bg-primary px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {t("prompts.publish")}
                  </button>
                </article>
              ))}
            </div>
          ) : null}
          {answers.length >= MAX_PROMPT_ANSWERS ? (
            <p className="flex items-center gap-2 text-sm text-primary-muted">
              <Lock size={14} aria-hidden="true" />
              {t("prompts.limitReached")}
            </p>
          ) : null}
        </section>
      ) : null}
      {tab === "albums" ? (
        <section className="space-y-4" aria-label={t("tabs.albums")}>
          {albumsError ? <p role="alert" className="text-sm text-rose-700">{albumsError}</p> : null}
          {albumsLoading ? <p className="text-sm text-primary-muted">{tc("loading")}</p> : null}
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex-1 text-sm text-primary-muted">
              {t("albums.newTitle")}
              <input
                value={newAlbumTitle}
                onChange={(event) => setNewAlbumTitle(event.target.value.slice(0, 80))}
                maxLength={80}
                className="mt-1 w-full rounded-xl border border-black/[0.07] bg-white px-3 py-2 text-sm text-primary"
              />
            </label>
            <label className="text-sm text-primary-muted">
              {t("albums.expiry")}
              <select
                value={newAlbumExpiry}
                onChange={(event) => setNewAlbumExpiry(Number(event.target.value))}
                className="mt-1 block rounded-xl border border-black/[0.07] bg-white px-3 py-2 text-sm text-primary"
              >
                {[24, 72, 168, 720].map((hours) => (
                  <option key={hours} value={hours}>{t("albums.hours", { count: hours })}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => void createAlbum()}
              className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white"
            >
              {t("albums.create")}
            </button>
          </div>
          {albums.length === 0 && !albumsLoading ? <p className="text-sm text-primary-muted">{t("albums.empty")}</p> : null}
          {albums.map((album) => (
            <article key={album.id} className="rounded-2xl border border-black/[0.07] bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-primary">{album.title}</h3>
                <div className="flex gap-2">
                  {album.status === "open" ? (
                    <button
                      type="button"
                      onClick={() => pickForUpload(album.id)}
                      disabled={uploading === album.id}
                      className="flex items-center gap-1 rounded-full border border-black/[0.07] px-3 py-1.5 text-xs text-primary-muted"
                    >
                      {uploading === album.id ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <ImagePlus size={14} aria-hidden="true" />}
                      {t("albums.addPhoto")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void archiveAlbum(album.id, album.status === "archived")}
                    className="rounded-full border border-black/[0.07] px-3 py-1.5 text-xs text-primary-muted"
                  >
                    {t(album.status === "archived" ? "albums.restore" : "albums.archive")}
                  </button>
                </div>
              </div>
              <p className="mt-1 text-xs text-primary-muted">
                {t("albums.photoCount", { count: Number(album.itemCount || 0) })} · {t("albums.hours", { count: Number(album.grantExpiryHours || 168) })}
              </p>
            </article>
          ))}
          {grants.length > 0 ? (
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-primary">{t("albums.grants")}</h2>
              {grants.map((grant) => (
                <div key={grant.id} className="flex items-center justify-between gap-2 rounded-2xl border border-black/[0.07] bg-surface p-3">
                  <div className="text-sm text-primary">
                    <span className="font-medium">{grant.ownerName || grant.ownerUid}</span>
                    {grant.albumTitle ? <span className="ml-2 text-xs text-primary-muted">{grant.albumTitle}</span> : null}
                    <span className="ml-2 text-xs text-primary-muted">{grant.status}</span>
                  </div>
                  {grant.status === "approved" ? (
                    <button type="button" onClick={() => void revokeGrant(grant.id)} className="rounded-full border border-black/[0.07] px-3 py-1.5 text-xs text-primary-muted">
                      {t("albums.revoke")}
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
          {requests.length > 0 ? (
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-primary">{t("albums.requests")}</h2>
              {requests.map((request) => (
                <div key={request.id} className="flex items-center justify-between gap-2 rounded-2xl border border-black/[0.07] bg-surface p-3">
                  <div className="text-sm text-primary">
                    <span className="font-medium">{request.granteeName || request.granteeUid}</span>
                    {request.albumTitle ? <span className="ml-2 text-xs text-primary-muted">{request.albumTitle}</span> : null}
                    <span className="ml-2 text-xs text-primary-muted">{request.status}</span>
                  </div>
                  {request.status === "requested" ? (
                    <div className="flex gap-2">
                      <button type="button" onClick={() => void decideGrant(request.id, "approved")} className="rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-white">
                        {t("albums.approve")}
                      </button>
                      <button type="button" onClick={() => void decideGrant(request.id, "declined")} className="flex items-center gap-1 rounded-full border border-black/[0.07] px-3 py-1.5 text-xs text-primary-muted">
                        <X size={12} aria-hidden="true" />{t("albums.decline")}
                      </button>
                    </div>
                  ) : request.status === "approved" ? (
                    <button type="button" onClick={() => void revokeGrant(request.id)} className="rounded-full border border-black/[0.07] px-3 py-1.5 text-xs text-primary-muted">
                      {t("albums.revoke")}
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
          <div className="space-y-2">
            <h2 className="text-sm font-semibold text-primary">{t("albums.available")}</h2>
            {availableAlbums.length === 0 ? <p className="text-sm text-primary-muted">{t("albums.noAvailable")}</p> : null}
            {availableAlbums.map((album) => {
              const approved = album.grantStatus === "approved" && Boolean(album.expiresAt) && Date.parse(album.expiresAt || "") > Date.now();
              return (
                <div key={album.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-black/[0.07] bg-surface p-3">
                  <div className="text-sm text-primary">
                    <span className="font-medium">{album.title}</span>
                    <span className="ml-2 text-xs text-primary-muted">{album.ownerName || album.ownerUid}</span>
                    <span className="ml-2 text-xs text-primary-muted">{t("albums.photoCount", { count: album.itemCount })}</span>
                  </div>
                  {approved ? (
                    <button type="button" onClick={() => void openSharedAlbum(album)} disabled={viewingAlbumLoading} className="rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                      {viewingAlbumLoading ? <Loader2 size={13} className="animate-spin" aria-label={tc("loading")} /> : t("albums.open")}
                    </button>
                  ) : album.grantStatus === "requested" ? (
                    <span className="text-xs text-primary-muted">{t("albums.requested")}</span>
                  ) : (
                    <button type="button" onClick={() => void requestAlbumAccess(album)} className="rounded-full border border-black/[0.07] px-3 py-1.5 text-xs font-medium text-primary">
                      {t("albums.requestAccess")}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {viewingAlbum ? (
            <section className="space-y-3 rounded-2xl border border-black/[0.07] bg-surface p-4" aria-label={t("albums.viewerTitle")}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-primary">{viewingAlbum.title}</h2>
                <button type="button" onClick={() => setViewingAlbum(null)} className="rounded-full border border-black/[0.07] px-3 py-1.5 text-xs text-primary-muted">
                  {t("albums.close")}
                </button>
              </div>
              {viewingAlbum.items.length ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {viewingAlbum.items.map((item, index) => (
                    <PrivateAlbumPhoto
                      key={item.id}
                      src={`/api/relationship/albums/${viewingAlbum.id}/items/${item.id}/content`}
                      alt={t("albums.photoAlt", { count: index + 1 })}
                      loadingText={t("albums.photoLoading")}
                      errorText={t("albums.photoUnavailable")}
                      caption={item.caption}
                    />
                  ))}
                </div>
              ) : <p className="text-sm text-primary-muted">{t("albums.noPhotos")}</p>}
            </section>
          ) : null}
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void uploadPhoto(file);
              event.target.value = "";
            }}
          />
          <p className="text-xs text-primary-muted">{t("albums.consentNote")}</p>
        </section>
      ) : null}
      {tab === "spotlight" ? (
        <section className="space-y-4" aria-label={t("tabs.spotlight")}>
          {spotlightError ? <p role="alert" className="text-sm text-rose-700">{spotlightError}</p> : null}
          {spotlightLoading ? <p className="text-sm text-primary-muted">{tc("loading")}</p> : null}
          <p className="text-sm text-primary-muted">
            {t("spotlight.balance", { coins: Number(spotlight.coins || 0) })}
          </p>
          {active ? (
            <div className="rounded-2xl border border-primary bg-surface p-4">
              <p className="text-sm font-semibold text-primary">{t("spotlight.active")}</p>
              <p className="mt-1 text-xs text-primary-muted">
                {t("spotlight.stats", { impressions: Number(active.impressions || 0), taps: Number(active.taps || 0) })}
              </p>
              <button
                type="button"
                onClick={() => void cancelSpotlight()}
                disabled={cancelling}
                className="mt-2 flex items-center gap-1 rounded-full border border-black/[0.07] px-3 py-1.5 text-xs text-primary-muted"
              >
                {cancelling ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <RotateCcw size={12} aria-hidden="true" />}
                {t("spotlight.cancel")}
              </button>
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            {(spotlight.catalog || []).map((item) => (
              <button
                key={item.durationMinutes}
                type="button"
                onClick={() => void buySpotlight(item.durationMinutes)}
                disabled={buying !== null || Boolean(active)}
                className="rounded-2xl border border-black/[0.07] bg-surface p-4 text-left transition-colors hover:border-primary disabled:opacity-50"
              >
                <p className="text-sm font-semibold text-primary">{t("spotlight.minutes", { count: item.durationMinutes })}</p>
                <p className="mt-1 text-xs text-primary-muted">{t("spotlight.price", { coins: item.coins })}</p>
              </button>
            ))}
          </div>
          <p className="text-xs text-primary-muted">{t("spotlight.disclaimer")}</p>
        </section>
      ) : null}
      {tab === "couples" ? (
        <section className="space-y-4" aria-label={t("tabs.couples")}>
          <div className="rounded-2xl border border-black/[0.07] bg-surface p-4">
            <h2 className="text-sm font-semibold text-primary">{t("couples.title")}</h2>
            <p className="mt-1 text-xs text-primary-muted">{t("couples.consentNote")}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <select
                value={selectedPartnerUid}
                onChange={(event) => setSelectedPartnerUid(event.target.value)}
                disabled={couplesLoading || couplesBusy}
                aria-label={t("couples.selectMatch")}
                className="min-w-0 flex-1 rounded-xl border border-black/[0.07] bg-white px-3 py-2 text-sm text-primary"
              >
                <option value="">{t("couples.selectMatch")}</option>
                {availablePartnerUids.map((uid) => (
                  <option key={uid} value={uid}>{partnerLabel(uid)}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void sendCoupleInvitation()}
                disabled={!selectedPartnerUid || couplesBusy || couplesLoading}
                className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {couplesBusy ? tc("saving") : t("couples.send")}
              </button>
            </div>
            {!couplesLoading && matchedPartnerUids.length === 0 ? (
              <p className="mt-2 text-xs text-primary-muted">{t("couples.noMatches")}</p>
            ) : null}
          </div>
          {couplesError ? <p role="alert" className="text-sm text-rose-700">{couplesError}</p> : null}
          {couplesLoading ? <p className="text-sm text-primary-muted">{tc("loading")}</p> : null}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-primary-muted">{t("couples.active")}</h3>
            {couples.map((couple) => {
              const partnerUid = couple.uid_a === user?.uid ? couple.uid_b : couple.uid_a;
              return (
                <article key={couple.id} className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                  {partnerLabel(partnerUid)}
                </article>
              );
            })}
          </div>
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-primary-muted">{t("couples.invitations")}</h3>
            {coupleInvitations.length === 0 && !couplesLoading ? (
              <p className="rounded-xl border border-black/[0.07] bg-surface p-3 text-sm text-primary-muted">{t("couples.none")}</p>
            ) : null}
            {coupleInvitations.map((invitation) => (
              <article key={invitation.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-black/[0.07] bg-surface p-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-primary">{partnerLabel(invitation.other_uid)}</p>
                  <p className="text-xs text-primary-muted">{t(invitation.direction === "incoming" ? "couples.incoming" : "couples.outgoing")} · {invitationStatusLabel(invitation.status)}</p>
                </div>
                {invitation.status === "pending" && invitation.direction === "incoming" ? (
                  <>
                    <button type="button" onClick={() => void respondToCoupleInvitation(invitation, "accept")} disabled={coupleBusyId === invitation.id} className="rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{t("couples.accept")}</button>
                    <button type="button" onClick={() => void respondToCoupleInvitation(invitation, "decline")} disabled={coupleBusyId === invitation.id} className="rounded-full border border-black/[0.07] px-3 py-1.5 text-xs text-primary-muted disabled:opacity-50">{t("couples.decline")}</button>
                  </>
                ) : null}
                {invitation.status === "pending" && invitation.direction === "outgoing" ? (
                  <button type="button" onClick={() => void cancelCoupleInvitation(invitation)} disabled={coupleBusyId === invitation.id} className="rounded-full border border-black/[0.07] px-3 py-1.5 text-xs text-primary-muted disabled:opacity-50">{t("couples.cancel")}</button>
                ) : null}
              </article>
            ))}
          </div>
          {couples.map((couple) => {
            return <RelationshipHealthPanel key={`health-${couple.id}`} coupleId={couple.id} />;
          })}
        </section>
      ) : null}
      <p className="text-xs text-primary-muted">{t("privacyNote")}</p>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/[0.07] bg-surface p-4">
        <div>
          <p className="text-sm font-bold text-primary">{tci("title")}</p>
          <p className="mt-0.5 text-xs text-primary-muted">{tci("subtitle")}</p>
        </div>
        <button
          type="button"
          onClick={() => router.push("/connection-intelligence")}
          className="rounded-full bg-primary px-4 py-2 text-xs font-semibold text-white"
        >
          {tci("openHub")}
        </button>
      </div>
    </div>
  );
}
