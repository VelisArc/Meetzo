"use client";

import { useState, useEffect, useCallback as _useCallback } from "react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { getApiUrl } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { 
  Users, 
  Plus, 
  Search, 
  Filter as _Filter, 
  MapPin as _MapPin, 
  Globe, 
  Lock, 
  Shield,
  ChevronRight as _ChevronRight,
  Settings as _Settings,
  MoreHorizontal,
  Bell as _Bell,
  Share2 as _Share2,
  Flag,
  ArrowLeft as _ArrowLeft,
  Check as _Check,
  X,
  Loader2,
  Heart,
  MessageSquare,
  Send,
  Edit as _Edit,
  Trash2 as _Trash2,
  UserPlus as _UserPlus,
  Crown,
  ShieldCheck,
  Ban as _Ban,
  Mail,
  Calendar,
  MapPin as MapPinIcon,
  Image as ImageIcon,
  BarChart2,
  Briefcase,
  Sparkles,
  Gamepad2,
  Plane,
  Dumbbell,
  Utensils,
  Music,
  Palette,
  Cpu,
  Info,
  User,
  CheckCircle2,
  UserMinus,
  Link2,
} from "lucide-react";
import Image from "next/image";

interface CommunityGroup {
  id: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  coverImageUrl?: string;
  iconUrl?: string;
  privacy: "public" | "private" | "secret";
  membershipType: "open" | "approval" | "invite_only";
  ownerUid: string;
  memberCount: number;
  postCount: number;
  isVerified: boolean;
  rules?: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  maxMembers?: number;
  createdAt: string;
  updatedAt: string;
}

interface GroupMember {
  groupId: string;
  uid: string;
  role: "owner" | "admin" | "moderator" | "member";
  status: "active" | "pending" | "banned" | "left";
  joinedAt: string;
  invitedBy?: string;
  notificationsEnabled: boolean;
  lastReadAt?: string;
}

interface CommunityGroupInvitation {
  id: string;
  groupId: string;
  inviterUid: string;
  status: "pending";
  message?: string;
  createdAt: string;
  groupName?: string;
  inviterName?: string;
}

interface PollData {
  question: string;
  options: string[];
  allowMultiple: boolean;
  endsAt?: string;
  votes: Record<string, string[]>;
}

interface EventData {
  title: string;
  description: string;
  startAt: string;
  endAt?: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  isOnline: boolean;
  meetingUrl?: string;
  maxAttendees?: number;
  rsvps: Record<string, "going" | "interested" | "not_going">;
}

interface GroupPost {
  id: string;
  groupId: string;
  authorUid: string;
  content: string;
  mediaUrls: string[];
  mediaTypes: string[];
  pollData?: PollData;
  eventData?: EventData;
  isPinned: boolean;
  isAnnouncement: boolean;
  likeCount: number;
  commentCount: number;
  shareCount: number;
  createdAt: string;
  updatedAt: string;
  author?: {
    uid: string;
    fullName: string;
    photos: string[];
    verified: string;
  };
  liked?: boolean;
}

const CATEGORIES = [
  { value: "all", label: "All", icon: Globe },
  { value: "dating", label: "Dating", icon: Heart },
  { value: "friendship", label: "Friendship", icon: Users },
  { value: "hobby", label: "Hobbies", icon: ImageIcon },
  { value: "professional", label: "Professional", icon: Briefcase },
  { value: "support", label: "Support", icon: ShieldCheck },
  { value: "local", label: "Local", icon: MapPinIcon },
  { value: "interest", label: "Interests", icon: Sparkles },
  { value: "wellness", label: "Wellness", icon: Heart },
  { value: "gaming", label: "Gaming", icon: Gamepad2 },
  { value: "travel", label: "Travel", icon: Plane },
  { value: "fitness", label: "Fitness", icon: Dumbbell },
  { value: "food", label: "Food", icon: Utensils },
  { value: "music", label: "Music", icon: Music },
  { value: "art", label: "Art", icon: Palette },
  { value: "tech", label: "Tech", icon: Cpu },
  { value: "other", label: "Other", icon: MoreHorizontal },
];

const PRIVACY_LABELS = {
  public: { label: "Public", icon: Globe, color: "text-emerald-700 bg-emerald-50 ring-1 ring-emerald-600/20" },
  private: { label: "Private", icon: Lock, color: "text-amber-700 bg-amber-50 ring-1 ring-amber-600/20" },
  secret: { label: "Secret", icon: Shield, color: "text-rose-700 bg-rose-50 ring-1 ring-rose-600/20" },
};

const MEMBERSHIP_LABELS = {
  open: { label: "Open", icon: Globe },
  approval: { label: "Approval Required", icon: ShieldCheck },
  invite_only: { label: "Invite Only", icon: Mail },
};

const ROLE_BADGES = {
  owner: { label: "Owner", icon: Crown, color: "text-amber-600 bg-amber-100" },
  admin: { label: "Admin", icon: ShieldCheck, color: "text-purple-600 bg-purple-100" },
  moderator: { label: "Mod", icon: Flag, color: "text-blue-600 bg-blue-100" },
  member: { label: "Member", icon: Users, color: "text-gray-600 bg-gray-100" },
};

