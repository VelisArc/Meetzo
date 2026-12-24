"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight, CalendarDays, Check, Globe, Loader2, Lock, MessageCircle,
  Phone, Pin, Plus, Shield, Users, Vote,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { getApiUrl } from "@/lib/api";
import { discoverGroupChats, listGroupChats, type GroupChat } from "@/lib/groupChats";
import { getCircles, type Circle } from "@/lib/community";

/**
 * Unified Groups hub.
 *
 * Meetzo has three group systems that grew separately — group chats
 * (/group-chats), community groups (/communities/groups) and circles
 * (/api/communities). Each keeps its own deep-linkable home because
 * notifications and invites point straight into them, but nothing tied them
 * together: the drawer listed two near-identical entries and circles had no
 * front door at all. This hub is the front door — counts, jump-back-in and
 * discovery in one place — and leaves each system to do what it is best at.
 */

interface CommunityGroupSummary {
  id: string;
  name: string;
  description: string;
  category: string;
  privacy: "public" | "private" | "secret";
  memberCount: number;
  postCount: number;
  isVerified?: boolean;
}

function formatWhen(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const now = new Date();
  return date.toDateString() === now.toDateString()
    ? date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function initials(name: string | null): string {
  return (name || "?").trim().slice(0, 1).toUpperCase();
}

function Avatar({ name, url, size = 44 }: { name: string | null; url?: string | null; size?: number }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" style={{ width: size, height: size }} className="shrink-0 rounded-full object-cover" />
  ) : (
    <span
      style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary"
    >
      {initials(name)}
    </span>
  );
}

const FEATURES: Array<{
  href: string;
  title: string;
  blurb: string;
  icon: typeof MessageCircle;
  points: string[];
}> = [
  {
    href: "/group-chats",
    title: "Group chats",
    blurb: "Live conversation in private circles and public rooms.",
    icon: MessageCircle,
    points: ["Realtime threads & reactions", "Polls, media & group calls", "Roles, bans and invite links"],
  },
  {
    href: "/communities/groups",
    title: "Communities",
    blurb: "Interest groups built around posts, events and requests.",
    icon: Users,
    points: ["Posts, comments & likes", "Polls and event posts", "Join requests & invitations"],
  },
  {
    href: "/communities/groups",
    title: "Circles",
    blurb: "Smaller interest circles to meet people around a topic.",
    icon: Globe,
    points: ["Topic-based circles", "Discussions & circle events", "Member-led moderation"],
  },
];

