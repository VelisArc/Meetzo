"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, Bell, BellOff, Check, Copy, Globe, Image as ImageIcon, Link2, Loader2, Lock, MessageCircle,
  Phone, Pin, Plus, RefreshCw, Search, Send, Shield, Trash2, UserMinus,
  UserPlus, Users, Video, Vote, X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import {
  acceptGroupChatInvite, banGroupChatMember, closeGroupChatPoll, createGroupChat,
  createGroupChatPoll, deleteGroupChat, discoverGroupChats, endGroupChatCall, getGroupChat,
  groupChatMessageAction, inviteToGroupChat,
  joinGroupChat, joinGroupChatCall, kickGroupChatMember, leaveGroupChat, leaveGroupChatCall,
  listGroupChatBans, listGroupChatCalls, listGroupChatLinks, listGroupChatMedia,
  listPinnedGroupChatMessages,
  listGroupChatMembers, listGroupChatMessages, listGroupChatPolls, listGroupChats,
  markGroupChatRead, muteGroupChatMember, parsePollOptions, parsePollSettings, reportGroupChatContent,
  scheduleGroupChatCall, searchGroupChatMessages, sendGroupChatMessage, setGroupChatMemberRole,
  setGroupChatNotificationLevel, unbanGroupChatMember, unmuteGroupChatMember, updateGroupChat,
  voteGroupChatPoll,
  type GroupChat, type GroupChatBan, type GroupChatCall, type GroupChatLink, type GroupChatMedia,
  type GroupChatMember, type GroupChatMessage, type GroupChatNotificationLevel, type GroupChatPoll,
  type GroupChatRole, type GroupChatType, type GroupChatVisibility,
} from "@/lib/groupChats";

type DetailTab = "chat" | "members" | "polls" | "media" | "calls" | "settings";

const TYPES: GroupChatType[] = ["general", "circle", "event", "interest", "support", "private", "announcement"];
const VISIBILITIES: GroupChatVisibility[] = ["public", "private", "hidden", "invite_only"];
const QUICK_REACTIONS = ["❤️", "👍", "😂", "🎉", "😮"];

const cardClass = "rounded-2xl border border-primary/10 bg-white shadow-sm";
const fieldClass =
  "mt-1.5 h-11 w-full rounded-xl border border-primary/10 bg-white px-3 text-sm text-primary outline-none transition focus:border-primary/35 focus:ring-2 focus:ring-primary/10";
const labelClass = "text-xs font-semibold uppercase tracking-wide text-gray-500";
const buttonBase =
  "inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";

function errorText(error: unknown): string {
  return error instanceof Error && error.message ? error.message : "Something went wrong. Please try again.";
}

function formatWhen(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function initials(name: string | null): string {
  return (name || "?").trim().slice(0, 1).toUpperCase();
}

function nameOf(chat: GroupChat): string {
  return chat.name || "Group chat";
}

function Avatar({ name, url, size = 40 }: { name: string | null; url?: string | null; size?: number }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      style={{ width: size, height: size }}
      className="shrink-0 rounded-full object-cover"
    />
  ) : (
    <span
      style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary"
    >
      {initials(name)}
    </span>
  );
}

function RoleBadge({ role }: { role: GroupChatRole }) {
  const tone =
    role === "owner" ? "bg-amber-50 text-amber-700"
      : role === "admin" ? "bg-violet-50 text-violet-700"
        : role === "moderator" ? "bg-sky-50 text-sky-700"
          : role === "banned" ? "bg-rose-50 text-rose-700"
            : "bg-slate-100 text-slate-600";
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{role}</span>;
}

/** In-app confirmation replacing window.confirm — native dialogs block the
    page, ignore safe-area/theme, and read as browser chrome on mobile. */