export default function CommunityGroups() {
  const _router = useRouter();
  const { user: _user } = useAuth();
  const t = useTranslations("community");
  const _tc = useTranslations("common");
  
  const [groups, setGroups] = useState<CommunityGroup[]>([]);
  const [invitations, setInvitations] = useState<CommunityGroupInvitation[]>([]);
  const [invitationsLoading, setInvitationsLoading] = useState(false);
  const [invitationError, setInvitationError] = useState<string | null>(null);
  const [respondingInvitationId, setRespondingInvitationId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showGroupModal, setShowGroupModal] = useState<CommunityGroup | null>(null);
  const [requestedGroupHandled, setRequestedGroupHandled] = useState(false);
  const [groupRefreshVersion, setGroupRefreshVersion] = useState(0);
  const [currentTab, setCurrentTab] = useState<"feed" | "members" | "about" | "events" | "requests">("feed");
  const [posts, setPosts] = useState<GroupPost[]>([]);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [joinRequests, setJoinRequests] = useState<GroupMember[]>([]);
  const [joinRequestsLoading, setJoinRequestsLoading] = useState(false);
  const [joinRequestsHasMore, setJoinRequestsHasMore] = useState(false);
  const [joinRequestsError, setJoinRequestsError] = useState<string | null>(null);
  const [reviewingRequestUid, setReviewingRequestUid] = useState<string | null>(null);
  const [postsLoading, setPostsLoading] = useState(false);
  const [userMember, setUserMember] = useState<GroupMember | null>(null);
  const [notice, setNotice] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [confirmLeaveId, setConfirmLeaveId] = useState<string | null>(null);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [membersRefresh, setMembersRefresh] = useState(0);

  // Debounce the directory search: previously every keystroke fired an API
  // request and slower earlier responses could overwrite newer results.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    if (!_user?.uid) {
      setInvitations([]);
      setInvitationsLoading(false);
      setInvitationError(null);
      return;
    }
    let cancelled = false;

    async function fetchInvitations() {
      setInvitationsLoading(true);
      setInvitationError(null);
      try {
        const response = await fetch(getApiUrl("/api/community/invitations"), { credentials: "include" });
        const result = await response.json().catch(() => ({})) as {
          invitations?: CommunityGroupInvitation[];
          error?: string;
        };
        if (!response.ok) throw new Error(result.error || "Could not load group invitations.");
        if (!cancelled) setInvitations(result.invitations || []);
      } catch (requestError) {
        if (!cancelled) setInvitationError(requestError instanceof Error ? requestError.message : "Could not load group invitations.");
      } finally {
        if (!cancelled) setInvitationsLoading(false);
      }
    }

    void fetchInvitations();
    return () => { cancelled = true; };
  }, [_user?.uid]);

  useEffect(() => {
    if (requestedGroupHandled) return;
    const params = new URLSearchParams(window.location.search);
    const groupId = params.get("groupId");
    if (!groupId) return;
    setRequestedGroupHandled(true);

    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(getApiUrl(`/api/community/groups/${encodeURIComponent(groupId)}`), {
          credentials: "include",
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || "Could not open this community group.");
        if (cancelled) return;
        setShowGroupModal(payload.group || null);
        setUserMember(payload.userMember || null);
        const url = new URL(window.location.href);
        url.searchParams.delete("groupId");
        window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Could not open this community group.");
      }
    })();
    return () => { cancelled = true; };
  }, [requestedGroupHandled]);

  // Fetch groups on mount and category/search change
  useEffect(() => {
    async function fetchGroups() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (selectedCategory !== "all") params.append("category", selectedCategory);
        if (debouncedSearch) params.append("search", debouncedSearch);
        params.append("limit", "20");

        const res = await fetch(getApiUrl(`/api/community/groups?${params}`), {
          credentials: "include",
        });

        if (!res.ok) throw new Error("Failed to fetch groups");
        const data = await res.json();
        setGroups(data.groups || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load groups");
      } finally {
        setLoading(false);
      }
    }
    fetchGroups();
  }, [selectedCategory, debouncedSearch, groupRefreshVersion]);

  // Fetch group details when modal opens
  useEffect(() => {
    const groupId = showGroupModal?.id;
    if (!groupId) return;

    async function fetchGroupDetails() {
      try {
        const res = await fetch(getApiUrl(`/api/community/groups/${groupId}`), {
          credentials: "include",
        });
        if (res.ok) {
          const data = await res.json();
          setShowGroupModal(data.group);
          setUserMember(data.userMember);
        }
      } catch (err) {
        console.error("Failed to fetch group details:", err);
      }
    }
    fetchGroupDetails();
  }, [showGroupModal?.id]);

  // Fetch posts when on feed tab (events are event posts from the same feed)
  useEffect(() => {
    if (!showGroupModal || (currentTab !== "feed" && currentTab !== "events")) return;
    const groupId = showGroupModal.id;

    async function fetchPosts() {
      setPostsLoading(true);
      try {
        const res = await fetch(getApiUrl(`/api/community/groups/${groupId}/posts?limit=20`), {
          credentials: "include",
        });
        if (res.ok) {
          const data = await res.json();
          setPosts(data.posts || []);
        }
      } catch (err) {
        console.error("Failed to fetch posts:", err);
      } finally {
        setPostsLoading(false);
      }
    }
    fetchPosts();
  }, [showGroupModal, currentTab]);

  // Fetch members when on members tab
  useEffect(() => {
    if (!showGroupModal || currentTab !== "members") return;
    const groupId = showGroupModal.id;

    async function fetchMembers() {
      try {
        const res = await fetch(getApiUrl(`/api/community/groups/${groupId}/members?limit=50`), {
          credentials: "include",
        });
        if (res.ok) {
          const data = await res.json();
          setMembers(data.members || []);
        }
      } catch (err) {
        console.error("Failed to fetch members:", err);
      }
    }
    fetchMembers();
  }, [showGroupModal, currentTab, membersRefresh]);

  // Pending requests are private moderation data. Fetch them only for active
  // owners/admins and let the API enforce that authorization again.
  useEffect(() => {
    const groupId = showGroupModal?.id;
    const canReview = userMember?.status === "active" && ["owner", "admin"].includes(userMember.role);
    if (!groupId || currentTab !== "requests" || !canReview) return;
    const requestGroupId: string = groupId;
    let cancelled = false;

    async function fetchJoinRequests() {
      setJoinRequestsLoading(true);
      setJoinRequestsError(null);
      try {
        const response = await fetch(getApiUrl(`/api/community/groups/${encodeURIComponent(requestGroupId)}/join-requests?limit=50&offset=0`), {
          credentials: "include",
        });
        const result = await response.json().catch(() => ({})) as {
          requests?: GroupMember[];
          hasMore?: boolean;
          error?: string;
        };
        if (!response.ok) throw new Error(result.error || "Could not load membership requests.");
        if (!cancelled) {
          setJoinRequests(result.requests || []);
          setJoinRequestsHasMore(Boolean(result.hasMore));
        }
      } catch (requestError) {
        if (!cancelled) setJoinRequestsError(requestError instanceof Error ? requestError.message : "Could not load membership requests.");
      } finally {
        if (!cancelled) setJoinRequestsLoading(false);
      }
    }

    fetchJoinRequests();
    return () => { cancelled = true; };
  }, [showGroupModal?.id, currentTab, userMember?.role, userMember?.status]);

  interface CreateGroupData {
    name: string;
    description: string;
    category: string;
    tags: string[];
    privacy: "public" | "private" | "secret";
    membershipType: "open" | "approval" | "invite_only";
    rules?: string;
    location?: string;
    coverImageUrl?: string;
    iconUrl?: string;
  }

  const handleCreateGroup = async (data: CreateGroupData) => {
    try {
      const res = await fetch(getApiUrl("/api/community/groups"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(data),
      });
      
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Failed to create group");
      
      setShowCreateModal(false);
      setGroups(prev => [result.group, ...prev]);
      setNotice({ kind: "success", text: `“${result.group?.name || "Group"}” created.` });
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Failed to create group" });
    }
  };

  const handleJoinGroup = async (groupId: string) => {
    try {
      const res = await fetch(getApiUrl(`/api/community/groups/${groupId}/join`), {
        method: "POST",
        credentials: "include",
      });
      
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Failed to join group");
      setGroupRefreshVersion((version) => version + 1);

      setNotice({
        kind: "success",
        text: result.requiresApproval ? "Join request sent for approval." : "Joined group successfully!",
      });

      // Refresh group details
      const detailRes = await fetch(getApiUrl(`/api/community/groups/${groupId}`), {
        credentials: "include",
      });
      if (detailRes.ok) {
        const data = await detailRes.json();
        setShowGroupModal(data.group);
        setUserMember(data.userMember);
      }
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Failed to join group" });
    }
  };

  const handleLoadMoreJoinRequests = async () => {
    if (!showGroupModal || joinRequestsLoading || !joinRequestsHasMore) return;
    const offset = joinRequests.length;
    setJoinRequestsLoading(true);
    setJoinRequestsError(null);
    try {
      const response = await fetch(getApiUrl(`/api/community/groups/${encodeURIComponent(showGroupModal.id)}/join-requests?limit=50&offset=${offset}`), {
        credentials: "include",
      });
      const result = await response.json().catch(() => ({})) as {
        requests?: GroupMember[];
        hasMore?: boolean;
        error?: string;
      };
      if (!response.ok) throw new Error(result.error || "Could not load more requests.");
      setJoinRequests((previous) => [...previous, ...(result.requests || [])]);
      setJoinRequestsHasMore(Boolean(result.hasMore));
    } catch (requestError) {
      setJoinRequestsError(requestError instanceof Error ? requestError.message : "Could not load more requests.");
    } finally {
      setJoinRequestsLoading(false);
    }
  };

  const handleRespondToInvitation = async (invitation: CommunityGroupInvitation, accept: boolean) => {
    if (respondingInvitationId) return;
    setRespondingInvitationId(invitation.id);
    setInvitationError(null);
    try {
      const response = await fetch(getApiUrl(`/api/community/invitations/${encodeURIComponent(invitation.id)}/respond`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ accept }),
      });
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not respond to this invitation.");

      setInvitations((previous) => previous.filter((item) => item.id !== invitation.id));
      setGroupRefreshVersion((version) => version + 1);
      if (accept) {
        setCurrentTab("feed");
        const detailResponse = await fetch(getApiUrl(`/api/community/groups/${encodeURIComponent(invitation.groupId)}`), {
          credentials: "include",
        });
        if (detailResponse.ok) {
          const detail = await detailResponse.json();
          setShowGroupModal(detail.group || null);
          setUserMember(detail.userMember || null);
        }
      }
    } catch (requestError) {
      setInvitationError(requestError instanceof Error ? requestError.message : "Could not respond to this invitation.");
    } finally {
      setRespondingInvitationId(null);
    }
  };

  const handleReviewJoinRequest = async (targetUid: string, action: "approve" | "decline") => {
    if (!showGroupModal || reviewingRequestUid) return;
    setReviewingRequestUid(targetUid);
    setJoinRequestsError(null);
    try {
      const response = await fetch(
        getApiUrl(`/api/community/groups/${encodeURIComponent(showGroupModal.id)}/join-requests/${encodeURIComponent(targetUid)}/${action}`),
        { method: "POST", credentials: "include" },
      );
      const result = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(result.error || "Could not update this request.");
      setJoinRequests((previous) => previous.filter((request) => request.uid !== targetUid));
      if (action === "approve") {
        setShowGroupModal((previous) => previous ? { ...previous, memberCount: previous.memberCount + 1 } : previous);
        setGroups((previous) => previous.map((group) => group.id === showGroupModal.id
          ? { ...group, memberCount: group.memberCount + 1 }
          : group));
      }
      setGroupRefreshVersion((version) => version + 1);
    } catch (requestError) {
      setJoinRequestsError(requestError instanceof Error ? requestError.message : "Could not update this request.");
    } finally {
      setReviewingRequestUid(null);
    }
  };

  // Leaving opens an in-app confirmation dialog (rendered below) instead of
  // the browser's native confirm, which blocks the page and looks off-brand.
  const handleLeaveGroup = (groupId: string) => {
    setConfirmLeaveId(groupId);
  };

  const performLeaveGroup = async () => {
    const groupId = confirmLeaveId;
    if (!groupId) return;
    setConfirmLeaveId(null);
    try {
      const res = await fetch(getApiUrl(`/api/community/groups/${groupId}/leave`), {
        method: "POST",
        credentials: "include",
      });

      if (!res.ok) throw new Error("Failed to leave group");

      setGroupRefreshVersion((version) => version + 1);
      setShowGroupModal(null);
      setUserMember(null);
      setNotice({ kind: "success", text: "You left the group." });
    } catch (_err) {
      setNotice({ kind: "error", text: "Failed to leave group" });
    }
  };

  type CreatePostPayload = {
    content: string;
    mediaUrls?: string[];
    mediaTypes?: string[];
    pollData?: PollData;
    eventData?: EventData;
  };

  const handleCreatePost = async (payload: CreatePostPayload): Promise<boolean> => {
    if (!showGroupModal?.id) return false;
    try {
      const res = await fetch(getApiUrl(`/api/community/groups/${showGroupModal.id}/posts`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const result = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(result.error || "Failed to create post");
      }

      const data = await res.json();
      setPosts(prev => [data.post, ...prev]);
      return true;
    } catch (err) {
      setNotice({ kind: "error", text: err instanceof Error ? err.message : "Failed to create post" });
      return false;
    }
  };

  const handleLikePost = async (postId: string) => {
    try {
      const res = await fetch(getApiUrl(`/api/community/posts/${postId}/like`), {
        method: "POST",
        credentials: "include",
      });
      
      if (res.ok) {
        const result = await res.json();
        setPosts(prev => prev.map(p => 
          p.id === postId ? { ...p, liked: result.liked, likeCount: result.count } : p
        ));
      }
    } catch (err) {
      console.error("Like failed:", err);
    }
  };

  const _getCategoryInfo = (category: string) => {
    return CATEGORIES.find(c => c.value === category) || CATEGORIES[0];
  };

  if (loading && groups.length === 0) {
    return (
      <div className="mx-auto w-full max-w-7xl px-3 py-6 sm:px-6" aria-busy="true" aria-label={t("loadingGroups")}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="animate-pulse overflow-hidden rounded-2xl border border-primary/10 bg-white">
              <div className="h-36 bg-primary/10" />
              <div className="space-y-3 p-4">
                <div className="h-4 w-2/3 rounded bg-primary/10" />
                <div className="h-3 w-full rounded bg-primary/10" />
                <div className="h-3 w-1/2 rounded bg-primary/10" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-3 sm:px-6">
      {/* Header — sticks to the top of the shell scroll area (top-0). The old
          top-16 assumed the fixed navbar, but the shell already offsets for
          it, so content scrolled visibly through the gap above this bar. */}
      <div className="sticky top-0 z-20 -mx-3 border-b border-primary/10 bg-surface/95 px-3 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="shrink-0 rounded-xl bg-primary p-2">
              <Users className="h-5 w-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold text-primary sm:text-xl">{t("groups")}</h1>
              <p className="hidden truncate text-xs text-primary-muted sm:block">{t("groupsSubtitle")}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/group-chats"
              className="hidden items-center gap-1.5 rounded-full border border-primary/15 px-3 py-2 text-sm font-medium text-primary transition-colors hover:bg-primary/5 md:inline-flex"
            >
              <MessageSquare className="h-4 w-4" />
              Group chats
            </Link>
            <Link
              href="/groups"
              className="hidden items-center gap-1.5 rounded-full border border-primary/15 px-3 py-2 text-sm font-medium text-primary transition-colors hover:bg-primary/5 md:inline-flex"
            >
              <Link2 className="h-4 w-4" />
              All groups
            </Link>
            <button
              onClick={() => setShowCreateModal(true)}
              className="flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden min-[420px]:inline">{t("createGroup")}</span>
            </button>
          </div>
        </div>
        {notice && (
          <div
            role={notice.kind === "error" ? "alert" : "status"}
            className={`mt-3 flex items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-sm ${
              notice.kind === "error"
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : "border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            <span className="min-w-0 break-words">{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

      {/* Search & Filter */}
      <div className="border-t border-primary/10 py-3">
        <div className="flex items-center gap-3 mb-3">
          <div className="flex-1 relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-primary-muted" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("searchGroups")}
              className="w-full pl-10 pr-4 py-2.5 bg-primary/5 border border-primary/10 rounded-xl text-primary placeholder-primary-muted focus:outline-none focus:border-primary focus:bg-white"
            />
          </div>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-2">
          {CATEGORIES.map(cat => {
            const Icon = cat.icon;
            const isActive = selectedCategory === cat.value;
            return (
              <button
                key={cat.value}
                onClick={() => setSelectedCategory(cat.value)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? "bg-primary text-white"
                    : "bg-primary/5 text-primary/70 hover:bg-primary/10 hover:text-primary"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      </div>

      {_user?.uid && (invitationsLoading || invitationError || invitations.length > 0) && (
        <section className="pt-4" aria-labelledby="community-invitations-title">
          <div className="rounded-2xl border border-primary/10 bg-primary/[0.03] p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 id="community-invitations-title" className="flex items-center gap-2 font-semibold text-primary">
                <Mail className="h-4 w-4" />
                Group invitations
                {invitations.length > 0 && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs">{invitations.length}</span>}
              </h2>
              {invitationsLoading && <Loader2 className="h-4 w-4 animate-spin text-primary-muted" aria-label={t("loadingInvitations")} />}
            </div>
            {invitationError && <p className="mb-3 text-sm text-rose-600" role="alert">{invitationError}</p>}
            <div className="space-y-3">
              {invitations.map((invitation) => (
                <div key={invitation.id} className="flex flex-col gap-3 rounded-xl border border-primary/10 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-medium text-primary">{invitation.groupName || "Community group"}</p>
                    <p className="text-sm text-primary-muted">Invited by {invitation.inviterName || `member ${invitation.inviterUid.slice(0, 8)}`}</p>
                    {invitation.message && <p className="mt-1 text-sm text-primary/80">{invitation.message}</p>}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleRespondToInvitation(invitation, false)}
                      disabled={respondingInvitationId !== null}
                      className="rounded-full border border-primary/15 px-4 py-2 text-sm font-medium text-primary hover:bg-primary/5 disabled:opacity-50"
                    >
                      Decline
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRespondToInvitation(invitation, true)}
                      disabled={respondingInvitationId !== null}
                      className="rounded-full bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                    >
                      {respondingInvitationId === invitation.id ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Responding" /> : "Accept"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Groups Grid — flows with the shell scroller; the old nested
          overflow-y-auto trapped touch scrolling inside the page. */}
      <div className="py-4">
        {error && (
          <div className="py-12 text-center" role="alert">
            <p className="text-rose-600">{error}</p>
            <button
              type="button"
              onClick={() => setGroupRefreshVersion((version) => version + 1)}
              className="mt-4 rounded-full border border-primary/15 px-5 py-2 text-sm font-medium text-primary hover:bg-primary/5"
            >
              Try again
            </button>
          </div>
        )}

        {groups.length === 0 && !loading && !error && (
          <div className="flex min-h-[40vh] flex-col items-center justify-center px-4 text-center">
            <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/5">
              <Users className="h-8 w-8 text-primary/40" />
            </span>
            <h3 className="mb-2 text-lg font-semibold text-primary">{t("noGroupsFound")}</h3>
            <p className="mb-6 max-w-sm text-sm text-primary-muted">{t("noGroupsFoundDesc")}</p>
            {(searchQuery || selectedCategory !== "all") ? (
              <button
                type="button"
                onClick={() => { setSearchQuery(""); setSelectedCategory("all"); }}
                className="rounded-full border border-primary/15 px-6 py-2.5 text-sm font-medium text-primary hover:bg-primary/5"
              >
                Clear search &amp; filters
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="rounded-full bg-primary px-6 py-2.5 text-sm font-medium text-white hover:opacity-90"
              >
                {t("createFirstGroup")}
              </button>
            )}
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {groups.map(group => (
            <GroupCard
              key={group.id}
              group={group}
              onClick={() => setShowGroupModal(group)}
              onJoin={handleJoinGroup}
            />
          ))}
        </div>
      </div>

      {/* Create Group Modal */}
      {showCreateModal && (
        <CreateGroupModal
          onClose={() => setShowCreateModal(false)}
          onSubmit={(data) => { void handleCreateGroup(data); }}
        />
      )}

      {/* Group Detail Modal */}
      {showGroupModal && (
        <GroupDetailModal
          group={showGroupModal}
          userMember={userMember}
          currentTab={currentTab}
          setCurrentTab={setCurrentTab}
          posts={posts}
          postsLoading={postsLoading}
          members={members}
          joinRequests={joinRequests}
          joinRequestsLoading={joinRequestsLoading}
          joinRequestsHasMore={joinRequestsHasMore}
          joinRequestsError={joinRequestsError}
          reviewingRequestUid={reviewingRequestUid}
          onCreatePost={handleCreatePost}
          onLikePost={handleLikePost}
          onReviewJoinRequest={handleReviewJoinRequest}
          onLoadMoreJoinRequests={handleLoadMoreJoinRequests}
          onJoin={handleJoinGroup}
          onLeave={handleLeaveGroup}
          onMembersChanged={() => setMembersRefresh((version) => version + 1)}
          onClose={() => {
            setShowGroupModal(null);
            setUserMember(null);
            setPosts([]);
            setMembers([]);
            setJoinRequests([]);
            setJoinRequestsHasMore(false);
            setJoinRequestsError(null);
            setCurrentTab("feed");
          }}
        />
      )}

      {confirmLeaveId && (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={(event) => { if (event.target === event.currentTarget) setConfirmLeaveId(null); }}
        >
          <div role="alertdialog" aria-modal="true" aria-label={t("leaveGroup")} className="w-full max-w-sm rounded-t-3xl bg-white p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-xl sm:rounded-2xl sm:pb-6">
            <h2 className="text-lg font-bold text-primary">{t("leaveGroupTitle")}</h2>
            <p className="mt-2 text-sm text-primary-muted">
              You will lose access to its posts and events. You can join again later if it is public.
            </p>
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() => setConfirmLeaveId(null)}
                className="flex-1 rounded-xl border border-primary/20 py-2.5 text-sm font-medium text-primary hover:bg-primary/5"
              >
                Stay in group
              </button>
              <button
                type="button"
                onClick={() => { void performLeaveGroup(); }}
                className="flex-1 rounded-xl bg-rose-600 py-2.5 text-sm font-medium text-white hover:bg-rose-700"
              >
                Leave group
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function GroupCard({ group, onClick, onJoin }: { group: CommunityGroup; onClick: () => void; onJoin: (id: string) => void }) {
  const t = useTranslations("community");
  const privacyInfo = PRIVACY_LABELS[group.privacy];
  const catInfo = CATEGORIES.find(c => c.value === group.category) || CATEGORIES[0];
  const CatIcon = catInfo.icon;
  const PrivacyIcon = privacyInfo.icon;

  const capacityPct = group.maxMembers && group.maxMembers > 0
    ? Math.min(100, Math.round((group.memberCount / group.maxMembers) * 100))
    : null;

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-primary/10 bg-white shadow-sm transition-all hover:border-primary/25 hover:shadow-lg">
      {/* Stretched open-button: the card used to be a <button> wrapping the
          Join <button> — invalid nested interactive HTML that browsers
          reparent unpredictably. The button now overlays the card and the
          Join control sits above it. */}
      <button
        type="button"
        onClick={onClick}
        aria-label={`Open ${group.name}`}
        className="absolute inset-0 z-[1] cursor-pointer rounded-2xl focus-visible:outline-2"
      />
      {/* Cover Image */}
      <div className="relative h-36 bg-gradient-to-br from-primary/10 via-primary/5 to-transparent sm:h-40">
        {group.coverImageUrl ? (
          <Image
            src={group.coverImageUrl}
            alt=""
            fill
            className="object-cover"
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 320px"
          />
        ) : (
          <div className="flex h-full items-center justify-center">
            <CatIcon className="h-12 w-12 text-primary/25" />
          </div>
        )}

        {/* Badges */}
        <div className="absolute left-3 top-3 flex flex-col items-start gap-1.5">
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium ${privacyInfo.color}`}>
            <PrivacyIcon className="h-3 w-3" />
            {privacyInfo.label}
          </span>
          {group.isVerified && (
            <span className="flex items-center gap-1 rounded-full bg-sky-50 px-2 py-1 text-xs font-medium text-sky-700 ring-1 ring-sky-600/20">
              <ShieldCheck className="h-3 w-3" />
              Verified
            </span>
          )}
        </div>

        {/* Category */}
        <div className="absolute bottom-3 left-3 flex items-center gap-1 rounded-full bg-white/90 px-2 py-1 text-xs font-medium text-primary/70 backdrop-blur">
          <CatIcon className="h-3 w-3" />
          {catInfo.label}
        </div>
      </div>

      {/* Content */}
      <div className="flex flex-1 flex-col p-4">
        <h3 className="mb-1 line-clamp-1 font-semibold text-primary">{group.name}</h3>
        <p className="mb-3 line-clamp-2 min-h-[2.5rem] flex-1 text-sm text-primary-muted">{group.description}</p>

        {group.location && (
          <p className="mb-2 flex items-center gap-1 truncate text-xs text-primary-muted">
            <MapPinIcon className="h-3 w-3 shrink-0" />
            {group.location}
          </p>
        )}

        {/* Tags */}
        {group.tags.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-1">
            {group.tags.slice(0, 4).map(tag => (
              <span key={tag} className="rounded-full bg-primary/5 px-2 py-0.5 text-xs text-primary/70">
                #{tag}
              </span>
            ))}
            {group.tags.length > 4 && (
              <span className="rounded-full bg-primary/5 px-2 py-0.5 text-xs text-primary/70">
                +{group.tags.length - 4}
              </span>
            )}
          </div>
        )}

        {capacityPct !== null && (
          <div className="mb-3">
            <div className="h-1 overflow-hidden rounded-full bg-primary/10" role="progressbar" aria-valuenow={capacityPct} aria-valuemin={0} aria-valuemax={100} aria-label={t("groupCapacity")}>
              <div className="h-full rounded-full bg-primary" style={{ width: `${capacityPct}%` }} />
            </div>
          </div>
        )}

        {/* Stats */}
        <div className="flex items-center gap-4 border-t border-primary/10 pt-3 text-xs text-primary-muted">
          <span className="flex items-center gap-1">
            <Users className="h-3.5 w-3.5" />
            {group.memberCount.toLocaleString()}
            {group.maxMembers ? ` / ${group.maxMembers.toLocaleString()}` : ""}
          </span>
          <span className="flex items-center gap-1">
            <MessageSquare className="h-3.5 w-3.5" />
            {group.postCount.toLocaleString()}
          </span>
        </div>
      </div>

      {/* Join Button for Public Groups — above the stretched open-button */}
      {group.privacy === "public" && (
        <div className="relative z-[2] border-t border-primary/10 p-3">
          <button
            type="button"
            onClick={() => onJoin(group.id)}
            disabled={group.membershipType === "invite_only"}
            className="w-full rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:bg-primary/10 disabled:text-primary/60 disabled:opacity-100"
          >
            {group.membershipType === "approval" ? "Request to join" : group.membershipType === "invite_only" ? "Invite only" : t("joinGroup")}
          </button>
        </div>
      )}
    </article>
  );
}

interface CreateGroupData {
  name: string;
  description: string;
  category: string;
  tags: string[];
  privacy: "public" | "private" | "secret";
  membershipType: "open" | "approval" | "invite_only";
  rules?: string;
  location?: string;
  coverImageUrl?: string;
  iconUrl?: string;
}

function CreateGroupModal({ onClose, onSubmit }: { onClose: () => void; onSubmit: (data: CreateGroupData) => void | Promise<void> }) {
  const t = useTranslations("community");
  const tc = useTranslations("common");
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    category: "dating",
    tags: "",
    privacy: "public",
    membershipType: "open",
    rules: "",
    location: "",
  });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onSubmit({
        ...formData,
        privacy: formData.privacy as CreateGroupData["privacy"],
        membershipType: formData.membershipType as CreateGroupData["membershipType"],
        tags: formData.tags.split(",").map(t => t.trim()).filter(Boolean),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div role="dialog" aria-modal="true" aria-label={t("createGroup")} className="max-h-[96dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)] shadow-xl sm:max-h-[90vh] sm:rounded-2xl sm:pb-0">
        <div className="sticky top-0 flex items-center justify-between border-b border-primary/10 bg-white p-5 sm:p-6">
          <h2 className="text-xl font-bold text-primary">{t("createGroup")}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-primary-muted hover:bg-primary/5 hover:text-primary">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6 p-5 sm:p-6">
          <div>
            <label htmlFor="cg-name" className="mb-1 block text-sm font-medium text-primary">{t("groupName")}</label>
            <input
              id="cg-name"
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder={t("groupNamePlaceholder")}
              className="w-full rounded-xl border border-primary/20 px-4 py-2.5 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              maxLength={100}
              required
            />
          </div>

          <div>
            <label htmlFor="cg-description" className="mb-1 block text-sm font-medium text-primary">{t("description")}</label>
            <textarea
              id="cg-description"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder={t("descriptionPlaceholder")}
              className="min-h-[100px] w-full resize-y rounded-xl border border-primary/20 px-4 py-2.5 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              maxLength={2000}
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-primary mb-1">{t("category")}</label>
            <select
              value={formData.category}
              onChange={(e) => setFormData({ ...formData, category: e.target.value })}
              className="w-full px-4 py-2.5 border border-primary/20 rounded-xl focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            >
              {CATEGORIES.filter(c => c.value !== "all").map(cat => (
                <option key={cat.value} value={cat.value}>{cat.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-primary mb-1">{t("tags")}</label>
            <input
              type="text"
              value={formData.tags}
              onChange={(e) => setFormData({ ...formData, tags: e.target.value })}
              placeholder={t("tagsPlaceholder")}
              className="w-full px-4 py-2.5 border border-primary/20 rounded-xl focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <p className="text-xs text-primary-muted mt-1">{t("tagsHelp")}</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-primary mb-1">{t("privacy")}</label>
              <select
                value={formData.privacy}
                onChange={(e) => setFormData({ ...formData, privacy: e.target.value })}
                className="w-full px-4 py-2.5 border border-primary/20 rounded-xl focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <option value="public">{PRIVACY_LABELS.public.label}</option>
                <option value="private">{PRIVACY_LABELS.private.label}</option>
                <option value="secret">{PRIVACY_LABELS.secret.label}</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-primary mb-1">{t("membershipType")}</label>
              <select
                value={formData.membershipType}
                onChange={(e) => setFormData({ ...formData, membershipType: e.target.value })}
                className="w-full px-4 py-2.5 border border-primary/20 rounded-xl focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              >
                <option value="open">{MEMBERSHIP_LABELS.open.label}</option>
                <option value="approval">{MEMBERSHIP_LABELS.approval.label}</option>
                <option value="invite_only">{MEMBERSHIP_LABELS.invite_only.label}</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-primary mb-1">{t("rules")}</label>
            <textarea
              value={formData.rules}
              onChange={(e) => setFormData({ ...formData, rules: e.target.value })}
              placeholder={t("rulesPlaceholder")}
              className="w-full px-4 py-2.5 border border-primary/20 rounded-xl focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 min-h-[80px] resize-y"
              maxLength={5000}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-primary mb-1">{t("location")}</label>
            <input
              type="text"
              value={formData.location}
              onChange={(e) => setFormData({ ...formData, location: e.target.value })}
              placeholder={t("locationPlaceholder")}
              className="w-full px-4 py-2.5 border border-primary/20 rounded-xl focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="flex gap-3 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 px-6 border border-primary/20 text-primary rounded-xl font-medium hover:bg-primary/5 transition-colors"
            >
              {tc("cancel")}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex-1 py-3 px-6 bg-primary text-white rounded-xl font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-5 w-5 animate-spin mx-auto" /> : t("createGroup")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface GroupDetailModalProps {
  group: CommunityGroup;
  userMember: GroupMember | null;
  currentTab: "feed" | "members" | "about" | "events" | "requests";
  setCurrentTab: (tab: "feed" | "members" | "about" | "events" | "requests") => void;
  posts: GroupPost[];
  postsLoading: boolean;
  members: GroupMember[];
  joinRequests: GroupMember[];
  joinRequestsLoading: boolean;
  joinRequestsHasMore: boolean;
  joinRequestsError: string | null;
  reviewingRequestUid: string | null;
  onCreatePost: (payload: {
    content: string;
    mediaUrls?: string[];
    mediaTypes?: string[];
    pollData?: PollData;
    eventData?: EventData;
  }) => Promise<boolean>;
  onLikePost: (postId: string) => void;
  onReviewJoinRequest: (targetUid: string, action: "approve" | "decline") => void;
  onLoadMoreJoinRequests: () => void;
  onJoin: (groupId: string) => void;
  onLeave: (groupId: string) => void;
  onMembersChanged: () => void;
  onClose: () => void;
}

function GroupDetailModal({
  group,
  userMember,
  currentTab,
  setCurrentTab,
  posts,
  postsLoading,
  members,
  joinRequests,
  joinRequestsLoading,
  joinRequestsHasMore,
  joinRequestsError,
  reviewingRequestUid,
  onCreatePost,
  onLikePost,
  onReviewJoinRequest,
  onLoadMoreJoinRequests,
  onJoin,
  onLeave,
  onMembersChanged,
  onClose,
}: GroupDetailModalProps) {
  const t = useTranslations("community");
  const _tc = useTranslations("common");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);
  const privacyInfo = PRIVACY_LABELS[group.privacy];
  const isMember = userMember?.status === "active";
  const isAdmin = ["owner", "admin", "moderator"].includes(userMember?.role || "");
  const isOwner = userMember?.role === "owner";
  const canReviewRequests = isMember && ["owner", "admin"].includes(userMember?.role || "");

  const tabs = [
    { id: "feed", label: t("feed"), icon: MessageSquare },
    { id: "members", label: t("members"), icon: Users },
    { id: "about", label: t("about"), icon: Info },
    { id: "events", label: t("events"), icon: Calendar },
    ...(canReviewRequests ? [{ id: "requests" as const, label: `Join requests${joinRequests.length ? ` (${joinRequests.length}${joinRequestsHasMore ? "+" : ""})` : ""}`, icon: _UserPlus }] : []),
  ] as const;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div role="dialog" aria-modal="true" aria-label={group.name} className="flex h-[100dvh] max-h-[100dvh] w-full max-w-4xl flex-col overflow-hidden bg-white shadow-xl sm:h-auto sm:max-h-[90vh] sm:rounded-3xl">
        {/* Header */}
        <div className="relative h-44 shrink-0 bg-primary sm:h-52">
          {group.coverImageUrl && (
            <Image
              src={group.coverImageUrl}
              alt=""
              fill
              className="object-cover"
              sizes="(max-width: 896px) 100vw, 896px"
              priority
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/25 to-transparent" />

          <div className="absolute inset-x-4 bottom-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex items-center gap-2">
                <h2 className="min-w-0 truncate text-xl font-bold text-white sm:text-2xl">{group.name}</h2>
                {group.isVerified && (
                  <span className="flex shrink-0 items-center gap-1 rounded-full bg-white/20 px-2 py-0.5 text-xs font-medium text-white">
                    <ShieldCheck className="h-3 w-3" />
                    Verified
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/85">
                <span className="flex items-center gap-1">
                  <privacyInfo.icon className="h-3.5 w-3.5" />
                  {privacyInfo.label}
                </span>
                <span className="flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" />
                  {group.memberCount.toLocaleString()} members
                </span>
                <span className="flex items-center gap-1">
                  <MessageSquare className="h-3.5 w-3.5" />
                  {group.postCount.toLocaleString()} posts
                </span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {isMember ? (
                <>
                  <button
                    onClick={() => onLeave(group.id)}
                    className="px-4 py-2 bg-white/10 text-white rounded-xl text-sm font-medium hover:bg-white/20 transition-colors"
                  >
                    {t("leaveGroup")}
                  </button>
                </>
              ) : userMember?.status === "pending" ? (
                <span className="px-4 py-2 bg-white/10 text-white/80 rounded-xl text-sm font-medium">
                  Request pending
                </span>
              ) : group.privacy === "public" && group.membershipType !== "invite_only" ? (
                <button
                  onClick={() => onJoin(group.id)}
                  className="px-4 py-2 bg-white text-primary rounded-xl text-sm font-medium hover:bg-white/90 transition-colors"
                >
                  {group.membershipType === "approval" ? "Request to join" : t("joinGroup")}
                </button>
              ) : (
                <span className="px-4 py-2 bg-white/10 text-white/80 rounded-xl text-sm font-medium">
                  {group.membershipType === "invite_only" ? "Invite only" : t("privateGroup")}
                </span>
              )}
              <button onClick={onClose} className="p-2 bg-white/10 text-white rounded-xl hover:bg-white/20 transition-colors">
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="border-b border-primary/10 bg-white sticky top-0 z-10">
          <nav className="flex overflow-x-auto px-4" role="tablist">
            {tabs.map(tab => {
              const Icon = tab.icon;
              const isActive = currentTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setCurrentTab(tab.id)}
                  role="tab"
                  aria-selected={isActive}
                  className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                    isActive
                      ? "border-primary text-primary"
                      : "border-transparent text-primary-muted hover:text-primary hover:border-primary/20"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto">
          {currentTab === "feed" && (
            <GroupFeed
              group={group}
              posts={posts}
              loading={postsLoading}
              isMember={isMember}
              userMember={userMember}
              onCreatePost={onCreatePost}
              onLikePost={onLikePost}
            />
          )}

          {currentTab === "members" && (
            <GroupMembers
              group={group}
              members={members}
              userMember={userMember}
              isAdmin={isAdmin}
              isOwner={isOwner}
              onMembersChanged={onMembersChanged}
            />
          )}

          {currentTab === "requests" && canReviewRequests && (
            <GroupJoinRequests
              group={group}
              requests={joinRequests}
              loading={joinRequestsLoading}
              hasMore={joinRequestsHasMore}
              error={joinRequestsError}
              busyUid={reviewingRequestUid}
              onReview={onReviewJoinRequest}
              onLoadMore={onLoadMoreJoinRequests}
            />
          )}
          
          {currentTab === "about" && (
            <GroupAbout group={group} />
          )}
          
          {currentTab === "events" && (
            <GroupEvents
              group={group}
              posts={posts}
              loading={postsLoading}
              isMember={isMember}
              onCreateEvent={() => setCurrentTab("feed")}
            />
          )}
        </div>
      </div>
    </div>
  );
}

interface GroupFeedProps {
  group: CommunityGroup;
  posts: GroupPost[];
  loading: boolean;
  isMember: boolean;
  userMember: GroupMember | null;
  onCreatePost: (payload: {
    content: string;
    mediaUrls?: string[];
    mediaTypes?: string[];
    pollData?: PollData;
    eventData?: EventData;
  }) => Promise<boolean>;
  onLikePost: (postId: string) => void;
}

type ComposerMode = "text" | "poll" | "event" | "media";

function GroupFeed({
  posts,
  loading,
  isMember,
  onCreatePost,
  onLikePost,
}: GroupFeedProps) {
  const t = useTranslations("community");
  const [content, setContent] = useState("");
  const [mode, setMode] = useState<ComposerMode>("text");
  const [mediaUrl, setMediaUrl] = useState("");
  const [mediaType, setMediaType] = useState<"image" | "video">("image");
  const [pollOptionsText, setPollOptionsText] = useState("");
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [eventTitle, setEventTitle] = useState("");
  const [eventStart, setEventStart] = useState("");
  const [eventLocation, setEventLocation] = useState("");
  const [eventOnline, setEventOnline] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);

  const resetComposer = () => {
    setContent("");
    setMode("text");
    setMediaUrl("");
    setMediaType("image");
    setPollOptionsText("");
    setAllowMultiple(false);
    setEventTitle("");
    setEventStart("");
    setEventLocation("");
    setEventOnline(true);
    setComposerError(null);
  };

  const submit = async () => {
    setComposerError(null);
    let payload: Parameters<GroupFeedProps["onCreatePost"]>[0];

    if (mode === "poll") {
      const options = pollOptionsText.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 10);
      if (!content.trim()) { setComposerError("Add a poll question first."); return; }
      if (options.length < 2) { setComposerError("Add at least two poll options, one per line."); return; }
      payload = {
        content: content.trim(),
        pollData: { question: content.trim(), options, allowMultiple, votes: {} },
      };
    } else if (mode === "event") {
      if (!eventTitle.trim()) { setComposerError("Add an event title."); return; }
      if (!eventStart) { setComposerError("Pick a start date and time."); return; }
      payload = {
        content: content.trim(),
        eventData: {
          title: eventTitle.trim(),
          description: content.trim(),
          startAt: new Date(eventStart).toISOString(),
          location: eventOnline ? undefined : (eventLocation.trim() || undefined),
          isOnline: eventOnline,
          rsvps: {},
        },
      };
    } else if (mode === "media") {
      const url = mediaUrl.trim();
      if (!/^https:\/\//i.test(url)) { setComposerError("Paste an https:// media link."); return; }
      payload = { content: content.trim(), mediaUrls: [url], mediaTypes: [mediaType] };
    } else {
      if (!content.trim()) { setComposerError("Write something first."); return; }
      payload = { content: content.trim() };
    }

    setSubmitting(true);
    const ok = await onCreatePost(payload);
    setSubmitting(false);
    if (ok) resetComposer();
  };

  const modeButton = (id: ComposerMode, label: string, Icon: typeof ImageIcon) => (
    <button
      type="button"
      aria-pressed={mode === id}
      aria-label={label}
      title={label}
      onClick={() => { setMode(mode === id ? "text" : id); setComposerError(null); }}
      className={`flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-medium transition-colors ${
        mode === id ? "bg-primary text-white" : "text-primary/60 hover:bg-primary/5 hover:text-primary"
      }`}
    >
      <Icon className="h-4 w-4" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );

  const fieldCls = "w-full rounded-xl border border-primary/15 bg-primary/[0.03] px-3.5 py-2.5 text-primary placeholder:text-primary-muted focus:border-primary focus:bg-white focus:outline-none focus:ring-2 focus:ring-primary/15";

  return (
    <div className="space-y-4 p-3 sm:p-4">
      {isMember && (
        <div className="rounded-2xl border border-primary/10 bg-white p-4 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10">
              <User className="h-5 w-5 text-primary" />
            </div>
            <div className="min-w-0 flex-1">
              <label className="sr-only" htmlFor="group-post-content">
                {mode === "poll" ? "Poll question" : mode === "event" ? "Event details" : t("writeSomething")}
              </label>
              <textarea
                id="group-post-content"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={
                  mode === "poll" ? "Ask a question…" :
                  mode === "event" ? "Describe the event (optional)…" :
                  t("writeSomething")
                }
                className={`${fieldCls} min-h-[80px] resize-none`}
                rows={3}
                maxLength={10000}
              />

              {mode === "media" && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <input
                    value={mediaUrl}
                    onChange={(e) => setMediaUrl(e.target.value)}
                    placeholder="https://…"
                    aria-label={t("mediaUrl")}
                    className={`${fieldCls} min-w-[180px] flex-1`}
                  />
                  <select
                    value={mediaType}
                    onChange={(e) => setMediaType(e.target.value === "video" ? "video" : "image")}
                    aria-label={t("mediaType")}
                    className="h-[42px] rounded-xl border border-primary/15 bg-white px-2.5 text-sm text-primary focus:border-primary focus:outline-none"
                  >
                    <option value="image">Image</option>
                    <option value="video">Video</option>
                  </select>
                </div>
              )}

              {mode === "poll" && (
                <div className="mt-3 space-y-2">
                  <label className="block text-xs font-semibold text-primary-muted" htmlFor="poll-options">
                    Options — one per line (2–10)
                  </label>
                  <textarea
                    id="poll-options"
                    value={pollOptionsText}
                    onChange={(e) => setPollOptionsText(e.target.value)}
                    placeholder={"Yes, count me in\nMaybe later\nNot this time"}
                    className={`${fieldCls} resize-y`}
                    rows={3}
                    maxLength={2000}
                  />
                  <label className="flex items-center gap-2 text-sm text-primary">
                    <input
                      type="checkbox"
                      checked={allowMultiple}
                      onChange={(e) => setAllowMultiple(e.target.checked)}
                      className="h-4 w-4 accent-primary"
                    />
                    Allow multiple answers
                  </label>
                </div>
              )}

              {mode === "event" && (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <input
                    value={eventTitle}
                    onChange={(e) => setEventTitle(e.target.value)}
                    placeholder={t("eventTitle")}
                    aria-label={t("eventTitle")}
                    maxLength={200}
                    className={fieldCls}
                  />
                  <input
                    type="datetime-local"
                    value={eventStart}
                    onChange={(e) => setEventStart(e.target.value)}
                    aria-label={t("eventStart")}
                    className={fieldCls}
                  />
                  {!eventOnline && (
                    <input
                      value={eventLocation}
                      onChange={(e) => setEventLocation(e.target.value)}
                      placeholder="Location"
                      aria-label={t("eventLocation")}
                      maxLength={200}
                      className={fieldCls}
                    />
                  )}
                  <label className="flex items-center gap-2 text-sm text-primary">
                    <input
                      type="checkbox"
                      checked={eventOnline}
                      onChange={(e) => setEventOnline(e.target.checked)}
                      className="h-4 w-4 accent-primary"
                    />
                    Online event
                  </label>
                </div>
              )}

              {composerError && (
                <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{composerError}</p>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                  {modeButton("media", "Media", ImageIcon)}
                  {modeButton("poll", "Poll", BarChart2)}
                  {modeButton("event", "Event", Calendar)}
                </div>
                <button
                  type="button"
                  onClick={() => { void submit(); }}
                  disabled={submitting || (!content.trim() && mode !== "event" && mode !== "media")}
                  className="rounded-full bg-primary px-6 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : t("post")}
                </button>
              </div>
              <p className="mt-2 text-right text-[11px] text-primary-muted">{content.length.toLocaleString()} / 10,000</p>
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-4" aria-busy="true">
          {[1, 2, 3].map(i => (
            <div key={i} className="animate-pulse rounded-2xl border border-primary/10 bg-white p-4">
              <div className="mb-3 flex items-center gap-3">
                <div className="h-10 w-10 rounded-full bg-primary/10" />
                <div className="h-4 w-32 rounded bg-primary/10" />
              </div>
              <div className="mb-2 h-4 w-full rounded bg-primary/10" />
              <div className="h-4 w-3/4 rounded bg-primary/10" />
            </div>
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="py-12 text-center">
          <MessageSquare className="mx-auto mb-4 h-12 w-12 text-primary/20" />
          <h3 className="mb-2 text-lg font-semibold text-primary">{t("noPostsYet")}</h3>
          <p className="text-sm text-primary-muted">{isMember ? t("beFirstToPost") : t("joinToSeePosts")}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map(post => (
            <GroupPostCard
              key={post.id}
              post={post}
              isMember={isMember}
              onLike={onLikePost}
            />
          ))}
        </div>
      )}
    </div>
  );
}

interface GroupCommentData {
  id: string;
  authorUid: string;
  content: string;
  createdAt: string;
  replies?: GroupCommentData[];
}

interface GroupPostCardProps {
  post: GroupPost;
  isMember: boolean;
  onLike: (postId: string) => void;
}

function GroupPostCard({ post, isMember, onLike }: GroupPostCardProps) {
  const t = useTranslations("community");
  const timeAgo = formatTimeAgo(post.createdAt);
  const liked = post.liked || false;
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<GroupCommentData[] | null>(null);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState("");
  const [postingComment, setPostingComment] = useState(false);
  const [commentCount, setCommentCount] = useState(post.commentCount || 0);
  const [shared, setShared] = useState(false);

  const loadComments = async () => {
    setCommentsLoading(true);
    setCommentsError(null);
    try {
      const res = await fetch(getApiUrl(`/api/community/posts/${encodeURIComponent(post.id)}/comments?limit=50`), {
        credentials: "include",
      });
      const data = await res.json().catch(() => ({})) as { comments?: GroupCommentData[]; error?: string };
      if (!res.ok) throw new Error(data.error || "Could not load comments.");
      setComments(data.comments || []);
    } catch (err) {
      setCommentsError(err instanceof Error ? err.message : "Could not load comments.");
    } finally {
      setCommentsLoading(false);
    }
  };

  const toggleComments = () => {
    const next = !commentsOpen;
    setCommentsOpen(next);
    if (next && comments === null) void loadComments();
  };

  const submitComment = async () => {
    const content = commentDraft.trim();
    if (!content || postingComment) return;
    setPostingComment(true);
    setCommentsError(null);
    try {
      const res = await fetch(getApiUrl(`/api/community/posts/${encodeURIComponent(post.id)}/comments`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ content }),
      });
      const data = await res.json().catch(() => ({})) as { comment?: GroupCommentData; error?: string };
      if (!res.ok) throw new Error(data.error || "Could not post comment.");
      if (data.comment) setComments((prev) => [...(prev || []), data.comment as GroupCommentData]);
      setCommentDraft("");
      setCommentCount((count) => count + 1);
    } catch (err) {
      setCommentsError(err instanceof Error ? err.message : "Could not post comment.");
    } finally {
      setPostingComment(false);
    }
  };

  const sharePost = async () => {
    const url = `${window.location.origin}${window.location.pathname}?groupId=${encodeURIComponent(post.groupId)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: post.content.slice(0, 80), url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShared(true);
      setTimeout(() => setShared(false), 2000);
    } catch {
      /* share sheet dismissed */
    }
  };

  const pollVoteEntries = post.pollData
    ? post.pollData.options.map((option) => ({
        option,
        votes: post.pollData?.votes?.[option]?.length || 0,
      }))
    : [];
  const pollVoteTotal = pollVoteEntries.reduce((sum, entry) => sum + entry.votes, 0);

  const renderComment = (comment: GroupCommentData, depth = 0) => (
    <div key={comment.id} className={depth > 0 ? "ml-8 border-l-2 border-primary/10 pl-3" : ""}>
      <p className="text-[11px] text-primary-muted">
        Member {comment.authorUid.slice(0, 8)} · {formatTimeAgo(comment.createdAt)}
      </p>
      <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-primary">{comment.content}</p>
      {comment.replies?.map((reply) => renderComment(reply, depth + 1))}
    </div>
  );

  return (
    <article className="rounded-2xl border border-primary/10 bg-white p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full bg-primary/10">
          {post.author?.photos?.[0] ? (
            <Image src={post.author.photos[0]} alt={post.author.fullName} fill className="object-cover" sizes="40px" />
          ) : (
            <span className="flex h-full w-full items-center justify-center">
              <User className="h-5 w-5 text-primary" />
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-primary">{post.author?.fullName || "Unknown"}</span>
            {post.author?.verified === "verified" && (
              <CheckCircle2 className="h-4 w-4 text-sky-600" aria-label="Verified" />
            )}
            <span className="text-xs text-primary-muted">{timeAgo}</span>
            {post.isPinned && (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">Pinned</span>
            )}
            {post.isAnnouncement && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">Announcement</span>
            )}
          </div>

          {post.content && <p className="mt-2 whitespace-pre-wrap break-words text-primary">{post.content}</p>}

          {post.mediaUrls && post.mediaUrls.length > 0 && (
            <div className="mt-3 grid gap-2 grid-cols-2">
              {post.mediaUrls.slice(0, 4).map((url: string, i: number) => (
                <div key={i} className="relative aspect-video overflow-hidden rounded-xl bg-primary/5">
                  <Image src={url} alt="" fill className="object-cover" sizes="(max-width: 640px) 50vw, 300px" />
                </div>
              ))}
            </div>
          )}

          {post.pollData && (
            <div className="mt-3 rounded-xl bg-primary/[0.04] p-3.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="font-medium text-primary">{post.pollData.question}</p>
                <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">Poll</span>
              </div>
              <div className="space-y-2">
                {pollVoteEntries.map(({ option, votes }) => {
                  const pct = pollVoteTotal > 0 ? Math.round((votes / pollVoteTotal) * 100) : 0;
                  return (
                    <div key={option}>
                      <div className="flex items-center justify-between gap-2 text-sm text-primary/80">
                        <span className="min-w-0 truncate">{option}</span>
                        <span className="shrink-0 text-xs tabular-nums text-primary-muted">
                          {votes} · {pct}%
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-primary/10">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-primary-muted">{pollVoteTotal.toLocaleString()} votes</p>
            </div>
          )}

          {post.eventData && (
            <div className="mt-3 rounded-xl border border-primary/10 bg-primary/[0.04] p-3.5">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 shrink-0 text-primary" />
                <span className="font-medium text-primary">{post.eventData.title}</span>
                <span className="ml-auto shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">Event</span>
              </div>
              <p className="mt-1 text-sm text-primary-muted">
                {new Date(post.eventData.startAt).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                {post.eventData.isOnline ? " · Online" : post.eventData.location ? ` · ${post.eventData.location}` : ""}
              </p>
            </div>
          )}

          {/* Actions */}
          <div className="mt-3 flex items-center gap-1 border-t border-primary/10 pt-3">
            <button
              type="button"
              onClick={() => onLike(post.id)}
              aria-pressed={liked}
              aria-label={liked ? "Unlike post" : "Like post"}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                liked ? "bg-rose-50 text-rose-600" : "text-primary/60 hover:bg-primary/5 hover:text-primary"
              }`}
            >
              <Heart className={`h-4 w-4 ${liked ? "fill-current" : ""}`} />
              {post.likeCount > 0 && <span>{post.likeCount.toLocaleString()}</span>}
            </button>
            <button
              type="button"
              onClick={toggleComments}
              aria-expanded={commentsOpen}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                commentsOpen ? "bg-primary/10 text-primary" : "text-primary/60 hover:bg-primary/5 hover:text-primary"
              }`}
            >
              <MessageSquare className="h-4 w-4" />
              {commentCount > 0 && <span>{commentCount.toLocaleString()}</span>}
              <span className="hidden sm:inline">Comment</span>
            </button>
            <button
              type="button"
              onClick={() => { void sharePost(); }}
              aria-label={t("sharePost")}
              className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-primary/60 transition-colors hover:bg-primary/5 hover:text-primary"
            >
              {shared ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Send className="h-4 w-4" />}
              <span className="hidden sm:inline">{shared ? "Link copied" : "Share"}</span>
            </button>
          </div>

          {commentsOpen && (
            <div className="mt-3 space-y-3 border-t border-primary/10 pt-3">
              {commentsError && <p role="alert" className="text-sm text-rose-600">{commentsError}</p>}
              {commentsLoading ? (
                <p className="flex items-center gap-2 text-sm text-primary-muted" role="status">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading comments…
                </p>
              ) : comments && comments.length > 0 ? (
                comments.map((comment) => renderComment(comment))
              ) : (
                !commentsLoading && <p className="text-sm text-primary-muted">{t("noCommentsYet")}</p>
              )}

              {isMember && (
                <div className="flex items-start gap-2">
                  <label className="sr-only" htmlFor={`comment-${post.id}`}>{t("addComment")}</label>
                  <input
                    id={`comment-${post.id}`}
                    value={commentDraft}
                    onChange={(e) => setCommentDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submitComment(); } }}
                    placeholder={t("writeComment")}
                    maxLength={5000}
                    className="h-10 min-w-0 flex-1 rounded-xl border border-primary/15 bg-primary/[0.03] px-3 text-sm text-primary placeholder:text-primary-muted focus:border-primary focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => { void submitComment(); }}
                    disabled={!commentDraft.trim() || postingComment}
                    aria-label={t("postComment")}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {postingComment ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

interface GroupMembersProps {
  group: CommunityGroup;
  members: GroupMember[];
  userMember: GroupMember | null;
  isAdmin: boolean;
  isOwner: boolean;
  onMembersChanged: () => void;
}

interface GroupJoinRequestsProps {
  group: CommunityGroup;
  requests: GroupMember[];
  loading: boolean;
  hasMore: boolean;
  error: string | null;
  busyUid: string | null;
  onReview: (targetUid: string, action: "approve" | "decline") => void;
  onLoadMore: () => void;
}

function GroupJoinRequests({
  group,
  requests,
  loading,
  hasMore,
  error,
  busyUid,
  onReview,
  onLoadMore,
}: GroupJoinRequestsProps) {
  const t = useTranslations("community");
  return (
    <section className="p-4 space-y-4" aria-label={t("joinRequestsFor", { name: group.name })}>
      <div>
        <h3 className="font-semibold text-primary">{t("membershipRequests")}</h3>
        <p className="text-sm text-primary-muted mt-1">{t("membershipRequestsDesc")}</p>
      </div>

      {error && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      {loading && requests.length === 0 && (
        <div className="flex items-center gap-2 text-sm text-primary-muted" role="status">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading requests…
        </div>
      )}
      {!loading && requests.length === 0 && !error && (
        <div className="rounded-2xl border border-dashed border-primary/20 p-8 text-center text-sm text-primary-muted">
          There are no pending join requests.
        </div>
      )}

      <div className="space-y-2">
        {requests.map((request) => (
          <article key={request.uid} className="flex flex-col gap-3 rounded-xl border border-primary/10 bg-white p-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-primary">User {request.uid.slice(0, 8)}</p>
              <p className="text-xs text-primary-muted">Requested {formatTimeAgo(request.joinedAt)}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onReview(request.uid, "decline")}
                disabled={busyUid !== null}
                className="flex items-center gap-1.5 rounded-lg border border-primary/15 px-3 py-2 text-sm text-primary hover:bg-primary/5 disabled:opacity-50"
              >
                {busyUid === request.uid ? <Loader2 className="h-4 w-4 animate-spin" /> : <X className="h-4 w-4" />}
                Decline
              </button>
              <button
                type="button"
                onClick={() => onReview(request.uid, "approve")}
                disabled={busyUid !== null}
                className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                {busyUid === request.uid ? <Loader2 className="h-4 w-4 animate-spin" /> : <_Check className="h-4 w-4" />}
                Approve
              </button>
            </div>
          </article>
        ))}
      </div>

      {hasMore && (
        <button
          type="button"
          onClick={onLoadMore}
          disabled={loading}
          className="w-full rounded-xl border border-primary/15 px-4 py-3 text-sm font-medium text-primary hover:bg-primary/5 disabled:opacity-50"
        >
          {loading ? "Loading…" : "Load more requests"}
        </button>
      )}
    </section>
  );
}

function GroupMembers({ group, members, userMember, isAdmin, isOwner, onMembersChanged }: GroupMembersProps) {
  const t = useTranslations("community");
  
  const sortedMembers = [...members].sort((a, b) => {
    const roleOrder = { owner: 0, admin: 1, moderator: 2, member: 3 };
    return (roleOrder[a.role] || 3) - (roleOrder[b.role] || 3);
  });

  return (
    <div className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-primary">{t("members")} ({members.length})</h3>
      </div>
      
      <div className="space-y-2">
        {sortedMembers.map(member => (
          <MemberRow
            key={member.uid}
            member={member}
            currentUserMember={userMember}
            isAdmin={isAdmin}
            isOwner={isOwner}
            groupId={group.id}
            onMembersChanged={onMembersChanged}
          />
        ))}
      </div>
    </div>
  );
}

interface MemberRowProps {
  member: GroupMember;
  currentUserMember: GroupMember | null;
  isAdmin: boolean;
  isOwner: boolean;
  groupId: string;
  onMembersChanged: () => void;
}

function MemberRow({ member, currentUserMember, isAdmin, isOwner, groupId, onMembersChanged }: MemberRowProps) {
  const t = useTranslations("community");
  const router = useRouter();
  const [busy, setBusy] = useState<"role" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const roleInfo = ROLE_BADGES[member.role];
  const RoleIcon = roleInfo.icon;
  const isCurrentUser = member.uid === currentUserMember?.uid;
  const canManage = isAdmin && member.role !== "owner" && (isOwner || currentUserMember?.role === "admin");
  const meta = member as unknown as { photo?: string | null; fullName?: string | null };

  const changeRole = async (role: string) => {
    setBusy("role");
    setError(null);
    try {
      const res = await fetch(getApiUrl(`/api/community/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(member.uid)}/role`), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ role }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not update role.");
      onMembersChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update role.");
    } finally {
      setBusy(null);
    }
  };

  const removeMember = async () => {
    setBusy("remove");
    setError(null);
    try {
      const res = await fetch(getApiUrl(`/api/community/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(member.uid)}`), {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not remove member.");
      onMembersChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove member.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex items-center gap-3 p-3 bg-white rounded-xl border border-primary/10">
      <button
        type="button"
        onClick={() => router.push({ pathname: "/", query: { profile: member.uid } })}
        className="w-10 h-10 rounded-full bg-primary/10 overflow-hidden flex items-center justify-center flex-shrink-0 hover:ring-2 hover:ring-primary/30 cursor-pointer"
      >
        {meta.photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={meta.photo} alt={meta.fullName || member.uid} className="w-full h-full object-cover" />
        ) : (
          <User className="h-5 w-5 text-primary" />
        )}
      </button>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => router.push({ pathname: "/", query: { profile: member.uid } })}
            className="font-medium text-primary truncate hover:underline cursor-pointer"
          >
            {meta.fullName || `User ${member.uid.slice(0, 8)}`}
          </button>
          <span className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${roleInfo.color}`}>
            <RoleIcon className="h-3 w-3" />
            {roleInfo.label}
          </span>
        </div>
        <p className="text-xs text-primary-muted">Joined {formatTimeAgo(member.joinedAt)}</p>
      </div>
      
      {error && (
        <p role="alert" className="max-w-[180px] truncate text-xs text-rose-600" title={error}>{error}</p>
      )}
      {canManage && !isCurrentUser && (
        <div className="flex shrink-0 items-center gap-1">
          <select
            aria-label={`Role for ${meta.fullName || member.uid}`}
            defaultValue={member.role}
            disabled={busy !== null}
            onChange={(e) => { void changeRole(e.target.value); }}
            className="h-9 rounded-lg border border-primary/20 bg-white px-2 text-xs text-primary disabled:opacity-50"
          >
            <option value="member">Member</option>
            <option value="moderator">Moderator</option>
            <option value="admin">Admin</option>
          </select>
          <button
            type="button"
            onClick={() => { void removeMember(); }}
            disabled={busy !== null}
            aria-label={`Remove ${meta.fullName || "member"}`}
            title={t("removeMember")}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 disabled:opacity-50"
          >
            {busy === "remove" ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserMinus className="h-4 w-4" />}
          </button>
        </div>
      )}
      
      {isCurrentUser && (
        <span className="px-2 py-1 text-xs bg-primary/10 text-primary rounded-full">You</span>
      )}
    </div>
  );
}

interface GroupAboutProps {
  group: CommunityGroup;
}

function GroupAbout({ group }: GroupAboutProps) {
  const t = useTranslations("community");
  
  return (
    <div className="p-6 space-y-6">
      <div>
        <h3 className="font-semibold text-primary mb-3">{t("aboutThisGroup")}</h3>
        <p className="text-primary/80 leading-relaxed">{group.description}</p>
      </div>

      {group.rules && (
        <div className="border-t border-primary/10 pt-6">
          <h3 className="mb-3 font-semibold text-primary">{t("groupRules")}</h3>
          <div className="max-w-none whitespace-pre-wrap text-primary/80">
            {group.rules.split("\n").map((rule: string, i: number) => (
              <p key={i} className="mb-2">{rule}</p>
            ))}
          </div>
        </div>
      )}

      <div className="border-t border-primary/10 pt-6 grid gap-4 sm:grid-cols-2">
        <InfoRow label={t("category")} value={CATEGORIES.find(c => c.value === group.category)?.label || group.category} />
        <InfoRow label={t("privacy")} value={PRIVACY_LABELS[group.privacy].label} />
        <InfoRow label={t("membershipType")} value={MEMBERSHIP_LABELS[group.membershipType].label} />
        <InfoRow label={t("created")} value={formatDate(group.createdAt)} />
        {group.location && <InfoRow label={t("location")} value={group.location} />}
        {group.maxMembers && <InfoRow label={t("maxMembers")} value={group.maxMembers.toString()} />}
      </div>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-3 bg-primary/5 rounded-xl">
      <p className="text-xs font-medium text-primary/60 uppercase tracking-wide">{label}</p>
      <p className="text-primary font-medium">{value}</p>
    </div>
  );
}

interface GroupEventsProps {
  group: CommunityGroup;
  posts: GroupPost[];
  loading: boolean;
  isMember: boolean;
  onCreateEvent: () => void;
}

/** Events are event posts in the same feed — no separate events endpoint
    exists for community groups, so this tab lists them honestly instead of
    showing a placeholder with a dead button. */
function GroupEvents({ posts, loading, isMember, onCreateEvent }: GroupEventsProps) {
  const t = useTranslations("community");
  const events = posts.filter((post) => post.eventData);
  const upcoming = events.filter((post) => new Date(post.eventData!.startAt).getTime() >= Date.now());
  const past = events.filter((post) => new Date(post.eventData!.startAt).getTime() < Date.now());

  const renderEvent = (post: GroupPost) => {
    const event = post.eventData!;
    const when = new Date(event.startAt);
    const isPast = when.getTime() < Date.now();
    return (
      <article key={post.id} className="flex gap-3 rounded-2xl border border-primary/10 bg-white p-4 shadow-sm">
        <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl bg-primary/5 text-primary">
          <span className="text-[10px] font-bold uppercase tracking-wide">
            {when.toLocaleDateString(undefined, { month: "short" })}
          </span>
          <span className="text-lg font-bold leading-none">{when.getDate()}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="min-w-0 truncate font-semibold text-primary">{event.title}</h4>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${isPast ? "bg-primary/5 text-primary-muted" : "bg-emerald-50 text-emerald-700"}`}>
              {isPast ? "Past event" : "Upcoming"}
            </span>
          </div>
          <p className="mt-1 text-sm text-primary-muted">
            {when.toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
            {event.isOnline ? " · Online" : event.location ? ` · ${event.location}` : ""}
          </p>
          {(event.description || post.content) && (
            <p className="mt-2 line-clamp-2 text-sm text-primary/80">{event.description || post.content}</p>
          )}
          <p className="mt-2 text-xs text-primary-muted">
            By {post.author?.fullName || "Unknown"} · {formatTimeAgo(post.createdAt)}
          </p>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-4 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold text-primary">Events</h3>
          <p className="text-sm text-primary-muted">{upcoming.length} upcoming · {past.length} past</p>
        </div>
        {isMember && (
          <button
            type="button"
            onClick={onCreateEvent}
            className="rounded-full bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90"
          >
            {t("createEvent")}
          </button>
        )}
      </div>

      {loading ? (
        <div className="space-y-3" aria-busy="true">
          {[1, 2].map((i) => (
            <div key={i} className="flex animate-pulse gap-3 rounded-2xl border border-primary/10 bg-white p-4">
              <div className="h-14 w-14 rounded-xl bg-primary/10" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-1/2 rounded bg-primary/10" />
                <div className="h-3 w-2/3 rounded bg-primary/10" />
              </div>
            </div>
          ))}
        </div>
      ) : events.length === 0 ? (
        <div className="py-12 text-center">
          <Calendar className="mx-auto mb-4 h-12 w-12 text-primary/20" />
          <h3 className="mb-2 text-lg font-semibold text-primary">{t("eventsComingSoon")}</h3>
          <p className="mx-auto max-w-sm text-sm text-primary-muted">
            No events yet. {isMember ? "Create the first event from the feed composer." : "Join the group to create events."}
          </p>
        </div>
      ) : (
        <>
          {upcoming.length > 0 && <div className="space-y-3">{upcoming.map(renderEvent)}</div>}
          {past.length > 0 && (
            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-primary-muted">{t("pastEvents")}</h4>
              {past.map(renderEvent)}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// Helper functions
function formatTimeAgo(dateString: string): string {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  
  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m`;
  if (diffHours < 24) return `${diffHours}h`;
  if (diffDays < 7) return `${diffDays}d`;
  return formatDate(dateString);
}

function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
