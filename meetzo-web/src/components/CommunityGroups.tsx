"use client";

import { useState, useEffect, useCallback as _useCallback } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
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
  Bookmark,
  Edit as _Edit,
  Trash2 as _Trash2,
  UserPlus as _UserPlus,
  Crown,
  ShieldCheck,
  Ban as _Ban,
  Mail,
  Calendar,
  MapPin as MapPinIcon,
  Video,
  Image as ImageIcon,
  BarChart2,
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

// Missing icons
const Briefcase = ({ className }: { className?: string }) => <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect x="2" y="6" width="20" height="12" rx="2"/></svg>;
const Sparkles = ({ className }: { className?: string }) => <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3v2m0 14v2m9-9h-2M4 12H2m15.07-4.93l-1.41 1.41M6.34 17.66l-1.41 1.41M17.66 6.34l-1.41-1.41M6.34 6.34l-1.41-1.41"/></svg>;
const Gamepad2 = ({ className }: { className?: string }) => <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="3" width="20" height="18" rx="2"/><circle cx="8.5" cy="12" r="1.5"/><circle cx="15.5" cy="12" r="1.5"/><circle cx="12" cy="8.5" r="1.5"/><circle cx="12" cy="15.5" r="1.5"/></svg>;
const Plane = ({ className }: { className?: string }) => <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 2c0-1-.5-2-1-2-.4 0-.9.2-1.2.5L2 15 1 17l5 1 10.3-10.3c.3-.3.8-.5 1.2-.5 1 0 2 .5 1 2-.5 2.6-2.4 4.5-3.2 5.2"/></svg>;
const Dumbbell = ({ className }: { className?: string }) => <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="6" cy="6" r="3"/><circle cx="18" cy="18" r="3"/><path d="M9 9h6"/><path d="M6 6h.01"/><path d="M18 18h.01"/></svg>;
const Utensils = ({ className }: { className?: string }) => <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2v-7"/><path d="M17 15v7"/></svg>;
const Music = ({ className }: { className?: string }) => <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>;
const Palette = ({ className }: { className?: string }) => <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="13.5" cy="6.5" r="5.5"/><circle cx="18" cy="18" r="3"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="6" r="3"/></svg>;
const Cpu = ({ className }: { className?: string }) => <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v2"/><path d="M15 1v2"/><path d="M9 21v2"/><path d="M15 21v2"/><path d="M1 9h2"/><path d="M1 15h2"/><path d="M21 9h2"/><path d="M21 15h2"/></svg>;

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
  public: { label: "Public", icon: Globe, color: "text-green-600 bg-green-100" },
  private: { label: "Private", icon: Lock, color: "text-amber-600 bg-amber-100" },
  secret: { label: "Secret", icon: Shield, color: "text-red-600 bg-red-100" },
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
  const [creatingPost, setCreatingPost] = useState(false);
  const [newPostContent, setNewPostContent] = useState("");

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
        if (searchQuery) params.append("search", searchQuery);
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
  }, [selectedCategory, searchQuery, groupRefreshVersion]);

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

  // Fetch posts when on feed tab
  useEffect(() => {
    if (!showGroupModal || currentTab !== "feed") return;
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
  }, [showGroupModal, currentTab]);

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
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to create group");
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
      
      alert(result.requiresApproval ? "Join request sent for approval" : "Joined group successfully!");
      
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
      alert(err instanceof Error ? err.message : "Failed to join group");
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

  const handleLeaveGroup = async (groupId: string) => {
    if (!confirm("Are you sure you want to leave this group?")) return;
    
    try {
      const res = await fetch(getApiUrl(`/api/community/groups/${groupId}/leave`), {
        method: "POST",
        credentials: "include",
      });
      
      if (!res.ok) throw new Error("Failed to leave group");
      
      setGroupRefreshVersion((version) => version + 1);
      setShowGroupModal(null);
      setUserMember(null);
    } catch (_err) {
      alert("Failed to leave group");
    }
  };

  const handleCreatePost = async () => {
    if (!newPostContent.trim() && !showGroupModal) return;
    
    setCreatingPost(true);
    try {
      const res = await fetch(getApiUrl(`/api/community/groups/${showGroupModal!.id}/posts`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ content: newPostContent }),
      });
      
      if (!res.ok) throw new Error("Failed to create post");
      
      setNewPostContent("");
      // Refresh posts
      const data = await res.json();
      setPosts(prev => [data.post, ...prev]);
    } catch (_err) {
      alert("Failed to create post");
    } finally {
      setCreatingPost(false);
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
      <div className="flex items-center justify-center min-h-[50vh]">
        <Loader2 className="h-12 w-12 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-primary/10 bg-white sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-purple-100">
            <Users className="h-6 w-6 text-purple-600" />
          </div>
          <h1 className="text-xl font-bold text-primary">{t("groups")}</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-full text-sm font-medium hover:opacity-90 transition-opacity"
          >
            <Plus className="h-4 w-4" />
            {t("createGroup")}
          </button>
        </div>
      </div>

      {_user?.uid && (invitationsLoading || invitationError || invitations.length > 0) && (
        <section className="px-4 pt-4 bg-white" aria-labelledby="community-invitations-title">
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

      {/* Search & Filter */}
      <div className="p-4 border-b border-primary/10 bg-white sticky top-16 z-10">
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

      {/* Groups Grid */}
      <div className="flex-1 overflow-y-auto p-4">
        {error && (
          <div className="text-center py-12 text-rose-600">
            {error}
          </div>
        )}

        {groups.length === 0 && !loading && !error && (
          <div className="flex flex-col items-center justify-center min-h-[40vh] text-center px-4">
            <Users className="h-16 w-16 text-primary/20 mb-4" />
            <h3 className="text-lg font-semibold text-primary mb-2">{t("noGroupsFound")}</h3>
            <p className="text-primary-muted mb-6">{t("noGroupsFoundDesc")}</p>
            <button
              onClick={() => setShowCreateModal(true)}
              className="px-6 py-2.5 bg-primary text-white rounded-full text-sm font-medium"
            >
              {t("createFirstGroup")}
            </button>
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
          newPostContent={newPostContent}
          setNewPostContent={setNewPostContent}
          creatingPost={creatingPost}
          onCreatePost={handleCreatePost}
          onLikePost={handleLikePost}
          onReviewJoinRequest={handleReviewJoinRequest}
          onLoadMoreJoinRequests={handleLoadMoreJoinRequests}
          onJoin={handleJoinGroup}
          onLeave={handleLeaveGroup}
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
    </div>
  );
}

function GroupCard({ group, onClick, onJoin }: { group: CommunityGroup; onClick: () => void; onJoin: (id: string) => void }) {
  const t = useTranslations("community");
  const privacyInfo = PRIVACY_LABELS[group.privacy];
  const catInfo = CATEGORIES.find(c => c.value === group.category) || CATEGORIES[0];
  const CatIcon = catInfo.icon;
  const PrivacyIcon = privacyInfo.icon;

  return (
    <button
      onClick={onClick}
      className="group relative bg-white rounded-2xl border border-primary/10 overflow-hidden hover:shadow-lg hover:border-primary/20 transition-all cursor-pointer flex flex-col"
    >
      {/* Cover Image */}
      <div className="relative h-40 bg-gradient-to-br from-purple-100 to-indigo-100">
        {group.coverImageUrl ? (
          <Image
            src={group.coverImageUrl}
            alt={group.name}
            fill
            className="object-cover"
            sizes="200px"
          />
        ) : (
          <div className="flex items-center justify-center h-full">
            <CatIcon className="h-12 w-12 text-primary/30" />
          </div>
        )}
        
        {/* Badges */}
        <div className="absolute top-3 left-3 flex flex-col gap-1.5">
          <span className={`px-2 py-1 rounded-full text-xs font-medium ${privacyInfo.color}`}>
            <PrivacyIcon className="inline h-3 w-3 mr-1" />
            {privacyInfo.label}
          </span>
          {group.isVerified && (
            <span className="px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-600 flex items-center gap-1">
              <ShieldCheck className="h-3 w-3" />
              Verified
            </span>
          )}
        </div>

        {/* Category */}
        <div className="absolute bottom-3 left-3 px-2 py-1 bg-white/90 backdrop-blur rounded-full text-xs font-medium text-primary/70 flex items-center gap-1">
          <CatIcon className="h-3 w-3" />
          {catInfo.label}
        </div>
      </div>

      {/* Content */}
      <div className="p-4 flex-1 flex flex-col">
        <h3 className="font-semibold text-primary line-clamp-1 mb-1">{group.name}</h3>
        <p className="text-sm text-primary-muted line-clamp-2 flex-1 mb-3">{group.description}</p>

        {/* Tags */}
        {group.tags.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-3">
            {group.tags.slice(0, 4).map(tag => (
              <span key={tag} className="px-2 py-0.5 text-xs bg-primary/5 text-primary/70 rounded-full">
                #{tag}
              </span>
            ))}
            {group.tags.length > 4 && (
              <span className="px-2 py-0.5 text-xs bg-primary/5 text-primary/70 rounded-full">
                +{group.tags.length - 4}
              </span>
            )}
          </div>
        )}

        {/* Stats */}
        <div className="flex items-center gap-4 text-xs text-primary-muted border-t border-primary/10 pt-3">
          <span className="flex items-center gap-1">
            <Users className="h-3.5 w-3.5" />
            {group.memberCount.toLocaleString()}
          </span>
          <span className="flex items-center gap-1">
            <MessageSquare className="h-3.5 w-3.5" />
            {group.postCount.toLocaleString()}
          </span>
        </div>
      </div>

      {/* Join Button for Public Groups */}
      {group.privacy === "public" && (
        <div className="p-3 border-t border-primary/10">
          <button
            onClick={(e) => { e.stopPropagation(); onJoin(group.id); }}
            disabled={group.membershipType === "invite_only"}
            className="w-full py-2 px-4 bg-primary/5 text-primary rounded-xl text-sm font-medium hover:bg-primary/10 transition-colors disabled:cursor-not-allowed disabled:opacity-60"
          >
            {group.membershipType === "approval" ? "Request to join" : group.membershipType === "invite_only" ? "Invite only" : t("joinGroup")}
          </button>
        </div>
      )}
    </button>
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto animate-in slide-in-from-bottom-4 duration-200">
        <div className="p-6 border-b border-primary/10 flex items-center justify-between sticky top-0 bg-white">
          <h2 className="text-xl font-bold text-primary">{t("createGroup")}</h2>
          <button onClick={onClose} className="p-2 text-primary-muted hover:text-primary rounded-lg hover:bg-primary/5">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          <div>
            <label className="block text-sm font-medium text-primary mb-1">{t("groupName")}</label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              placeholder={t("groupNamePlaceholder")}
              className="w-full px-4 py-2.5 border border-primary/20 rounded-xl focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
              maxLength={100}
              required
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-primary mb-1">{t("description")}</label>
            <textarea
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder={t("descriptionPlaceholder")}
              className="w-full px-4 py-2.5 border border-primary/20 rounded-xl focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 min-h-[100px] resize-y"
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
  newPostContent: string;
  setNewPostContent: (content: string) => void;
  creatingPost: boolean;
  onCreatePost: () => void;
  onLikePost: (postId: string) => void;
  onReviewJoinRequest: (targetUid: string, action: "approve" | "decline") => void;
  onLoadMoreJoinRequests: () => void;
  onJoin: (groupId: string) => void;
  onLeave: (groupId: string) => void;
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
  newPostContent,
  setNewPostContent,
  creatingPost,
  onCreatePost,
  onLikePost,
  onReviewJoinRequest,
  onLoadMoreJoinRequests,
  onJoin,
  onLeave,
  onClose,
}: GroupDetailModalProps) {
  const t = useTranslations("community");
  const _tc = useTranslations("common");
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-hidden animate-in slide-in-from-bottom-4 duration-200 flex flex-col">
        {/* Header */}
        <div className="relative h-48 bg-gradient-to-br from-purple-500 to-indigo-600">
          {group.coverImageUrl && (
            <Image
              src={group.coverImageUrl}
              alt={group.name}
              fill
              className="object-cover"
              sizes="400px"
              priority
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
          
          <div className="absolute bottom-4 left-4 right-4 flex items-end justify-between">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <h2 className="text-2xl font-bold text-white">{group.name}</h2>
                {group.isVerified && (
                  <span className="px-2 py-0.5 bg-white/20 text-white text-xs font-medium rounded-full flex items-center gap-1">
                    <ShieldCheck className="h-3 w-3" />
                    Verified
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 text-white/80 text-sm">
                <span className="flex items-center gap-1">
                  <privacyInfo.icon className="h-3.5 w-3.5" />
                  {privacyInfo.label}
                </span>
                <span className="flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" />
                  {group.memberCount.toLocaleString()} members
                </span>
              </div>
            </div>
            
            <div className="flex items-center gap-2 mb-4 mr-4">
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
              newPostContent={newPostContent}
              setNewPostContent={setNewPostContent}
              creatingPost={creatingPost}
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
            <GroupEvents group={group} />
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
  newPostContent: string;
  setNewPostContent: (content: string) => void;
  creatingPost: boolean;
  onCreatePost: () => void;
  onLikePost: (postId: string) => void;
}

function GroupFeed({
  group: _group,
  posts,
  loading,
  isMember,
  userMember,
  newPostContent,
  setNewPostContent,
  creatingPost,
  onCreatePost,
  onLikePost,
}: GroupFeedProps) {
  const t = useTranslations("community");
  const _tc = useTranslations("common");
  const isAdmin = ["owner", "admin", "moderator"].includes(userMember?.role || "");

  return (
    <div className="p-4 space-y-4">
      {isMember && (
        <div className="bg-white rounded-2xl border border-primary/10 p-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
              <User className="h-5 w-5 text-primary" />
            </div>
            <div className="flex-1">
              <textarea
                value={newPostContent}
                onChange={(e) => setNewPostContent(e.target.value)}
                placeholder={t("writeSomething")}
                className="w-full bg-primary/5 border border-primary/10 rounded-xl px-4 py-3 text-primary placeholder-primary-muted focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 resize-none min-h-[80px]"
                rows={3}
              />
              <div className="flex items-center justify-between mt-3">
                <div className="flex gap-2">
                  <button className="p-2 text-primary/60 hover:text-primary hover:bg-primary/5 rounded-xl transition-colors">
                    <ImageIcon className="h-5 w-5" />
                  </button>
                  <button className="p-2 text-primary/60 hover:text-primary hover:bg-primary/5 rounded-xl transition-colors">
                    <Video className="h-5 w-5" />
                  </button>
                  <button className="p-2 text-primary/60 hover:text-primary hover:bg-primary/5 rounded-xl transition-colors">
                    <BarChart2 className="h-5 w-5" />
                  </button>
                  <button className="p-2 text-primary/60 hover:text-primary hover:bg-primary/5 rounded-xl transition-colors">
                    <Calendar className="h-5 w-5" />
                  </button>
                </div>
                <button
                  onClick={onCreatePost}
                  disabled={!newPostContent.trim() || creatingPost}
                  className="px-6 py-2 bg-primary text-white rounded-full text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
                >
                  {creatingPost ? <Loader2 className="h-4 w-4 animate-spin mx-auto" /> : t("post")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map(i => (
            <div key={i} className="animate-pulse bg-white rounded-2xl border border-primary/10 p-4">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-primary/10" />
                <div className="h-4 w-32 bg-primary/10 rounded" />
              </div>
              <div className="h-4 w-full bg-primary/10 rounded mb-2" />
              <div className="h-4 w-3/4 bg-primary/10 rounded" />
            </div>
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="text-center py-12">
          <MessageSquare className="h-12 w-12 text-primary/20 mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-primary mb-2">{t("noPostsYet")}</h3>
          <p className="text-primary-muted">{isMember ? t("beFirstToPost") : t("joinToSeePosts")}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map(post => (
            <GroupPostCard
              key={post.id}
              post={post}
              isAdmin={isAdmin}
              onLike={onLikePost}
            />
          ))}
        </div>
      )}
    </div>
  );
}

interface GroupPostCardProps {
  post: GroupPost;
  isAdmin: boolean;
  onLike: (postId: string) => void;
}

function GroupPostCard({ post, isAdmin, onLike }: GroupPostCardProps) {
  const _t = useTranslations("community");
  const timeAgo = formatTimeAgo(post.createdAt);
  const liked = post.liked || false;

  return (
    <div className="bg-white rounded-2xl border border-primary/10 p-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
          {post.author?.photos?.[0] ? (
            <Image src={post.author.photos[0]} alt={post.author.fullName} fill className="rounded-full object-cover" sizes="40px" />
          ) : (
            <User className="h-5 w-5 text-primary" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="font-medium text-primary">{post.author?.fullName || "Unknown"}</span>
              {post.author?.verified === "verified" && (
                <CheckCircle className="h-4 w-4 text-blue-500" />
              )}
              <span className="text-xs text-primary-muted">{timeAgo}</span>
            </div>
            {isAdmin && (
              <button className="p-1 text-primary-muted hover:text-primary hover:bg-primary/5 rounded-lg">
                <MoreHorizontal className="h-5 w-5" />
              </button>
            )}
          </div>
          
          <p className="text-primary mt-2 whitespace-pre-wrap">{post.content}</p>
          
          {post.mediaUrls && post.mediaUrls.length > 0 && (
            <div className="mt-3 grid gap-2 grid-cols-2">
              {post.mediaUrls.slice(0, 4).map((url: string, i: number) => (
                <div key={i} className="aspect-video rounded-xl overflow-hidden bg-primary/5">
                  <Image src={url} alt="" fill className="object-cover" sizes="150px" />
                </div>
              ))}
            </div>
          )}
          
          {post.pollData && (
            <div className="mt-3 p-3 bg-primary/5 rounded-xl">
              <p className="font-medium text-primary mb-2">{post.pollData.question}</p>
              <div className="space-y-1">
                {post.pollData.options.map((opt: string, i: number) => (
                  <div key={i} className="text-sm text-primary/80">{opt}</div>
                ))}
              </div>
            </div>
          )}
          
          {post.eventData && (
            <div className="mt-3 p-3 bg-purple-50 rounded-xl border border-purple-100">
              <div className="flex items-center gap-2 mb-1">
                <Calendar className="h-4 w-4 text-purple-600" />
                <span className="font-medium text-purple-800">{post.eventData.title}</span>
              </div>
              <p className="text-sm text-purple-700">{formatTimeAgo(post.eventData.startAt)} • {post.eventData.location || "Online"}</p>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center gap-1 mt-3 pt-3 border-t border-primary/10">
            <button
              onClick={() => onLike(post.id)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors ${
                liked ? "bg-rose-50 text-rose-600" : "text-primary/60 hover:bg-primary/5 hover:text-primary"
              }`}
            >
              <Heart className={`h-4 w-4 ${liked ? "fill-current" : ""}`} />
              {post.likeCount > 0 && <span>{post.likeCount}</span>}
            </button>
            <button className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium text-primary/60 hover:bg-primary/5 hover:text-primary transition-colors">
              <MessageSquare className="h-4 w-4" />
              {post.commentCount > 0 && <span>{post.commentCount}</span>}
            </button>
            <button className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium text-primary/60 hover:bg-primary/5 hover:text-primary transition-colors">
              <Send className="h-4 w-4" />
              {post.shareCount > 0 && <span>{post.shareCount}</span>}
            </button>
            <button className="flex-1 flex items-center justify-end gap-1.5 px-3 py-2 rounded-xl text-sm font-medium text-primary/60 hover:bg-primary/5 hover:text-primary transition-colors">
              <Bookmark className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface GroupMembersProps {
  group: CommunityGroup;
  members: GroupMember[];
  userMember: GroupMember | null;
  isAdmin: boolean;
  isOwner: boolean;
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

function GroupMembers({ group, members, userMember, isAdmin, isOwner }: GroupMembersProps) {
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
}

function MemberRow({ member, currentUserMember, isAdmin, isOwner, groupId: _groupId }: MemberRowProps) {
  const router = useRouter();
  const roleInfo = ROLE_BADGES[member.role];
  const RoleIcon = roleInfo.icon;
  const isCurrentUser = member.uid === currentUserMember?.uid;
  const canManage = isAdmin && member.role !== "owner" && (isOwner || ROLE_BADGES[currentUserMember?.role || "member"].color !== ROLE_BADGES.member.color);
  const meta = member as unknown as { photo?: string | null; fullName?: string | null };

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
      
      {canManage && !isCurrentUser && (
        <div className="flex items-center gap-1">
          <select className="px-2 py-1 text-xs border border-primary/20 rounded-lg bg-white text-primary">
            <option value="member">Member</option>
            <option value="moderator">Moderator</option>
            <option value="admin">Admin</option>
          </select>
          <button className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg">
            <UserMinus className="h-4 w-4" />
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
          <h3 className="font-semibold text-primary mb-3">{t("groupRules")}</h3>
          <div className="prose prose-primary max-w-none text-primary/80">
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
}

function GroupEvents({ group: _group }: GroupEventsProps) {
  const t = useTranslations("community");
  
  return (
    <div className="p-6 text-center">
      <Calendar className="h-16 w-16 text-primary/20 mx-auto mb-4" />
      <h3 className="text-lg font-semibold text-primary mb-2">{t("eventsComingSoon")}</h3>
      <p className="text-primary-muted">{t("eventsComingSoonDesc")}</p>
      <button className="mt-4 px-6 py-2.5 bg-primary text-white rounded-full text-sm font-medium">
        {t("createEvent")}
      </button>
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

// Missing icons
const User = ({ className }: { className?: string }) => <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>;
const CheckCircle = ({ className }: { className?: string }) => <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>;
const Info = ({ className }: { className?: string }) => <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>;
const UserMinus = ({ className }: { className?: string }) => <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="23" y1="11" x2="17" y2="11"/></svg>;