export default function GroupsHub() {
  const t = useTranslations("groupsHub");
  const { user, loading: authLoading } = useAuth();
  const [myChats, setMyChats] = useState<GroupChat[]>([]);
  const [discovered, setDiscovered] = useState<GroupChat[]>([]);
  const [communities, setCommunities] = useState<CommunityGroupSummary[]>([]);
  const [circles, setCircles] = useState<Circle[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!user) {
      setLoading(false);
      setFailed(false);
      return;
    }
    setLoading(true);
    setFailed(false);
    const [mine, discover, comms, circ] = await Promise.allSettled([
      listGroupChats({ limit: 50 }),
      discoverGroupChats({ limit: 6 }),
      fetch(getApiUrl("/api/community/groups?limit=50"), { credentials: "include" }).then(async (res) => {
        if (!res.ok) throw new Error("communities");
        return res.json() as Promise<{ groups: CommunityGroupSummary[] }>;
      }),
      getCircles({ limit: 6 }),
    ]);

    if (mine.status === "fulfilled") setMyChats(mine.value.groupChats);
    if (discover.status === "fulfilled") setDiscovered(discover.value.groupChats);
    if (comms.status === "fulfilled") setCommunities(comms.value.groups || []);
    if (circ.status === "fulfilled") setCircles(circ.value.circles || []);

    if ([mine, discover, comms, circ].every((result) => result.status === "rejected")) {
      setFailed(true);
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    void load();
  }, [authLoading, load]);

  const totalUnread = myChats.reduce((sum, chat) => sum + (chat.unreadCount || 0), 0);
  const jumpBackIn = myChats.slice(0, 6);
  const topCommunities = [...communities].sort((a, b) => b.memberCount - a.memberCount).slice(0, 4);

  return (
    <div className="mx-auto w-full max-w-7xl px-3 py-5 sm:px-6 sm:py-7">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="shrink-0 rounded-xl bg-primary p-2.5">
            <Users className="h-6 w-6 text-white" />
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold tracking-tight text-primary sm:text-2xl">Groups</h1>
            <p className="text-sm text-primary-muted">{t("subtitle")}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/group-chats"
            prefetch={false}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90 sm:px-4"
          >
            <Plus size={16} /> <span className="hidden min-[420px]:inline">{t("newGroupChat")}</span>
          </Link>
          <Link
            href="/communities/groups"
            prefetch={false}
            className="inline-flex items-center gap-1.5 rounded-xl border border-primary/15 bg-white px-3.5 py-2.5 text-sm font-semibold text-primary hover:bg-primary/5 sm:px-4"
          >
            <span className="hidden min-[420px]:inline">{t("newCommunity")}</span><span className="min-[420px]:hidden">Community</span>
          </Link>
        </div>
      </header>

      {!authLoading && !user && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/10 bg-white p-5 shadow-sm">
          <div className="min-w-0">
            <h2 className="font-semibold text-primary">{t("signInTitle")}</h2>
            <p className="mt-1 text-sm text-primary-muted">{t("signInBody")}</p>
          </div>
          <Link href="/auth" className="shrink-0 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-white hover:opacity-90">
            Sign in
          </Link>
        </div>
      )}

      {failed && user && (
        <div role="alert" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          <span>{t("loadError")}</span>
          <button type="button" onClick={() => { void load(); }} className="rounded-full bg-white px-4 py-1.5 font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100">
            Try again
          </button>
        </div>
      )}

      {/* Ecosystem entry cards */}
      <section aria-label={t("spacesAria")} className="mt-6 grid gap-4 md:grid-cols-3">
        {FEATURES.map((feature) => (
          <Link
            key={feature.title}
            href={feature.href}
            prefetch={false}
            className="group flex flex-col rounded-2xl border border-primary/10 bg-white p-5 shadow-sm transition hover:border-primary/25 hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <feature.icon size={20} />
              </span>
              <ArrowRight size={16} className="text-primary-muted transition-transform group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5" />
            </div>
            <h2 className="mt-3 text-lg font-bold text-primary">{feature.title}</h2>
            <p className="mt-1 text-sm text-primary-muted">{feature.blurb}</p>
            <ul className="mt-3 space-y-1.5">
              {feature.points.map((point) => (
                <li key={point} className="flex items-start gap-2 text-sm text-primary/80">
                  <Check size={14} className="mt-0.5 shrink-0 text-emerald-600" />
                  {point}
                </li>
              ))}
            </ul>
            <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
              Open {feature.title.toLowerCase()}
            </span>
          </Link>
        ))}
      </section>

      {/* Stats strip */}
      <section aria-label={t("glanceAria")} className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: "My group chats", value: user ? (myChats.length >= 50 ? "50+" : String(myChats.length)) : "—", icon: MessageCircle },
          { label: "Unread messages", value: user ? String(totalUnread) : "—", icon: Pin },
          { label: "Communities listed", value: loading ? "…" : String(communities.length), icon: Users },
          { label: "Public chats to discover", value: loading ? "…" : String(discovered.length), icon: Globe },
        ].map((stat) => (
          <div key={stat.label} className="rounded-2xl border border-primary/10 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-primary-muted">{stat.label}</p>
              <stat.icon size={16} className="shrink-0 text-primary/50" />
            </div>
            <p className="mt-2 text-2xl font-bold tabular-nums text-primary">{stat.value}</p>
          </div>
        ))}
      </section>

      {loading ? (
        <div className="mt-6 flex items-center justify-center py-16 text-primary-muted" role="status" aria-label={t("loadingGroups")}>
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          {/* Jump back in */}
          <section aria-labelledby="jump-back-in" className="overflow-hidden rounded-2xl border border-primary/10 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-primary/10 px-5 py-4">
              <h2 id="jump-back-in" className="flex items-center gap-2 font-semibold text-primary">
                <MessageCircle size={17} /> Jump back in
              </h2>
              <Link href="/group-chats" prefetch={false} className="text-sm font-semibold text-primary hover:underline">{t("viewAll")}</Link>
            </div>
            {jumpBackIn.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-primary-muted">
                {user ? "You have no group chats yet. Create one or discover a public room." : "Sign in to see your group chats."}
              </p>
            ) : (
              <ul className="divide-y divide-primary/5">
                {jumpBackIn.map((chat) => (
                  <li key={chat.id}>
                    <Link href={`/group-chats?id=${encodeURIComponent(chat.id)}`} className="flex items-center gap-3 px-5 py-3.5 transition hover:bg-primary/[0.03]">
                      <Avatar name={chat.name} url={chat.avatarUrl} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-primary">{chat.name || "Group chat"}</span>
                          {chat.isPinned && <Pin size={12} className="shrink-0 text-amber-500" />}
                          {chat.visibility === "public" ? <Globe size={12} className="shrink-0 text-primary-muted" /> : <Lock size={12} className="shrink-0 text-primary-muted" />}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-primary-muted">
                          {chat.lastMessagePreview || `${chat.memberCount} members`}
                          {chat.lastMessageAt ? ` · ${formatWhen(chat.lastMessageAt)}` : ""}
                        </span>
                      </span>
                      {chat.unreadCount > 0 && (
                        <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-white">
                          {chat.unreadCount > 99 ? "99+" : chat.unreadCount}
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Active communities */}
          <section aria-labelledby="active-communities" className="overflow-hidden rounded-2xl border border-primary/10 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-primary/10 px-5 py-4">
              <h2 id="active-communities" className="flex items-center gap-2 font-semibold text-primary">
                <Users size={17} /> Active communities
              </h2>
              <Link href="/communities/groups" prefetch={false} className="text-sm font-semibold text-primary hover:underline">{t("viewAll")}</Link>
            </div>
            {topCommunities.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-primary-muted">
                No communities to show yet. Start the first one.
              </p>
            ) : (
              <ul className="divide-y divide-primary/5">
                {topCommunities.map((group) => (
                  <li key={group.id}>
                    <Link href={`/communities/groups?groupId=${encodeURIComponent(group.id)}`} className="flex items-center gap-3 px-5 py-3.5 transition hover:bg-primary/[0.03]">
                      <Avatar name={group.name} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-primary">{group.name}</span>
                          {group.isVerified && (
                            <span className="shrink-0 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700">Verified</span>
                          )}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-primary-muted">
                          {group.category} · {group.memberCount.toLocaleString()} members · {group.postCount.toLocaleString()} posts
                        </span>
                      </span>
                      {group.privacy === "public" ? <Globe size={14} className="shrink-0 text-primary-muted" /> : <Lock size={14} className="shrink-0 text-primary-muted" />}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Discover + circles */}
          <section aria-labelledby="discover-chats" className="overflow-hidden rounded-2xl border border-primary/10 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-primary/10 px-5 py-4">
              <h2 id="discover-chats" className="flex items-center gap-2 font-semibold text-primary">
                <Globe size={17} /> Discover group chats
              </h2>
              <Link href="/group-chats" prefetch={false} className="text-sm font-semibold text-primary hover:underline">Discover</Link>
            </div>
            {discovered.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-primary-muted">{t("noPublicChats")}</p>
            ) : (
              <ul className="divide-y divide-primary/5">
                {discovered.slice(0, 4).map((chat) => (
                  <li key={chat.id}>
                    <Link href={`/group-chats?id=${encodeURIComponent(chat.id)}`} className="flex items-center gap-3 px-5 py-3.5 transition hover:bg-primary/[0.03]">
                      <Avatar name={chat.name} url={chat.avatarUrl} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-primary">{chat.name || "Group chat"}</span>
                        <span className="mt-0.5 block truncate text-xs text-primary-muted">
                          {chat.type} · {chat.memberCount.toLocaleString()} members
                        </span>
                      </span>
                      <ArrowRight size={15} className="shrink-0 text-primary-muted rtl:-scale-x-100" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="circles-preview" className="overflow-hidden rounded-2xl border border-primary/10 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-primary/10 px-5 py-4">
              <h2 id="circles-preview" className="flex items-center gap-2 font-semibold text-primary">
                <Shield size={17} /> Circles to explore
              </h2>
              <Link href="/communities/groups" prefetch={false} className="text-sm font-semibold text-primary hover:underline">{t("browseCommunities")}</Link>
            </div>
            {circles.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-primary-muted">
                No circles listed yet — communities are where interest groups live today.
              </p>
            ) : (
              <ul className="divide-y divide-primary/5">
                {circles.slice(0, 4).map((circle) => (
                  <li key={circle.id}>
                    <Link href="/communities/groups" className="flex items-center gap-3 px-5 py-3.5 transition hover:bg-primary/[0.03]">
                      <Avatar name={circle.name || null} url={circle.avatarUrl} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-primary">{circle.name || "Circle"}</span>
                        <span className="mt-0.5 block truncate text-xs text-primary-muted">
                          {circle.type || "interest"} · {(circle.memberCount || 0).toLocaleString()} members
                          {circle.topic ? ` · ${circle.topic}` : ""}
                        </span>
                      </span>
                      <ArrowRight size={15} className="shrink-0 text-primary-muted rtl:-scale-x-100" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-primary/10 px-5 py-3 text-xs text-primary-muted">
              <span className="flex items-center gap-1.5"><Vote size={13} /> Polls</span>
              <span className="flex items-center gap-1.5"><CalendarDays size={13} /> Events</span>
              <span className="flex items-center gap-1.5"><Phone size={13} /> {t("groupCalls")}</span>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