function ConfirmDialog({
  title, description, confirmLabel, busy, onCancel, onConfirm,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onCancel(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      onClick={(event) => { if (event.target === event.currentTarget) onCancel(); }}
    >
      <div role="alertdialog" aria-modal="true" aria-label={title} className="w-full max-w-sm rounded-t-3xl bg-white p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-xl sm:rounded-2xl sm:pb-6">
        <h2 className="text-lg font-bold text-primary">{title}</h2>
        <p className="mt-2 text-sm text-gray-500">{description}</p>
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className={`${buttonBase} flex-1 border border-primary/10 text-primary hover:bg-primary/5`}>
            Cancel
          </button>
          <button type="button" onClick={onConfirm} disabled={busy} className={`${buttonBase} flex-1 bg-rose-600 text-white hover:bg-rose-700`}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : null} {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function Notice({ notice, onClose }: { notice: { kind: "error" | "success"; text: string } | null; onClose: () => void }) {
  if (!notice) return null;
  return (
    <div
      role="status"
      className={`flex items-start justify-between gap-3 rounded-xl border px-3 py-2 text-sm ${
        notice.kind === "error" ? "border-rose-200 bg-rose-50 text-rose-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"
      }`}
    >
      <span className="min-w-0 break-words">{notice.text}</span>
      <button type="button" onClick={onClose} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100">
        <X size={14} />
      </button>
    </div>
  );
}

export default function GroupChatsHub() {
  const t = useTranslations("groupChats");
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const [mode, setMode] = useState<"mine" | "discover">("mine");
  const [search, setSearch] = useState("");
  const [chats, setChats] = useState<GroupChat[]>([]);
  const [discoveries, setDiscoveries] = useState<GroupChat[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDiscover, setLoadingDiscover] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [notice, setNotice] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [inviteCode, setInviteCode] = useState("");
  const [redeeming, setRedeeming] = useState(false);

  const selected = useMemo(
    () => chats.find((chat) => chat.id === selectedId) || discoveries.find((chat) => chat.id === selectedId) || null,
    [chats, discoveries, selectedId],
  );

  useEffect(() => {
    if (!authLoading && !user) router.push("/auth");
  }, [authLoading, user, router]);

  const loadChats = useCallback(async () => {
    if (!user) return;
    setLoadingList(true);
    try {
      const data = await listGroupChats({ limit: 50 });
      setChats(data.groupChats);
      setSelectedId((current) => current && data.groupChats.some((c) => c.id === current) ? current : null);
    } catch (error) {
      setNotice({ kind: "error", text: errorText(error) });
    } finally {
      setLoadingList(false);
    }
  }, [user]);

  useEffect(() => { void loadChats(); }, [loadChats]);

  // Deep links: notifications point at `/group-chats?id=<chatId>` and shared
  // invites can land on `/group-chats?invite=<code>`. Read them straight from
  // the URL so the page still prerenders as a static export.
  useEffect(() => {
    if (!user || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const deepLinkId = params.get("id");
    if (deepLinkId) setSelectedId(deepLinkId);
    const code = params.get("invite");
    if (code) {
      setInviteCode(code);
      setMode("discover");
    }
  }, [user]);

  const runDiscover = useCallback(async () => {
    if (!user) return;
    setLoadingDiscover(true);
    try {
      const data = await discoverGroupChats({ q: search.trim(), limit: 50 });
      setDiscoveries(data.groupChats);
    } catch (error) {
      setNotice({ kind: "error", text: errorText(error) });
    } finally {
      setLoadingDiscover(false);
    }
  }, [user, search]);

  // Debounced: runDiscover identity changes with every keystroke, so the
  // timer resets per keystroke and only the settled query hits the API.
  useEffect(() => {
    if (mode !== "discover") return;
    const timer = setTimeout(() => { void runDiscover(); }, 400);
    return () => clearTimeout(timer);
  }, [mode, runDiscover]);

  const joinChat = useCallback(async (chat: GroupChat) => {
    try {
      const joined = await joinGroupChat(chat.id);
      setChats((current) => [joined, ...current.filter((c) => c.id !== joined.id)]);
      setDiscoveries((current) => current.filter((c) => c.id !== joined.id));
      setSelectedId(joined.id);
      setMode("mine");
      setNotice({ kind: "success", text: t("joinedToast", { name: joined.name }) });
    } catch (error) {
      setNotice({ kind: "error", text: errorText(error) });
    }
  }, [t]);

  const createChat = useCallback(async (body: Parameters<typeof createGroupChat>[0]) => {
    const created = await createGroupChat(body);
    setChats((current) => [created, ...current]);
    setSelectedId(created.id);
    setMode("mine");
    setCreateOpen(false);
    setNotice({ kind: "success", text: t("createdToast", { name: created.name }) });
  }, [t]);

  const redeemInvite = useCallback(async () => {
    const code = inviteCode.trim();
    if (!code) return;
    setRedeeming(true);
    try {
      const result = await acceptGroupChatInvite(code);
      setInviteCode("");
      const refreshed = await listGroupChats({ limit: 50 });
      setChats(refreshed.groupChats);
      setSelectedId(result.groupChatId);
      setMode("mine");
      setNotice({ kind: "success", text: t("inviteAccepted") });
    } catch (error) {
      setNotice({ kind: "error", text: errorText(error) });
    } finally {
      setRedeeming(false);
    }
  }, [inviteCode, t]);

  const updateChatRow = useCallback((next: GroupChat) => {
    setChats((current) => current.map((c) => (c.id === next.id ? { ...c, ...next } : c)));
  }, []);

  const handleLeft = useCallback(() => {
    if (!selectedId) return;
    setChats((current) => current.filter((c) => c.id !== selectedId));
    setSelectedId(null);
  }, [selectedId]);

  const handleDeleted = useCallback(() => {
    if (selectedId) setChats((current) => current.filter((c) => c.id !== selectedId));
    setSelectedId(null);
    setNotice({ kind: "success", text: t("deletedToast") });
  }, [selectedId, t]);

  if (authLoading) {
    return (
      <div className="flex flex-1 items-center justify-center py-20">
        <Loader2 className="animate-spin text-primary" />
      </div>
    );
  }
  if (!user) return null;

  const visibleChats = mode === "discover" ? discoveries : chats;
  const filteredChats = search.trim() && mode === "mine"
    ? visibleChats.filter((chat) =>
        `${chat.name} ${chat.description || ""}`.toLowerCase().includes(search.trim().toLowerCase()))
    : visibleChats;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-4 p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-primary sm:text-2xl">{t("title")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-gray-500">{t("subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/communities/groups"
            className={`${buttonBase} border border-primary/10 bg-white text-primary hover:bg-primary/5`}
          >
            <Users size={15} /> <span className="hidden sm:inline">Communities</span>
          </Link>
          <Link
            href="/groups"
            className={`${buttonBase} border border-primary/10 bg-white text-primary hover:bg-primary/5`}
          >
            <Link2 size={15} /> <span className="hidden sm:inline">{t("allGroups")}</span>
          </Link>
          <button
            type="button"
            onClick={() => { void loadChats(); if (mode === "discover") void runDiscover(); }}
            className={`${buttonBase} border border-primary/10 bg-white text-primary hover:bg-primary/5`}
            title={t("refresh")}
            aria-label={t("refresh")}
          >
            <RefreshCw size={15} /> <span className="hidden sm:inline">{t("refresh")}</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className={`${buttonBase} bg-primary text-white hover:bg-primary/90`}
          >
            <Plus size={16} /> <span className="hidden min-[420px]:inline">{t("newGroup")}</span>
          </button>
        </div>
      </header>

      <Notice notice={notice} onClose={() => setNotice(null)} />

      <div className="grid gap-4 lg:grid-cols-[minmax(280px,360px)_1fr]">
        {/* On phones the list and the open chat are two screens: selecting a
            chat hides the list (back button in the pane returns), instead of
            stacking both at 420px+ heights the user had to scroll between. */}
        <aside className={`${cardClass} ${selected ? "hidden lg:flex" : "flex"} max-h-[calc(100dvh-11rem)] min-h-[420px] flex-col overflow-hidden`}>
          <div className="flex border-b border-primary/10">
            {(["mine", "discover"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setMode(tab)}
                className={`flex-1 px-3 py-3 text-sm font-semibold transition ${
                  mode === tab ? "border-b-2 border-primary text-primary" : "text-gray-500 hover:text-primary"
                }`}
              >
                {tab === "mine" ? t("myGroups") : t("discover")}
              </button>
            ))}
          </div>

          <div className="border-b border-primary/10 p-3">
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter" && mode === "discover") void runDiscover(); }}
                placeholder={t("searchPlaceholder")}
                className="h-10 w-full rounded-xl border border-primary/10 bg-white pl-9 pr-3 text-sm outline-none focus:border-primary/35 focus:ring-2 focus:ring-primary/10"
              />
            </div>
            {mode === "discover" && (
              <div className="mt-2 flex gap-1">
                <input
                  value={inviteCode}
                  onChange={(event) => setInviteCode(event.target.value)}
                  placeholder={t("inviteCodePlaceholder")}
                  className="h-9 min-w-0 flex-1 rounded-xl border border-primary/10 px-3 text-xs outline-none focus:border-primary/35"
                />
                <button
                  type="button"
                  onClick={() => { void redeemInvite(); }}
                  disabled={redeeming || !inviteCode.trim()}
                  className={`${buttonBase} h-9 px-2 text-xs ${
                    redeeming || !inviteCode.trim() ? "bg-gray-100 text-gray-400" : "bg-primary/10 text-primary hover:bg-primary/20"
                  }`}
                >
                  {redeeming ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} {t("joinWithCode")}
                </button>
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {(mode === "discover" ? loadingDiscover : loadingList) ? (
              <div className="flex items-center justify-center py-10 text-gray-400"><Loader2 className="animate-spin" size={18} /></div>
            ) : filteredChats.length === 0 ? (
              <div className="px-4 py-10 text-center text-sm text-gray-500">
                <p>{mode === "discover" ? t("noDiscover") : t("noGroups")}</p>
                {mode === "mine" && <p className="mt-1 text-xs text-gray-400">{t("noGroupsHint")}</p>}
              </div>
            ) : (
              <ul className="divide-y divide-primary/5">
                {filteredChats.map((chat) => (
                  <li key={chat.id}>
                    <div
                      className={`flex w-full items-start gap-3 px-3 py-3 text-left transition ${
                        selectedId === chat.id ? "bg-primary/5" : "hover:bg-gray-50"
                      }`}
                    >
                      <button type="button" className="flex min-w-0 flex-1 items-start gap-3" onClick={() => setSelectedId(chat.id)}>
                        <Avatar name={nameOf(chat)} url={chat.avatarUrl} size={40} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-primary">{nameOf(chat)}</span>
                            {chat.isPinned && <Pin size={12} className="shrink-0 text-amber-500" />}
                            {chat.unreadCount > 0 && (
                              <span className="ml-auto shrink-0 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {chat.unreadCount > 99 ? "99+" : chat.unreadCount}
                              </span>
                            )}
                          </span>
                          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-gray-500">
                            {chat.visibility === "public" ? <Globe size={11} /> : <Lock size={11} />}
                            <span>{chat.memberCount} {t("members")}</span>
                            {chat.lastMessageAt && <span className="truncate">· {chat.lastMessagePreview || formatWhen(chat.lastMessageAt)}</span>}
                          </span>
                        </span>
                      </button>
                      {mode === "discover" && (
                        <button
                          type="button"
                          onClick={() => { void joinChat(chat); }}
                          className={`${buttonBase} shrink-0 bg-primary/10 px-2 py-1 text-xs text-primary hover:bg-primary/20`}
                        >
                          {t("join")}
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        <section className={`min-w-0 ${selected ? "block" : "hidden lg:block"}`}>
          {selected ? (
            <ChatPane
              key={selected.id}
              chat={selected}
              currentUid={user.uid}
              onChatUpdated={updateChatRow}
              onLeft={handleLeft}
              onDeleted={handleDeleted}
              onNotice={setNotice}
              onBack={() => setSelectedId(null)}
            />
          ) : (
            <div className={`${cardClass} flex min-h-[420px] flex-col items-center justify-center p-10 text-center`}>
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Users size={28} />
              </div>
              <h2 className="mt-4 text-lg font-bold text-primary">{t("selectChat")}</h2>
              <p className="mt-1 max-w-sm text-sm text-gray-500">{t("selectChatHint")}</p>
            </div>
          )}
        </section>
      </div>

      {createOpen && <CreateChatDialog onCancel={() => setCreateOpen(false)} onCreate={createChat} />}
    </div>
  );
}

function CreateChatDialog({
  onCancel,
  onCreate,
}: {
  onCancel: () => void;
  onCreate: (body: Parameters<typeof createGroupChat>[0]) => Promise<void>;
}) {
  const t = useTranslations("groupChats");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [type, setType] = useState<GroupChatType>("general");
  const [visibility, setVisibility] = useState<GroupChatVisibility>("private");
  const [maxMembers, setMaxMembers] = useState(500);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onCancel(); };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onCancel]);

  const submit = async () => {
    if (!name.trim()) { setError(t("nameRequired")); return; }
    setBusy(true);
    setError(null);
    try {
      await onCreate({ name: name.trim(), description: description.trim(), type, visibility, maxMembers });
    } catch (caught) {
      setError(errorText(caught));
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
      onClick={(event) => { if (event.target === event.currentTarget) onCancel(); }}
    >
      <div role="dialog" aria-modal="true" aria-label={t("createTitle")} className="max-h-[96dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-xl sm:rounded-2xl sm:pb-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-primary">{t("createTitle")}</h2>
          <button type="button" onClick={onCancel} aria-label={t("cancel")} className="rounded-lg p-1 text-gray-400 hover:bg-gray-100">
            <X size={18} />
          </button>
        </div>
        <div className="mt-4 space-y-3">
          <div>
            <label className={labelClass} htmlFor="group-name">{t("name")}</label>
            <input id="group-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} className={fieldClass} placeholder={t("namePlaceholder")} />
          </div>
          <div>
            <label className={labelClass} htmlFor="group-description">{t("description")}</label>
            <textarea
              id="group-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={500}
              rows={3}
              className="mt-1.5 w-full rounded-xl border border-primary/10 bg-white px-3 py-2 text-sm outline-none focus:border-primary/35 focus:ring-2 focus:ring-primary/10"
              placeholder={t("descriptionPlaceholder")}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass} htmlFor="group-type">{t("type")}</label>
              <select id="group-type" value={type} onChange={(event) => setType(event.target.value as GroupChatType)} className={fieldClass}>
                {TYPES.map((value) => <option key={value} value={value}>{t(`type_${value}`)}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="group-visibility">{t("visibility")}</label>
              <select id="group-visibility" value={visibility} onChange={(event) => setVisibility(event.target.value as GroupChatVisibility)} className={fieldClass}>
                {VISIBILITIES.map((value) => <option key={value} value={value}>{t(`visibility_${value}`)}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className={labelClass} htmlFor="group-max">{t("maxMembers")}</label>
            <input
              id="group-max"
              type="number"
              min={2}
              max={5000}
              value={maxMembers}
              onChange={(event) => setMaxMembers(Number(event.target.value) || 2)}
              className={fieldClass}
            />
          </div>
          {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className={`${buttonBase} border border-primary/10 text-primary hover:bg-primary/5`}>{t("cancel")}</button>
          <button type="button" onClick={() => { void submit(); }} disabled={busy} className={`${buttonBase} bg-primary text-white hover:bg-primary/90`}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />} {busy ? t("creating") : t("create")}
          </button>
        </div>
      </div>
    </div>
  );
}

function ChatPane({
  chat,
  currentUid,
  onChatUpdated,
  onLeft,
  onDeleted,
  onNotice,
  onBack,
}: {
  chat: GroupChat;
  currentUid: string;
  onChatUpdated: (chat: GroupChat) => void;
  onLeft: () => void;
  onDeleted: () => void;
  onNotice: (notice: { kind: "error" | "success"; text: string }) => void;
  onBack: () => void;
}) {
  const t = useTranslations("groupChats");
  const [tab, setTab] = useState<DetailTab>("chat");
  const [detail, setDetail] = useState<GroupChat>(chat);
  const [messages, setMessages] = useState<GroupChatMessage[]>([]);
  const [messageView, setMessageView] = useState<"all" | "pinned" | "search">("all");
  const [messageQuery, setMessageQuery] = useState("");
  const [toolMessages, setToolMessages] = useState<GroupChatMessage[]>([]);
  const [loadingToolMessages, setLoadingToolMessages] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reactingTo, setReactingTo] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [mediaDraft, setMediaDraft] = useState<{ type: "image" | "video" | "file"; url: string } | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachUrl, setAttachUrl] = useState("");
  const [attachType, setAttachType] = useState<"image" | "video" | "file">("image");
  const [reportTarget, setReportTarget] = useState<GroupChatMessage | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [reporting, setReporting] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    action: () => void;
  } | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const onChatUpdatedRef = useRef(onChatUpdated);

  useEffect(() => { onChatUpdatedRef.current = onChatUpdated; }, [onChatUpdated]);

  const role = detail.myRole;
  const isOwner = role === "owner";
  const isAdmin = role === "owner" || role === "admin";
  const canModerate = isOwner || isAdmin || role === "moderator";

  const refreshChat = useCallback(async () => {
    try {
      const fresh = await getGroupChat(chat.id);
      setDetail(fresh);
      onChatUpdatedRef.current(fresh);
    } catch {
      /* a transient refresh failure must not clear the open view */
    }
  }, [chat.id]);

  const loadMessages = useCallback(async (showLoader = false) => {
    if (showLoader) setLoadingMessages(true);
    try {
      const data = await listGroupChatMessages(chat.id, { limit: 50 });
      setMessages(data.messages);
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    } finally {
      setLoadingMessages(false);
    }
  }, [chat.id, onNotice]);

  const loadPinnedMessages = useCallback(async () => {
    setLoadingToolMessages(true);
    try {
      const data = await listPinnedGroupChatMessages(chat.id);
      setToolMessages(data.messages);
      setMessageView("pinned");
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    } finally {
      setLoadingToolMessages(false);
    }
  }, [chat.id, onNotice]);

  const searchMessages = useCallback(async () => {
    const query = messageQuery.trim();
    if (!query) return;
    setLoadingToolMessages(true);
    try {
      const data = await searchGroupChatMessages(chat.id, query, 50);
      setToolMessages(data.results);
      setMessageView("search");
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    } finally {
      setLoadingToolMessages(false);
    }
  }, [chat.id, messageQuery, onNotice]);

  useEffect(() => { void loadMessages(true); }, [loadMessages]);

  // Poll for new messages while the conversation tab is open. Group chats have
  // no per-room WebSocket channel yet, so a short poll keeps the thread live.
  useEffect(() => {
    if (tab !== "chat") return;
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void loadMessages(false);
    }, 6_000);
    return () => clearInterval(interval);
  }, [tab, loadMessages]);

  useEffect(() => {
    if (tab === "chat" && messages.length > 0) {
      void markGroupChatRead(chat.id).then(() => refreshChat()).catch(() => {});
      const timer = setTimeout(() => endRef.current?.scrollIntoView({ block: "end" }), 50);
      return () => clearTimeout(timer);
    }
  }, [tab, messages.length, chat.id, refreshChat]);

  const sendMessage = async () => {
    const content = draft.trim();
    const attachment = mediaDraft;
    const mediaUrl = attachment ? attachment.url.trim() : "";
    if (!content && !mediaUrl) return;
    setSending(true);
    try {
      await sendGroupChatMessage(chat.id, attachment && mediaUrl
        ? { content: content || mediaUrl, contentType: attachment.type, mediaUrl }
        : { content });
      setDraft("");
      setMediaDraft(null);
      await loadMessages(false);
      await refreshChat();
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    } finally {
      setSending(false);
    }
  };

  const applyAction = async (messageId: string, action: Parameters<typeof groupChatMessageAction>[2], body?: Record<string, unknown>) => {
    setBusy(true);
    try {
      await groupChatMessageAction(chat.id, messageId, action, body);
      await loadMessages(false);
      if (action === "pin" || action === "unpin") await refreshChat();
      if (messageView === "pinned") await loadPinnedMessages();
      if (messageView === "search") await searchMessages();
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    } finally {
      setBusy(false);
      setReactingTo(null);
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    const text = editing.text.trim();
    if (!text) return;
    setBusy(true);
    try {
      await groupChatMessageAction(chat.id, editing.id, "edit", { content: text });
      setEditing(null);
      await loadMessages(false);
      if (messageView === "pinned") await loadPinnedMessages();
      if (messageView === "search") await searchMessages();
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    } finally {
      setBusy(false);
    }
  };

  const submitReport = async () => {
    if (!reportTarget || !reportReason.trim()) return;
    setReporting(true);
    try {
      await reportGroupChatContent(chat.id, {
        reportedUid: reportTarget.senderUid,
        messageId: reportTarget.id,
        reason: reportReason.trim().slice(0, 500),
      });
      onNotice({ kind: "success", text: t("reported") });
      setReportTarget(null);
      setReportReason("");
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    } finally {
      setReporting(false);
    }
  };

  const currentNotificationLevel: GroupChatNotificationLevel = detail.myNotificationLevel || "all";
  const visibleMessages = messageView === "all" ? messages : toolMessages;

  const setNotification = async (level: GroupChatNotificationLevel) => {
    try {
      await setGroupChatNotificationLevel(chat.id, level);
      setDetail((current) => ({ ...current, myNotificationLevel: level }));
      onNotice({ kind: "success", text: t("saved") });
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    }
  };

  const performLeave = async () => {
    setBusy(true);
    try {
      await leaveGroupChat(chat.id);
      setPendingConfirm(null);
      onLeft();
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
      setBusy(false);
      setPendingConfirm(null);
    }
  };

  const leave = () => {
    setPendingConfirm({
      title: t("leaveGroup"),
      description: t("leaveConfirm"),
      confirmLabel: t("leaveGroup"),
      action: () => { void performLeave(); },
    });
  };

  const performDelete = async () => {
    setBusy(true);
    try {
      await deleteGroupChat(chat.id);
      setPendingConfirm(null);
      onDeleted();
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
      setBusy(false);
      setPendingConfirm(null);
    }
  };

  const removeChat = () => {
    setPendingConfirm({
      title: t("deleteGroup"),
      description: t("deleteConfirm"),
      confirmLabel: t("deleteGroup"),
      action: () => { void performDelete(); },
    });
  };

  const tabs: Array<{ id: DetailTab; label: string; icon: typeof MessageCircle }> = [
    { id: "chat", label: t("tabChat"), icon: MessageCircle },
    { id: "members", label: t("tabMembers"), icon: Users },
    { id: "polls", label: t("tabPolls"), icon: Vote },
    { id: "media", label: t("tabMedia"), icon: ImageIcon },
    { id: "calls", label: t("tabCalls"), icon: Phone },
    ...(canModerate ? [{ id: "settings" as DetailTab, label: t("tabSettings"), icon: Shield }] : []),
  ];

  return (
    <div className={`${cardClass} flex min-h-[520px] flex-col overflow-hidden`}>
      <header className="flex flex-wrap items-center gap-3 border-b border-primary/10 p-4">
        <button
          type="button"
          onClick={onBack}
          aria-label={t("backToGroupList")}
          className="rounded-lg p-2 text-primary hover:bg-primary/5 lg:hidden"
        >
          <ArrowLeft size={19} className="rtl:rotate-180" />
        </button>
        <Avatar name={nameOf(detail)} url={detail.avatarUrl} size={46} />
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 truncate text-base font-bold text-primary">
            {nameOf(detail)}
            {detail.visibility === "public" ? <Globe size={13} className="text-gray-400" /> : <Lock size={13} className="text-gray-400" />}
          </h2>
          <p className="truncate text-xs text-gray-500">
            {detail.memberCount} {t("members")} · {detail.messageCount} {t("messages")}
            {detail.myRole && <> · <RoleBadge role={detail.myRole} /></>}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {canModerate && (
            <button
              type="button"
              onClick={() => { void setNotification(currentNotificationLevel === "none" ? "all" : "none"); }}
              className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"
              title={t("notifications")}
            >
              {currentNotificationLevel === "none" ? <BellOff size={16} /> : <Bell size={16} />}
            </button>
          )}
          {isOwner && (
            <button type="button" onClick={() => { void removeChat(); }} disabled={busy} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50" title={t("deleteGroup")}>
              <Trash2 size={16} />
            </button>
          )}
        </div>
      </header>

      {detail.description && <p className="border-b border-primary/10 px-4 py-2 text-sm text-gray-600">{detail.description}</p>}

      <nav className="flex gap-1 overflow-x-auto border-b border-primary/10 px-2">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-semibold transition ${
              tab === id ? "border-primary text-primary" : "border-transparent text-gray-500 hover:text-primary"
            }`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </nav>

      <div className="min-h-0 flex-1">
        {tab === "chat" && (
          <div className="flex h-full min-h-[420px] flex-col">
            <form
              className="flex flex-wrap items-center gap-2 border-b border-primary/10 p-3"
              onSubmit={(event) => { event.preventDefault(); void searchMessages(); }}
            >
              <input
                value={messageQuery}
                onChange={(event) => setMessageQuery(event.target.value.slice(0, 200))}
                placeholder={t("messageSearchPlaceholder")}
                aria-label={t("messageSearchPlaceholder")}
                className="h-10 min-w-[140px] flex-1 rounded-xl border border-primary/10 px-3 text-sm outline-none focus:border-primary/35"
              />
              <button type="submit" disabled={loadingToolMessages || !messageQuery.trim()} className={`${buttonBase} h-10 border border-primary/10 text-primary`}>
                {loadingToolMessages && messageView === "search" ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
                {t("searchMessages")}
              </button>
              <button type="button" onClick={() => { void loadPinnedMessages(); }} disabled={loadingToolMessages} className={`${buttonBase} h-10 border border-primary/10 text-primary`}>
                {loadingToolMessages && messageView === "pinned" ? <Loader2 size={15} className="animate-spin" /> : <Pin size={15} />}
                {t("pinnedMessages")}
              </button>
              {messageView !== "all" && (
                <button type="button" onClick={() => { setMessageView("all"); setToolMessages([]); }} className={`${buttonBase} h-10 text-gray-500`}>
                  {t("allMessages")}
                </button>
              )}
            </form>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {loadingMessages || loadingToolMessages ? (
                <div className="flex justify-center py-10 text-gray-400"><Loader2 className="animate-spin" size={18} /></div>
              ) : visibleMessages.length === 0 ? (
                <p className="py-10 text-center text-sm text-gray-500">
                  {messageView === "search" ? t("noSearchResults") : messageView === "pinned" ? t("noPinnedMessages") : t("noMessages")}
                </p>
              ) : visibleMessages.map((message) => {
                const mine = message.senderUid === currentUid;
                const canDelete = mine || canModerate;
                const reactionEntries = Object.entries(message.reactions).filter(([, users]) => Array.isArray(users) && users.length > 0);
                return (
                  <article key={message.id} className={`group flex gap-2 ${mine ? "flex-row-reverse" : ""}`}>
                    <Avatar name={message.senderName} url={message.senderAvatarUrl} size={32} />
                    <div className={`min-w-0 max-w-[85%] ${mine ? "items-end text-right" : ""}`}>
                      <div className="mb-0.5 flex items-center gap-1.5 text-[11px] text-gray-500">
                        {!mine && <span className="font-semibold text-gray-700">{message.senderName || t("member")}</span>}
                        <span>{formatWhen(message.createdAt)}</span>
                        {message.isEdited && <span>({t("edited")})</span>}
                        {message.isPinned && <Pin size={10} className="text-amber-500" />}
                      </div>
                      {editing?.id === message.id ? (
                        <div className="rounded-xl border border-primary/20 bg-white p-2 text-left">
                          <textarea
                            value={editing.text}
                            onChange={(event) => setEditing({ id: message.id, text: event.target.value })}
                            rows={2}
                            className="w-full resize-none rounded-lg border border-primary/10 px-2 py-1 text-sm outline-none"
                          />
                          <div className="mt-1 flex justify-end gap-1">
                            <button type="button" onClick={() => setEditing(null)} className="rounded-lg px-2 py-1 text-xs text-gray-500">{t("cancel")}</button>
                            <button type="button" onClick={() => { void saveEdit(); }} disabled={busy} className="rounded-lg bg-primary px-2 py-1 text-xs font-semibold text-white">{t("save")}</button>
                          </div>
                        </div>
                      ) : (
                        <div className={`inline-block whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-left text-sm ${
                          mine ? "bg-primary text-white" : "bg-gray-100 text-gray-800"
                        }`}>
                          {message.contentType !== "text" && message.mediaUrl && (
                            <a href={message.mediaUrl} target="_blank" rel="noreferrer" className={`mb-1 flex items-center gap-1 text-xs underline ${mine ? "text-white/90" : "text-primary"}`}>
                              <ImageIcon size={12} /> {message.contentType}
                            </a>
                          )}
                          {message.content}
                        </div>
                      )}
                      {reactionEntries.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {reactionEntries.map(([emoji, users]) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => { void applyAction(message.id, "unreact", { emoji }); }}
                              className="rounded-full border border-primary/10 bg-white px-1.5 py-0.5 text-[11px] hover:border-primary/30"
                              title={t("reactionCount", { count: users.length })}
                            >
                              {emoji} {users.length}
                            </button>
                          ))}
                        </div>
                      )}
                      {reactingTo === message.id && (
                        <div className={`mt-1 flex gap-1 ${mine ? "justify-end" : ""}`}>
                          {QUICK_REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => { void applyAction(message.id, "react", { emoji }); }}
                              className="rounded-full bg-white px-1.5 py-0.5 text-sm shadow-sm hover:scale-110"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className={`mt-0.5 flex items-center gap-2 text-[11px] text-gray-400 ${mine ? "justify-end" : ""} ${reactingTo === message.id ? "" : "transition lg:opacity-0 lg:group-hover:opacity-100 focus-within:opacity-100"}`}>
                        <button type="button" onClick={() => setReactingTo((current) => current === message.id ? null : message.id)} className="hover:text-primary">{t("react")}</button>
                        {mine && message.contentType === "text" && (
                          <button type="button" onClick={() => setEditing({ id: message.id, text: message.content })} className="hover:text-primary">{t("edit")}</button>
                        )}
                        {canModerate && (
                          <button type="button" onClick={() => { void applyAction(message.id, message.isPinned ? "unpin" : "pin"); }} className="hover:text-primary">
                            {message.isPinned ? t("unpin") : t("pin")}
                          </button>
                        )}
                        {canDelete && (
                          <button type="button" onClick={() => { void applyAction(message.id, "delete"); }} className="hover:text-rose-600">{t("delete")}</button>
                        )}
                        {!mine && message.senderUid !== currentUid && (
                          <button type="button" onClick={() => { setReportTarget(message); setReportReason(""); }} className="hover:text-rose-600">{t("report")}</button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
              <div ref={endRef} />
            </div>

            <div className="border-t border-primary/10 p-3">
              {mediaDraft && (
                <div className="mb-2 flex items-center gap-2 rounded-lg bg-gray-50 px-2 py-1 text-xs text-gray-600">
                  <span className="font-semibold uppercase">{mediaDraft.type}</span>
                  <span className="min-w-0 flex-1 truncate">{mediaDraft.url}</span>
                  <button type="button" onClick={() => setMediaDraft(null)} aria-label={t("removeAttachment")}><X size={13} /></button>
                </div>
              )}
              {attachOpen && (
                <form
                  className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-primary/10 bg-gray-50 p-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const url = attachUrl.trim();
                    if (!/^https:\/\//i.test(url)) {
                      onNotice({ kind: "error", text: t("mediaUrlPrompt") });
                      return;
                    }
                    setMediaDraft({ type: attachType, url });
                    setAttachOpen(false);
                    setAttachUrl("");
                  }}
                >
                  <input
                    autoFocus
                    value={attachUrl}
                    onChange={(event) => setAttachUrl(event.target.value)}
                    placeholder="https://…"
                    aria-label={t("mediaUrlPrompt")}
                    className="h-10 min-w-[160px] flex-1 rounded-lg border border-primary/10 bg-white px-3 text-sm outline-none focus:border-primary/35"
                  />
                  <select
                    value={attachType}
                    onChange={(event) => setAttachType(event.target.value === "video" || event.target.value === "file" ? event.target.value : "image")}
                    aria-label={t("mediaTypePrompt")}
                    className="h-10 rounded-lg border border-primary/10 bg-white px-2 text-sm"
                  >
                    <option value="image">Image</option>
                    <option value="video">Video</option>
                    <option value="file">File</option>
                  </select>
                  <button type="submit" className={`${buttonBase} h-10 bg-primary text-white`}>
                    {t("attachMedia")}
                  </button>
                  <button type="button" onClick={() => setAttachOpen(false)} className={`${buttonBase} h-10 text-gray-500`}>
                    {t("cancel")}
                  </button>
                </form>
              )}
              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={() => setAttachOpen((open) => !open)}
                  aria-expanded={attachOpen}
                  className="rounded-xl p-2 text-gray-500 hover:bg-gray-100"
                  title={t("attachMedia")}
                >
                  <ImageIcon size={18} />
                </button>
                <textarea
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); }
                  }}
                  rows={1}
                  maxLength={10000}
                  placeholder={t("messagePlaceholder")}
                  className="max-h-32 min-h-[42px] flex-1 resize-none rounded-xl border border-primary/10 px-3 py-2 text-sm outline-none focus:border-primary/35 focus:ring-2 focus:ring-primary/10"
                />
                <button
                  type="button"
                  onClick={() => { void sendMessage(); }}
                  disabled={sending || (!draft.trim() && !mediaDraft)}
                  className={`${buttonBase} bg-primary px-3 py-2 text-white hover:bg-primary/90`}
                >
                  {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === "members" && <MembersTab chat={detail} currentUid={currentUid} canModerate={canModerate} isOwner={isOwner} isAdmin={isAdmin} onNotice={onNotice} onChanged={() => { void refreshChat(); }} />}
        {tab === "polls" && <PollsTab chat={detail} currentUid={currentUid} onNotice={onNotice} />}
        {tab === "media" && <MediaTab chatId={detail.id} onNotice={onNotice} />}
        {tab === "calls" && <CallsTab chat={detail} currentUid={currentUid} canModerate={canModerate} onNotice={onNotice} />}
        {tab === "settings" && canModerate && (
          <SettingsTab
            chat={detail}
            isOwner={isOwner}
            busy={busy}
            onNotice={onNotice}
            onSaved={(next) => { setDetail(next); onChatUpdated(next); }}
            onLeave={leave}
            onDelete={removeChat}
          />
        )}
      </div>

      {reportTarget && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4"
          onClick={(event) => { if (event.target === event.currentTarget) setReportTarget(null); }}
        >
          <div role="dialog" aria-modal="true" aria-label={t("report")} className="w-full max-w-md rounded-t-3xl bg-white p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-xl sm:rounded-2xl sm:pb-6">
            <h2 className="text-lg font-bold text-primary">{t("report")}</h2>
            <p className="mt-1 line-clamp-2 text-sm text-gray-500">“{reportTarget.content}”</p>
            <label className="mt-4 block text-xs font-semibold uppercase tracking-wide text-gray-500" htmlFor="report-reason">
              {t("reportPrompt")}
            </label>
            <textarea
              id="report-reason"
              autoFocus
              value={reportReason}
              onChange={(event) => setReportReason(event.target.value)}
              rows={3}
              maxLength={500}
              className="mt-1.5 w-full rounded-xl border border-primary/10 px-3 py-2 text-sm outline-none focus:border-primary/35 focus:ring-2 focus:ring-primary/10"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setReportTarget(null)} disabled={reporting} className={`${buttonBase} border border-primary/10 text-primary hover:bg-primary/5`}>
                {t("cancel")}
              </button>
              <button type="button" onClick={() => { void submitReport(); }} disabled={!reportReason.trim() || reporting} className={`${buttonBase} bg-rose-600 text-white hover:bg-rose-700`}>
                {reporting ? <Loader2 size={15} className="animate-spin" /> : null} {t("report")}
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingConfirm && (
        <ConfirmDialog
          title={pendingConfirm.title}
          description={pendingConfirm.description}
          confirmLabel={pendingConfirm.confirmLabel}
          busy={busy}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={pendingConfirm.action}
        />
      )}
    </div>
  );
}

/* ------------------------------ Members ------------------------------ */

function MembersTab({
  chat, currentUid, canModerate, isOwner, isAdmin, onNotice, onChanged,
}: {
  chat: GroupChat;
  currentUid: string;
  canModerate: boolean;
  isOwner: boolean;
  isAdmin: boolean;
  onNotice: (notice: { kind: "error" | "success"; text: string }) => void;
  onChanged: () => void;
}) {
  const t = useTranslations("groupChats");
  const [members, setMembers] = useState<GroupChatMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [inviteUid, setInviteUid] = useState("");
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [bans, setBans] = useState<GroupChatBan[]>([]);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, bansResult] = await Promise.all([
        listGroupChatMembers(chat.id, { limit: 200 }),
        canModerate ? listGroupChatBans(chat.id).catch(() => ({ bans: [] })) : Promise.resolve({ bans: [] as GroupChatBan[] }),
      ]);
      setMembers(list.members);
      setBans(bansResult.bans);
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    } finally {
      setLoading(false);
    }
  }, [chat.id, canModerate, onNotice]);

  useEffect(() => { void load(); }, [load]);

  const act = async (uid: string, run: () => Promise<unknown>, success: string) => {
    setBusyUid(uid);
    try {
      await run();
      onNotice({ kind: "success", text: success });
      await load();
      onChanged();
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    } finally {
      setBusyUid(null);
    }
  };

  const invite = async () => {
    const uid = inviteUid.trim();
    if (!uid) return;
    try {
      const result = await inviteToGroupChat(chat.id, { inviteeUid: uid });
      setInviteUid("");
      setInviteLink(result.inviteCode);
      onNotice({ kind: "success", text: t("invited") });
      await load();
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    }
  };

  const filtered = search.trim()
    ? members.filter((member) => (member.profile?.fullName || member.uid).toLowerCase().includes(search.trim().toLowerCase()))
    : members;

  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("searchMembers")} className="h-10 w-full rounded-xl border border-primary/10 pl-9 pr-3 text-sm outline-none focus:border-primary/35" />
        </div>
        {canModerate && chat.settings.allowInvites !== false && (
          <div className="flex flex-1 gap-1">
            <input value={inviteUid} onChange={(event) => setInviteUid(event.target.value)} placeholder={t("invitePlaceholder")} className="h-10 min-w-0 flex-1 rounded-xl border border-primary/10 px-3 text-sm outline-none focus:border-primary/35" />
            <button type="button" onClick={() => { void invite(); }} className={`${buttonBase} h-10 bg-primary text-white`}>
              <UserPlus size={15} /> {t("invite")}
            </button>
          </div>
        )}
      </div>

      {inviteLink && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          <span className="min-w-0 flex-1 truncate">{t("inviteCode", { code: inviteLink })}</span>
          <button type="button" onClick={() => { void navigator.clipboard?.writeText(inviteLink); }} className="shrink-0 rounded-lg p-1 hover:bg-emerald-100" title={t("copy")}>
            <Copy size={14} />
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-10 text-gray-400"><Loader2 className="animate-spin" size={18} /></div>
      ) : filtered.length === 0 ? (
        <p className="py-8 text-center text-sm text-gray-500">{t("noMembers")}</p>
      ) : (
        <ul className="divide-y divide-primary/5">
          {filtered.map((member) => {
            const name = member.profile?.fullName || member.uid;
            const isSelf = member.uid === currentUid;
            const muted = member.mutedUntil && new Date(member.mutedUntil).getTime() > Date.now();
            return (
              <li key={member.id} className="flex flex-wrap items-center gap-2 py-2.5">
                <Avatar name={name} url={member.profile?.avatarUrl} size={34} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-primary">
                    {name} {isSelf && <span className="text-[11px] font-normal text-gray-400">({t("you")})</span>}
                    {member.status !== "active" && <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{member.status}</span>}
                    {muted && <BellOff size={11} className="text-amber-500" />}
                  </p>
                  <p className="truncate text-[11px] text-gray-400">{t("joinedOn", { date: formatWhen(member.joinedAt) })}</p>
                </div>
                <RoleBadge role={member.role} />
                {!isSelf && canModerate && member.status === "active" && member.role !== "owner" && (
                  <div className="flex items-center gap-1">
                    {isOwner && (
                      <select
                        defaultValue={member.role}
                        onChange={(event) => {
                          const nextRole = event.target.value as "admin" | "moderator" | "member";
                          void act(member.uid, () => setGroupChatMemberRole(chat.id, member.uid, nextRole), t("roleUpdated"));
                        }}
                        className="h-8 rounded-lg border border-primary/10 bg-white px-1 text-xs"
                        aria-label={t("role")}
                      >
                        <option value="member">{t("role_member")}</option>
                        <option value="moderator">{t("role_moderator")}</option>
                        <option value="admin">{t("role_admin")}</option>
                      </select>
                    )}
                    {muted ? (
                      <button type="button" onClick={() => { void act(member.uid, () => unmuteGroupChatMember(chat.id, member.uid), t("unmuted")); }} disabled={busyUid === member.uid} className="rounded-lg px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50">
                        {t("unmute")}
                      </button>
                    ) : (
                      <button type="button" onClick={() => { void act(member.uid, () => muteGroupChatMember(chat.id, member.uid, 3600), t("muted")); }} disabled={busyUid === member.uid} className="rounded-lg px-2 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-100">
                        {t("mute")}
                      </button>
                    )}
                    {isAdmin && (
                      <>
                        <button type="button" onClick={() => { void act(member.uid, () => kickGroupChatMember(chat.id, member.uid), t("removed")); }} disabled={busyUid === member.uid} className="rounded-lg p-1 text-gray-500 hover:bg-gray-100" title={t("kick")}>
                          <UserMinus size={14} />
                        </button>
                        <button type="button" onClick={() => { void act(member.uid, () => banGroupChatMember(chat.id, member.uid, {}), t("banned")); }} disabled={busyUid === member.uid} className="rounded-lg px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50">
                          {t("ban")}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {canModerate && bans.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{t("bannedMembers")}</h3>
          <ul className="space-y-1">
            {bans.map((ban) => (
              <li key={ban.id} className="flex items-center gap-2 rounded-lg bg-gray-50 px-2 py-1.5 text-sm">
                <Avatar name={ban.full_name} url={ban.avatar_url} size={26} />
                <span className="min-w-0 flex-1 truncate">{ban.full_name || ban.uid}</span>
                {ban.reason && <span className="truncate text-xs text-gray-500">{ban.reason}</span>}
                {isAdmin && (
                  <button type="button" onClick={() => { void act(ban.uid, () => unbanGroupChatMember(chat.id, ban.uid), t("unbanned")); }} className="rounded-lg px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50">
                    {t("unban")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ------------------------------- Polls ------------------------------- */

function PollsTab({ chat, currentUid, onNotice }: {
  chat: GroupChat;
  currentUid: string;
  onNotice: (notice: { kind: "error" | "success"; text: string }) => void;
}) {
  const t = useTranslations("groupChats");
  const [polls, setPolls] = useState<GroupChatPoll[]>([]);
  const [loading, setLoading] = useState(true);
  const [question, setQuestion] = useState("");
  const [optionText, setOptionText] = useState("");
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<Record<string, string[]>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listGroupChatPolls(chat.id);
      setPolls(data.polls);
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    } finally {
      setLoading(false);
    }
  }, [chat.id, onNotice]);

  useEffect(() => { void load(); }, [load]);

  const submit = async () => {
    const options = optionText.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 10);
    if (!question.trim() || options.length < 2) {
      onNotice({ kind: "error", text: t("pollValidation") });
      return;
    }
    setCreating(true);
    try {
      await createGroupChatPoll(chat.id, { question: question.trim(), options, allowMultiple });
      setQuestion("");
      setOptionText("");
      setAllowMultiple(false);
      await load();
      onNotice({ kind: "success", text: t("pollCreated") });
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    } finally {
      setCreating(false);
    }
  };

  const vote = async (poll: GroupChatPoll, optionId: string) => {
    const settings = parsePollSettings(poll);
    const chosen = selected[poll.id] || [];
    const next = settings.allowMultiple
      ? (chosen.includes(optionId) ? chosen.filter((id) => id !== optionId) : [...chosen, optionId])
      : [optionId];
    setSelected((current) => ({ ...current, [poll.id]: next }));
    if (next.length === 0) return;
    try {
      await voteGroupChatPoll(chat.id, poll.id, next);
      await load();
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    }
  };

  const close = async (poll: GroupChatPoll) => {
    try {
      await closeGroupChatPoll(chat.id, poll.id);
      await load();
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    }
  };

  return (
    <div className="space-y-4 p-4">
      {chat.settings.allowPolls !== false && (
        <div className="rounded-xl border border-primary/10 bg-gray-50/60 p-3">
          <h3 className="text-sm font-semibold text-primary">{t("newPoll")}</h3>
          <input value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={300} placeholder={t("question")} className="mt-2 h-10 w-full rounded-xl border border-primary/10 px-3 text-sm outline-none focus:border-primary/35" />
          <textarea value={optionText} onChange={(event) => setOptionText(event.target.value)} rows={3} placeholder={t("optionsPlaceholder")} className="mt-2 w-full rounded-xl border border-primary/10 px-3 py-2 text-sm outline-none focus:border-primary/35" />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-xs text-gray-600">
              <input type="checkbox" checked={allowMultiple} onChange={(event) => setAllowMultiple(event.target.checked)} />
              {t("allowMultiple")}
            </label>
            <button type="button" onClick={() => { void submit(); }} disabled={creating} className={`${buttonBase} bg-primary text-white`}>
              {creating ? <Loader2 size={14} className="animate-spin" /> : <Vote size={14} />} {t("createPoll")}
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-8 text-gray-400"><Loader2 className="animate-spin" size={18} /></div>
      ) : polls.length === 0 ? (
        <p className="py-8 text-center text-sm text-gray-500">{t("noPolls")}</p>
      ) : polls.map((poll) => {
        const options = parsePollOptions(poll);
        const settings = parsePollSettings(poll);
        const closed = poll.status !== "active";
        const total = options.reduce((sum, option) => sum + Number(option.vote_count || 0), 0);
        const chosen = selected[poll.id] || [];
        return (
          <div key={poll.id} className="rounded-xl border border-primary/10 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-primary">{poll.question}</p>
                <p className="text-[11px] text-gray-500">
                  {poll.creator_name || t("member")} · {total} {t("votes")} · {closed ? t("closed") : formatWhen(poll.expires_at)}
                </p>
              </div>
              {!closed && (poll.creator_uid === currentUid || chat.myRole === "owner" || chat.myRole === "admin") && (
                <button type="button" onClick={() => { void close(poll); }} className="rounded-lg px-2 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-100">
                  {t("closePoll")}
                </button>
              )}
            </div>
            <ul className="mt-2 space-y-1.5">
              {options.map((option) => {
                const share = total > 0 ? Math.round((Number(option.vote_count || 0) / total) * 100) : 0;
                const picked = chosen.includes(option.id);
                return (
                  <li key={option.id}>
                    <button
                      type="button"
                      disabled={closed}
                      onClick={() => { void vote(poll, option.id); }}
                      className={`relative w-full overflow-hidden rounded-lg border px-3 py-2 text-left text-sm transition ${
                        picked ? "border-primary bg-primary/5" : "border-primary/10 hover:border-primary/30"
                      } disabled:cursor-default`}
                    >
                      <span className="absolute inset-y-0 left-0 bg-primary/10" style={{ width: `${share}%` }} />
                      <span className="relative flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5">
                          {picked && <Check size={13} className="text-primary" />} {option.text}
                        </span>
                        <span className="text-xs text-gray-500">{option.vote_count} · {share}%</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {settings.allowMultiple && !closed && <p className="mt-1 text-[11px] text-gray-400">{t("multipleHint")}</p>}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------- Media ------------------------------- */

function MediaTab({ chatId, onNotice }: { chatId: string; onNotice: (notice: { kind: "error" | "success"; text: string }) => void }) {
  const t = useTranslations("groupChats");
  const [media, setMedia] = useState<GroupChatMedia[]>([]);
  const [links, setLinks] = useState<GroupChatLink[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [mediaResult, linksResult] = await Promise.all([
          listGroupChatMedia(chatId, { limit: 60 }),
          listGroupChatLinks(chatId, { limit: 60 }),
        ]);
        if (!active) return;
        setMedia(mediaResult.media);
        setLinks(linksResult.links);
      } catch (error) {
        if (active) onNotice({ kind: "error", text: errorText(error) });
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [chatId, onNotice]);

  if (loading) return <div className="flex justify-center py-10 text-gray-400"><Loader2 className="animate-spin" size={18} /></div>;

  return (
    <div className="space-y-4 p-4">
      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{t("tabMedia")}</h3>
        {media.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">{t("noMedia")}</p>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {media.map((item) => (
              <a key={item.id} href={item.mediaUrl} target="_blank" rel="noreferrer" className="group relative block overflow-hidden rounded-xl border border-primary/10">
                {item.mediaType === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.mediaThumbnailUrl || item.mediaUrl} alt="" className="h-28 w-full object-cover transition group-hover:scale-105" />
                ) : (
                  <span className="flex h-28 w-full items-center justify-center bg-gray-50 text-gray-400"><ImageIcon size={22} /></span>
                )}
                <span className="absolute bottom-0 left-0 right-0 truncate bg-black/50 px-2 py-1 text-[10px] text-white">
                  {item.senderName || item.mediaType}
                </span>
              </a>
            ))}
          </div>
        )}
      </div>

      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{t("sharedLinks")}</h3>
        {links.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">{t("noLinks")}</p>
        ) : (
          <ul className="divide-y divide-primary/5">
            {links.map((link) => (
              <li key={link.id} className="py-2">
                <a href={link.url} target="_blank" rel="noreferrer" className="flex items-start gap-2 text-sm text-primary hover:underline">
                  <Link2 size={14} className="mt-0.5 shrink-0" />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{link.title || link.url}</span>
                    <span className="block truncate text-xs text-gray-500">{link.domain || link.senderName}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/* ------------------------------- Calls ------------------------------- */

function CallsTab({ chat, currentUid, canModerate, onNotice }: {
  chat: GroupChat;
  currentUid: string;
  canModerate: boolean;
  onNotice: (notice: { kind: "error" | "success"; text: string }) => void;
}) {
  const t = useTranslations("groupChats");
  const [calls, setCalls] = useState<GroupChatCall[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [callType, setCallType] = useState<"voice" | "video">("voice");
  const [creating, setCreating] = useState(false);
  const [joinedCall, setJoinedCall] = useState<{ callId: string; iceCount: number; relay: boolean } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listGroupChatCalls(chat.id);
      setCalls(data.calls);
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    } finally {
      setLoading(false);
    }
  }, [chat.id, onNotice]);

  useEffect(() => { void load(); }, [load]);

  const schedule = async () => {
    setCreating(true);
    try {
      await scheduleGroupChatCall(chat.id, { callType, title: title.trim() || undefined });
      setTitle("");
      await load();
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    } finally {
      setCreating(false);
    }
  };

  const join = async (call: GroupChatCall) => {
    try {
      const result = await joinGroupChatCall(chat.id, call.id);
      setJoinedCall({
        callId: call.id,
        iceCount: Array.isArray(result.iceServers?.iceServers) ? result.iceServers.iceServers.length : 0,
        relay: Boolean(result.iceServers?.relayAvailable),
      });
      await load();
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    }
  };

  const leave = async (call: GroupChatCall) => {
    try {
      await leaveGroupChatCall(chat.id, call.id);
      setJoinedCall((current) => current?.callId === call.id ? null : current);
      await load();
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    }
  };

  const end = async (call: GroupChatCall) => {
    try {
      await endGroupChatCall(chat.id, call.id);
      setJoinedCall((current) => current?.callId === call.id ? null : current);
      await load();
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    }
  };

  return (
    <div className="space-y-4 p-4">
      {chat.settings.allowVoice !== false && (
        <div className="flex flex-wrap items-end gap-2 rounded-xl border border-primary/10 bg-gray-50/60 p-3">
          <div className="min-w-[160px] flex-1">
            <label className={labelClass} htmlFor="call-title">{t("scheduleCall")}</label>
            <input id="call-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} placeholder={t("callTitlePlaceholder")} className="mt-1 h-10 w-full rounded-xl border border-primary/10 px-3 text-sm outline-none focus:border-primary/35" />
          </div>
          <select value={callType} onChange={(event) => setCallType(event.target.value === "video" ? "video" : "voice")} className="h-10 rounded-xl border border-primary/10 px-2 text-sm">
            <option value="voice">{t("voice")}</option>
            <option value="video">{t("video")}</option>
          </select>
          <button type="button" onClick={() => { void schedule(); }} disabled={creating} className={`${buttonBase} h-10 bg-primary text-white`}>
            {creating ? <Loader2 size={14} className="animate-spin" /> : callType === "video" ? <Video size={14} /> : <Phone size={14} />} {t("schedule")}
          </button>
        </div>
      )}

      {joinedCall && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {t("callJoined", { count: joinedCall.iceCount })}{joinedCall.relay ? ` · ${t("relayAvailable")}` : ""}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-8 text-gray-400"><Loader2 className="animate-spin" size={18} /></div>
      ) : calls.length === 0 ? (
        <p className="py-8 text-center text-sm text-gray-500">{t("noCalls")}</p>
      ) : (
        <ul className="divide-y divide-primary/5">
          {calls.map((call) => {
            const ended = call.status === "ended" || call.status === "cancelled";
            const isHost = call.host_uid === currentUid;
            return (
              <li key={call.id} className="flex flex-wrap items-center gap-2 py-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary">
                  {call.call_type === "video" ? <Video size={16} /> : <Phone size={16} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-primary">{call.title || t(call.call_type === "video" ? "callType_video" : "callType_voice")}</p>
                  <p className="text-[11px] text-gray-500">
                    {call.host_name || t("member")} · {call.participant_count} {t("participants")} · {formatWhen(call.scheduled_at || call.created_at)}
                  </p>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  call.status === "live" ? "bg-emerald-50 text-emerald-700" : ended ? "bg-slate-100 text-slate-500" : "bg-sky-50 text-sky-700"
                }`}>
                  {t(`callStatus_${call.status}`)}
                </span>
                {!ended && (
                  <div className="flex gap-1">
                    {joinedCall?.callId === call.id ? (
                      <button type="button" onClick={() => { void leave(call); }} className="rounded-lg px-2 py-1 text-xs font-semibold text-gray-600 hover:bg-gray-100">{t("leaveCall")}</button>
                    ) : (
                      <button type="button" onClick={() => { void join(call); }} className="rounded-lg px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50">{t("joinCall")}</button>
                    )}
                    {(isHost || canModerate) && (
                      <button type="button" onClick={() => { void end(call); }} className="rounded-lg px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50">{t("endCall")}</button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------ Settings ----------------------------- */

function SettingsTab({
  chat, isOwner, busy, onNotice, onSaved, onLeave, onDelete,
}: {
  chat: GroupChat;
  isOwner: boolean;
  busy: boolean;
  onNotice: (notice: { kind: "error" | "success"; text: string }) => void;
  onSaved: (chat: GroupChat) => void;
  onLeave: () => void;
  onDelete: () => void;
}) {
  const t = useTranslations("groupChats");
  const [name, setName] = useState(chat.name);
  const [description, setDescription] = useState(chat.description || "");
  const [visibility, setVisibility] = useState<GroupChatVisibility>(chat.visibility);
  const [maxMembers, setMaxMembers] = useState(chat.maxMembers);
  const [settings, setSettings] = useState(chat.settings || {});
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const next = await updateGroupChat(chat.id, {
        name: name.trim(),
        description: description.trim(),
        visibility,
        maxMembers,
        settings,
      });
      onSaved(next);
      onNotice({ kind: "success", text: t("saved") });
    } catch (error) {
      onNotice({ kind: "error", text: errorText(error) });
    } finally {
      setSaving(false);
    }
  };

  const toggle = (key: keyof typeof settings) => {
    setSettings((current) => ({ ...current, [key]: current[key] === false }));
  };

  return (
    <div className="space-y-4 p-4">
      <h3 className="text-sm font-semibold text-primary">{t("settingsTitle")}</h3>
      <div className="space-y-3">
        <div>
          <label className={labelClass} htmlFor="settings-name">{t("name")}</label>
          <input id="settings-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} className={fieldClass} />
        </div>
        <div>
          <label className={labelClass} htmlFor="settings-description">{t("description")}</label>
          <textarea id="settings-description" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={500} rows={2} className="mt-1.5 w-full rounded-xl border border-primary/10 px-3 py-2 text-sm outline-none focus:border-primary/35" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelClass} htmlFor="settings-visibility">{t("visibility")}</label>
            <select id="settings-visibility" value={visibility} onChange={(event) => setVisibility(event.target.value as GroupChatVisibility)} className={fieldClass}>
              {VISIBILITIES.map((value) => <option key={value} value={value}>{t(`visibility_${value}`)}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="settings-max">{t("maxMembers")}</label>
            <input id="settings-max" type="number" min={2} max={5000} value={maxMembers} onChange={(event) => setMaxMembers(Number(event.target.value) || 2)} className={fieldClass} />
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {([
            ["allowInvites", t("allowInvites")],
            ["allowMedia", t("allowMedia")],
            ["allowPolls", t("allowPolls")],
            ["allowVoice", t("allowVoice")],
          ] as Array<[keyof typeof settings, string]>).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 rounded-xl border border-primary/10 px-3 py-2 text-sm text-gray-700">
              <input type="checkbox" checked={settings[key] !== false} onChange={() => toggle(key)} />
              {label}
            </label>
          ))}
        </div>
      </div>

      <div className="flex justify-end">
        <button type="button" onClick={() => { void save(); }} disabled={saving || busy || !name.trim()} className={`${buttonBase} bg-primary text-white`}>
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {saving ? t("saving") : t("save")}
        </button>
      </div>

      <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3">
        <h4 className="text-sm font-semibold text-rose-700">{t("dangerZone")}</h4>
        <div className="mt-2 flex flex-wrap gap-2">
          {chat.myRole !== "owner" && (
            <button type="button" onClick={onLeave} disabled={busy} className={`${buttonBase} border border-rose-200 bg-white text-rose-700 hover:bg-rose-100`}>
              <UserMinus size={14} /> {t("leaveGroup")}
            </button>
          )}
          {isOwner && (
            <button type="button" onClick={onDelete} disabled={busy} className={`${buttonBase} bg-rose-600 text-white hover:bg-rose-700`}>
              <Trash2 size={14} /> {t("deleteGroup")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
