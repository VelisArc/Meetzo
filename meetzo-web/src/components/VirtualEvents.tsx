"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/database";
import {
  Calendar,
  Users,
  Video,
  Ticket,
  Star,
  MessageSquare as _MessageSquare,
  BarChart2 as _BarChart2,
  Plus,
  Search,
  Filter as _Filter,
  ChevronLeft as _ChevronLeft,
  ChevronRight as _ChevronRight,
  Clock,
  MapPin as _MapPin,
  Eye as _Eye,
  Edit,
  Trash2 as _Trash2,
  Play as _Play,
  Pause as _Pause,
  Share2 as _Share2,
  Heart as _Heart,
  Gift as _Gift,
  Vote as _Vote,
  Trophy as _Trophy,
  Crown as _Crown,
  Zap,
  Coffee as _Coffee,
  Music,
  Gamepad2,
  HelpCircle,
  Loader2,
  CheckCircle,
  AlertCircle,
  X,
  ArrowRight as _ArrowRight,
  ExternalLink as _ExternalLink,
  Settings as _Settings,
  Shield,
  UserCheck,
  Camera as _Camera,
  Mic as _Mic,
  Volume2 as _Volume2,
  VolumeX as _VolumeX,
  Send as _Send,
  Smile as _Smile,
  Frown as _Frown,
  Meh as _Meh,
  MessageCircle as _MessageCircle,
  Flag as _Flag,
  Bell as _Bell,
  Download as _Download,
  Upload as _Upload,
  RotateCcw as _RotateCcw,
  RefreshCw as _RefreshCw,
  MoreVertical as _MoreVertical,
  MoreHorizontal as _MoreHorizontal,
  Grid,
  List,
  MapPin as MapPinIcon,
  Star as _StarIcon,
  Heart as _HeartIcon,
  Users as _UsersIcon,
  Calendar as _CalendarIcon,
  Video as _VideoIcon,
  Ticket as _TicketIcon,
} from "lucide-react";

/* eslint-disable @next/next/no-img-element -- member-uploaded images come from arbitrary CDN/R2 URLs; next/image would need a remotePatterns entry per host */

interface TicketType {
  id: string;
  name: string;
  description?: string;
  price: number;
  quantity?: number;
  sold: number;
  perks?: string[];
}

interface VirtualEvent {
  id: string;
  title: string;
  description: string;
  type: string;
  hostUid: string;
  coHosts: string[];
  status: 'draft' | 'scheduled' | 'live' | 'ended' | 'cancelled';
  visibility: 'public' | 'private' | 'ticketed' | 'premium_only';
  category: string;
  tags: string[];
  scheduledAt: string;
  startedAt?: string;
  endedAt?: string;
  durationMinutes: number;
  timezone: string;
  maxAttendees?: number;
  currentAttendees: number;
  streamKey?: string;
  streamUrl?: string;
  playbackUrl?: string;
  recordingUrl?: string;
  isRecorded: boolean;
  ticketPrice: number;
  currency: string;
  ticketTypes: TicketType[];
  totalRevenue: number;
  chatEnabled: boolean;
  reactionsEnabled: boolean;
  pollsEnabled: boolean;
  qnaEnabled: boolean;
  breakoutRoomsEnabled: boolean;
  virtualGiftsEnabled: boolean;
  requireApproval: boolean;
  ageRestriction?: number;
  language: string;
  thumbnailUrl?: string;
  bannerUrl?: string;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  hostName: string;
  hostPhotos: string[];
  hostVerified: boolean;
  attendeeCount: number;
  attendeeStatus?: string;
}

function fromApiEvent(raw: Record<string, unknown>): VirtualEvent {
  const settings = (raw.settings && typeof raw.settings === "object" ? raw.settings : {}) as Record<string, unknown>;
  const rawType = String(raw.eventType ?? raw.type ?? "");
  const startTime = String(raw.startTime || raw.scheduledAt || "");
  const endTime = String(raw.endTime || "");
  const attendeeCount = Number(raw.registeredCount ?? raw.currentParticipants ?? raw.currentAttendees ?? 0);
  const fee = Number(raw.entryFeeCredits || 0);
  return {
    ...raw,
    type: ({ mixer: "social_mixer", discussion: "qna" } as Record<string, string>)[rawType] || rawType || "social_mixer",
    visibility: fee > 0 ? "ticketed" : raw.isPublic === false ? "private" : "public",
    scheduledAt: startTime,
    durationMinutes: startTime && endTime ? Math.max(1, Math.round((Date.parse(endTime) - Date.parse(startTime)) / 60_000)) : 60,
    maxAttendees: raw.maxParticipants ?? raw.maxAttendees,
    currentAttendees: attendeeCount,
    attendeeCount,
    ticketPrice: fee,
    ticketTypes: raw.ticketTypes || [],
    totalRevenue: 0,
    chatEnabled: settings.chatEnabled ?? true,
    reactionsEnabled: settings.reactionsEnabled ?? true,
    pollsEnabled: settings.pollsEnabled ?? true,
    qnaEnabled: settings.qnaEnabled ?? true,
    breakoutRoomsEnabled: settings.breakoutRoomsEnabled ?? false,
    virtualGiftsEnabled: settings.virtualGiftsEnabled ?? true,
    requireApproval: raw.requiresApproval ?? raw.requireApproval ?? false,
    language: settings.language || "en",
    hostVerified: raw.hostVerified ?? false,
    coHosts: raw.coHosts || [],
    isRecorded: raw.isRecorded ?? false,
    currency: raw.currency || "INR",
    metadata: raw.metadata || settings,
    hostName: raw.hostName || "Meetzo member",
    hostPhotos: raw.hostPhotos || [],
  } as unknown as VirtualEvent;
}

const toApiEventType = (type: string) =>
  ({ social_mixer: "mixer", qna: "discussion", concert: "custom" } as Record<string, string>)[type] || type;

const toApiEventCategory = (category: string) => {
  const supported = new Set(["dating", "social", "learning", "entertainment", "wellness", "professional", "hobby", "other"]);
  const normalized = category.trim().toLowerCase();
  return supported.has(normalized) ? normalized : "other";
};

interface EventAttendee {
  id: string;
  eventId: string;
  uid: string;
  ticketTypeId?: string;
  status: 'registered' | 'checked_in' | 'attended' | 'no_show' | 'cancelled' | 'waitlisted';
  registeredAt: string;
  checkedInAt?: string;
  paymentId?: string;
  source: string;
  feedbackSubmitted: boolean;
  rating?: number;
  feedback?: string;
}

type EventTab = "discover" | "myEvents" | "create" | "analytics";

interface EventsListViewProps {
  events: VirtualEvent[];
  loading: boolean;
  hasMore: boolean;
  onLoadMore: (reset?: boolean) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  selectedType: string;
  setSelectedType: (type: string) => void;
  selectedStatus: string;
  setSelectedStatus: (status: string) => void;
  viewMode: "grid" | "list";
  setViewMode: (mode: "grid" | "list") => void;
  onOpenEvent: (event: VirtualEvent) => void;
  onRegister: (eventId: string) => void;
  onCancelRegistration: (eventId: string) => void;
  onCheckIn: (eventId: string) => void;
  registering: boolean;
  checkingIn: boolean;
  formatDate: (dateString: string) => string;
  formatDuration: (minutes: number) => string;
  getTimeUntil: (scheduledAt: string) => string;
}

const EVENT_TYPE_CONFIG: Record<string, { label: string; icon: React.ReactNode; color: string }> = {
  speed_dating: { label: "Speed Dating", icon: <Zap className="w-5 h-5" />, color: "text-pink-500" },
  watch_party: { label: "Watch Party", icon: <Video className="w-5 h-5" />, color: "text-purple-500" },
  workshop: { label: "Workshop", icon: <HelpCircle className="w-5 h-5" />, color: "text-blue-500" },
  social_mixer: { label: "Social Mixer", icon: <Users className="w-5 h-5" />, color: "text-green-500" },
  game_night: { label: "Game Night", icon: <Gamepad2 className="w-5 h-5" />, color: "text-orange-500" },
  qna: { label: "Q&A Session", icon: <HelpCircle className="w-5 h-5" />, color: "text-indigo-500" },
  concert: { label: "Virtual Concert", icon: <Music className="w-5 h-5" />, color: "text-red-500" },
  custom: { label: "Custom Event", icon: <Calendar className="w-5 h-5" />, color: "text-gray-500" },
};

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  draft: { label: "Draft", color: "bg-gray-100 text-gray-700", icon: <Edit className="w-3 h-3" /> },
  scheduled: { label: "Scheduled", color: "bg-blue-100 text-blue-700", icon: <Calendar className="w-3 h-3" /> },
  live: { label: "Live Now", color: "bg-red-100 text-red-700 animate-pulse", icon: <Video className="w-3 h-3" /> },
  ended: { label: "Ended", color: "bg-gray-100 text-gray-700", icon: <CheckCircle className="w-3 h-3" /> },
  cancelled: { label: "Cancelled", color: "bg-red-100 text-red-700", icon: <X className="w-3 h-3" /> },
};

const VISIBILITY_CONFIG: Record<string, { label: string; icon: React.ReactNode }> = {
  public: { label: "Public", icon: <Users className="w-3 h-3" /> },
  private: { label: "Private", icon: <Shield className="w-3 h-3" /> },
  ticketed: { label: "Ticketed", icon: <Ticket className="w-3 h-3" /> },
  premium_only: { label: "Premium Only", icon: <Star className="w-3 h-3" /> },
};

export default function VirtualEvents() {
  const t = useTranslations("virtualEvents");
  const _tc = useTranslations("common");
  const { user } = useAuth();
  
  const [activeTab, setActiveTab] = useState<EventTab>("discover");
  const [events, setEvents] = useState<VirtualEvent[]>([]);
  const [myEvents, setMyEvents] = useState<VirtualEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedType, setSelectedType] = useState("");
  const [selectedStatus, setSelectedStatus] = useState("");
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  // Create Event Form State
  const [createForm, setCreateForm] = useState({
    title: "",
    description: "",
    type: "social_mixer",
    category: "general",
    tags: "",
    scheduledAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 16),
    durationMinutes: 60,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    maxAttendees: "",
    visibility: "public",
    ticketPrice: 0,
    currency: "INR",
    isRecorded: false,
    chatEnabled: true,
    reactionsEnabled: true,
    pollsEnabled: true,
    qnaEnabled: true,
    breakoutRoomsEnabled: false,
    virtualGiftsEnabled: true,
    requireApproval: false,
    ageRestriction: "",
    language: "en",
    thumbnailUrl: "",
    bannerUrl: "",
  });
  const [creating, setCreating] = useState(false);

  // Event Detail Modal
  const [selectedEvent, setSelectedEvent] = useState<VirtualEvent | null>(null);
  const [eventAttendee, setEventAttendee] = useState<EventAttendee | null>(null);
  const [registering, setRegistering] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);

  // Chat
  const [_chatMessages, _setChatMessages] = useState<unknown[]>([]);
  const [_chatInput, _setChatInput] = useState("");
  const [_sendingChat, _setSendingChat] = useState(false);

  // Polls
  const [_eventPolls, _setEventPolls] = useState<unknown[]>([]);
  const [_votingPollId, _setVotingPollId] = useState<string | null>(null);

  // Gifts
  const [_sendingGift, _setSendingGift] = useState(false);
  const [_giftRecipient, _setGiftRecipient] = useState<string | null>(null);

  const PAGE_SIZE = 12;

  // Fetch events
  const fetchEvents = useCallback(async (reset = false) => {
    if (loading) return;
    setLoading(true);
    setError(null);
    
    const currentPage = reset ? 1 : page;
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String((currentPage - 1) * PAGE_SIZE),
        upcoming: "true",
      });
      if (searchQuery) params.append("search", searchQuery);
      if (selectedType) params.append("eventType", toApiEventType(selectedType));
      if (selectedStatus) params.append("status", selectedStatus);

      const res = await apiFetch(`/api/virtual-events?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to fetch events");
      
      const data = await res.json();
      const newEvents = (data.events || []).map(fromApiEvent);
      
      if (reset) {
        setEvents(newEvents);
      } else {
        setEvents(prev => [...prev, ...newEvents]);
      }
      setHasMore(Boolean(data.hasMore));
      setPage(currentPage + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load events");
    } finally {
      setLoading(false);
    }
  }, [searchQuery, selectedType, selectedStatus, page, loading]);

  const fetchMyEvents = useCallback(async () => {
    try {
      const res = await apiFetch("/api/virtual-events?status=all&mine=true&upcoming=false&limit=50");
      if (!res.ok) throw new Error("Failed to fetch my events");
      const data = await res.json();
      setMyEvents((data.events || []).map(fromApiEvent));
    } catch (err) {
      console.error("Failed to fetch my events:", err);
    }
  }, []);

  useEffect(() => {
    if (user) {
      fetchEvents(true);
      fetchMyEvents();
    }
  }, [user, activeTab, fetchEvents, fetchMyEvents]);

  useEffect(() => {
    if (activeTab === "discover") {
      fetchEvents(true);
    } else if (activeTab === "myEvents") {
      fetchMyEvents();
    }
  }, [activeTab, fetchEvents, fetchMyEvents]);

  const showError = (msg: string) => {
    setError(msg);
    setTimeout(() => setError(null), 5000);
  };

  const handleRegister = async (eventId: string) => {
    setRegistering(true);
    try {
      const res = await apiFetch(`/api/virtual-events/${eventId}/register`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Registration failed");
      
      // Update local state
      setEvents(prev => prev.map(e => e.id === eventId ? { ...e, currentAttendees: e.currentAttendees + 1, attendeeStatus: 'registered' } : e));
      setMyEvents(prev => prev.map(e => e.id === eventId ? { ...e, currentAttendees: e.currentAttendees + 1, attendeeStatus: 'registered' } : e));
      if (selectedEvent?.id === eventId) {
        setSelectedEvent({ ...selectedEvent, currentAttendees: selectedEvent.currentAttendees + 1, attendeeStatus: 'registered' });
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : "Registration failed");
    } finally {
      setRegistering(false);
    }
  };

  const handleCancelRegistration = async (eventId: string) => {
    try {
      const res = await apiFetch(`/api/virtual-events/${eventId}/register`, { method: "DELETE" });
      if (!res.ok) throw new Error("Cancellation failed");
      setEvents(prev => prev.map(e => e.id === eventId ? { ...e, currentAttendees: Math.max(0, e.currentAttendees - 1), attendeeStatus: undefined } : e));
      setMyEvents(prev => prev.map(e => e.id === eventId ? { ...e, currentAttendees: Math.max(0, e.currentAttendees - 1), attendeeStatus: undefined } : e));
      if (selectedEvent?.id === eventId) {
        setSelectedEvent({ ...selectedEvent, currentAttendees: Math.max(0, selectedEvent.currentAttendees - 1), attendeeStatus: undefined });
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : "Cancellation failed");
    }
  };

  const handleCheckIn = async (eventId: string) => {
    setCheckingIn(true);
    try {
      const res = await apiFetch(`/api/virtual-events/${eventId}/checkin`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Check-in failed");
      
      setEvents(prev => prev.map(e => e.id === eventId ? { ...e, attendeeStatus: 'attended' } : e));
      if (selectedEvent?.id === eventId) {
        setSelectedEvent({ ...selectedEvent, attendeeStatus: 'attended' });
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : "Check-in failed");
    } finally {
      setCheckingIn(false);
    }
  };

  const handleOpenEvent = async (event: VirtualEvent) => {
    setSelectedEvent(event);
    // Fetch attendee status
    try {
      const res = await apiFetch(`/api/virtual-events/${event.id}`);
      if (res.ok) {
        const data = await res.json();
        const normalizedEvent = fromApiEvent(data.event);
        setSelectedEvent({
          ...normalizedEvent,
          attendeeStatus: data.userRegistration?.status,
        });
        setEventAttendee(data.userRegistration || null);
      }
    } catch (err) {
      console.error("Failed to fetch event details:", err);
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const scheduledAt = new Date(createForm.scheduledAt);
      const res = await apiFetch("/api/virtual-events", {
        method: "POST",
        body: JSON.stringify({
          title: createForm.title,
          description: createForm.description,
          eventType: toApiEventType(createForm.type),
          category: toApiEventCategory(createForm.category),
          tags: createForm.tags.split(",").map(t => t.trim()).filter(Boolean),
          startTime: scheduledAt.toISOString(),
          endTime: new Date(scheduledAt.getTime() + Number(createForm.durationMinutes) * 60_000).toISOString(),
          timezone: createForm.timezone,
          maxParticipants: createForm.maxAttendees ? parseInt(createForm.maxAttendees, 10) : undefined,
          isPublic: createForm.visibility === "public" || createForm.visibility === "ticketed",
          requiresApproval: createForm.requireApproval,
          entryFeeCredits: createForm.visibility === "ticketed" ? parseInt(String(createForm.ticketPrice), 10) : 0,
          thumbnailUrl: createForm.thumbnailUrl,
          minAge: createForm.ageRestriction ? parseInt(createForm.ageRestriction, 10) : undefined,
          settings: {
            chatEnabled: createForm.chatEnabled,
            reactionsEnabled: createForm.reactionsEnabled,
            pollsEnabled: createForm.pollsEnabled,
            qnaEnabled: createForm.qnaEnabled,
            breakoutRoomsEnabled: createForm.breakoutRoomsEnabled,
            virtualGiftsEnabled: createForm.virtualGiftsEnabled,
            language: createForm.language,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create event");
      
      setCreateForm({
        title: "",
        description: "",
        type: "social_mixer",
        category: "general",
        tags: "",
        scheduledAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 16),
        durationMinutes: 60,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        maxAttendees: "",
        visibility: "public",
        ticketPrice: 0,
        currency: "INR",
        isRecorded: false,
        chatEnabled: true,
        reactionsEnabled: true,
        pollsEnabled: true,
        qnaEnabled: true,
        breakoutRoomsEnabled: false,
        virtualGiftsEnabled: true,
        requireApproval: false,
        ageRestriction: "",
        language: "en",
        thumbnailUrl: "",
        bannerUrl: "",
      });
      setActiveTab("myEvents");
      fetchMyEvents();
    } catch (err) {
      showError(err instanceof Error ? err.message : "Failed to create event");
    } finally {
      setCreating(false);
    }
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString(undefined, { 
      weekday: 'short', 
      month: 'short', 
      day: 'numeric', 
      hour: '2-digit', 
      minute: '2-digit' 
    });
  };

  const formatDuration = (minutes: number) => {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
  };

  const getTimeUntil = (dateStr: string) => {
    const diff = new Date(dateStr).getTime() - Date.now();
    if (diff <= 0) return "Started";
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${minutes}m`;
    return `${minutes}m`;
  };

  // Render
  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b border-gray-200 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 py-4">
            <div>
              <h1 className="text-2xl font-bold flex items-center gap-2">
                <Calendar className="w-7 h-7 text-primary" />
                {t("title")}
              </h1>
              <p className="text-gray-500 mt-1">{t("subtitle")}</p>
            </div>
            <button
              onClick={() => setActiveTab("create")}
              className="btn-primary flex items-center gap-2 px-4 py-2"
            >
              <Plus className="w-4 h-4" />
              {t("createEvent")}
            </button>
          </div>

          {/* Tabs */}
          <div className="border-t border-gray-200">
            <nav className="flex gap-1 overflow-x-auto" role="tablist">
              {[
                { id: "discover", label: t("discover"), icon: <Compass className="w-4 h-4" /> },
                { id: "myEvents", label: t("myEvents"), icon: <Calendar className="w-4 h-4" /> },
                { id: "create", label: t("createEvent"), icon: <Plus className="w-4 h-4" /> },
              ].map(tab => (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id as EventTab)}
                  className={`flex items-center gap-2 px-4 py-3 text-sm font-medium rounded-t-lg transition-all whitespace-nowrap ${
                    activeTab === tab.id
                      ? "bg-primary text-white border-b-2 border-primary"
                      : "text-gray-600 hover:text-gray-900 hover:bg-gray-50"
                  }`}
                >
                  {tab.icon}
                  {tab.label}
                </button>
              ))}
            </nav>
          </div>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="fixed top-20 right-4 z-50 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl shadow-lg flex items-center gap-2 animate-in slide-in-from-top-2 max-w-md">
          <AlertCircle className="w-5 h-5" />
          <span>{error}</span>
          <button onClick={() => setError(null)} className="ml-2 text-red-500 hover:text-red-700"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {activeTab === "discover" && (
          <DiscoverEventsView
            events={events}
            loading={loading}
            hasMore={hasMore}
            onLoadMore={fetchEvents}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            selectedType={selectedType}
            setSelectedType={setSelectedType}
            selectedStatus={selectedStatus}
            setSelectedStatus={setSelectedStatus}
            viewMode={viewMode}
            setViewMode={setViewMode}
            onOpenEvent={handleOpenEvent}
            onRegister={handleRegister}
            onCancelRegistration={handleCancelRegistration}
            onCheckIn={handleCheckIn}
            registering={registering}
            checkingIn={checkingIn}
            formatDate={formatDate}
            formatDuration={formatDuration}
            getTimeUntil={getTimeUntil}
          />
        )}

        {activeTab === "myEvents" && (
          <MyEventsView
            events={myEvents}
            onOpenEvent={handleOpenEvent}
            onCreate={() => setActiveTab("create")}
            formatDate={formatDate}
            formatDuration={formatDuration}
            getTimeUntil={getTimeUntil}
          />
        )}

        {activeTab === "create" && (
          <CreateEventView
            form={createForm}
            setForm={setCreateForm}
            creating={creating}
            onSubmit={handleCreateEvent}
            onCancel={() => setActiveTab("myEvents")}
          />
        )}
      </div>

      {/* Event Detail Modal */}
      {selectedEvent && (
        <EventDetailModal
          event={selectedEvent}
          attendee={eventAttendee}
          onClose={() => { setSelectedEvent(null); setEventAttendee(null); }}
          onRegister={handleRegister}
          onCancelRegistration={handleCancelRegistration}
          onCheckIn={handleCheckIn}
          registering={registering}
          checkingIn={checkingIn}
          formatDate={formatDate}
          formatDuration={formatDuration}
          getTimeUntil={getTimeUntil}
        />
      )}
    </div>
  );
}

// ==================== SUB COMPONENTS ====================

function Compass({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polygon points="12 2 15 12 12 22 9 12 12 2" />
    </svg>
  );
}

function DiscoverEventsView({
  events,
  loading,
  hasMore,
  onLoadMore,
  searchQuery,
  setSearchQuery,
  selectedType,
  setSelectedType,
  selectedStatus,
  setSelectedStatus,
  viewMode,
  setViewMode,
  onOpenEvent,
  onRegister,
  onCancelRegistration,
  onCheckIn,
  registering,
  checkingIn,
  formatDate,
  formatDuration,
  getTimeUntil,
}: EventsListViewProps) {
  const t = useTranslations("virtualEvents");

  const tc = useTranslations("common");
  const filteredEvents = events.filter((event: VirtualEvent) => {
    if (searchQuery && !event.title.toLowerCase().includes(searchQuery.toLowerCase()) && 
        !event.description.toLowerCase().includes(searchQuery.toLowerCase())) {
      return false;
    }
    if (selectedType && event.type !== selectedType) return false;
    if (selectedStatus && event.status !== selectedStatus) return false;
    return true;
  });

  const observer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!observer.current || loading || !hasMore) return;
    const io = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting) onLoadMore(false);
    });
    io.observe(observer.current);
    return () => io.disconnect();
  }, [loading, hasMore, onLoadMore]);

  return (
    <div className="space-y-6">
      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder={tc("search")}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-900 placeholder-gray-400 focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none transition"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={selectedType}
            onChange={e => setSelectedType(e.target.value)}
            className="px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-900 focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none transition"
          >
            <option value="">{t("allTypes")}</option>
            {Object.entries(EVENT_TYPE_CONFIG).map(([key, config]) => (
              <option key={key} value={key}>{config.label}</option>
            ))}
          </select>
          <select
            value={selectedStatus}
            onChange={e => setSelectedStatus(e.target.value)}
            className="px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-900 focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none transition"
          >
            <option value="">{t("allStatus")}</option>
            {Object.entries(STATUS_CONFIG).map(([key, config]) => (
              <option key={key} value={key}>{config.label}</option>
            ))}
          </select>
          <div className="flex gap-2">
            <button
              onClick={() => setViewMode("grid")}
              className={`p-2.5 rounded-xl transition-colors ${viewMode === "grid" ? "bg-primary text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}
              aria-label="Grid view"
            >
              <Grid className="w-5 h-5" />
            </button>
            <button
              onClick={() => setViewMode("list")}
              className={`p-2.5 rounded-xl transition-colors ${viewMode === "list" ? "bg-primary text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}
              aria-label="List view"
            >
              <List className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Events Grid/List */}
      {filteredEvents.length === 0 && !loading ? (
        <div className="text-center py-16">
          <Calendar className="w-16 h-16 text-gray-300 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-gray-900 mb-2">{t("noEventsFound")}</h3>
          <p className="text-gray-500">{t("noEventsFoundDesc")}</p>
        </div>
      ) : (
        <>
          {viewMode === "grid" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredEvents.map((event: VirtualEvent) => (
                <EventCard
                  key={event.id}
                  event={event}
                  onClick={() => onOpenEvent(event)}
                  onRegister={onRegister}
                  onCancelRegistration={onCancelRegistration}
                  onCheckIn={onCheckIn}
                  registering={registering}
                  checkingIn={checkingIn}
                  formatDate={formatDate}
                  formatDuration={formatDuration}
                  getTimeUntil={getTimeUntil}
                />
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredEvents.map((event: VirtualEvent) => (
                <EventListItem
                  key={event.id}
                  event={event}
                  onClick={() => onOpenEvent(event)}
                  onRegister={onRegister}
                  onCancelRegistration={onCancelRegistration}
                  onCheckIn={onCheckIn}
                  registering={registering}
                  checkingIn={checkingIn}
                  formatDate={formatDate}
                  formatDuration={formatDuration}
                  getTimeUntil={getTimeUntil}
                />
              ))}
            </div>
          )}
          {hasMore && (
            <div ref={observer} className="h-20 flex items-center justify-center">
              {loading && <Loader2 className="w-8 h-8 animate-spin text-primary" />}
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface MyEventsViewProps {
  events: VirtualEvent[];
  onOpenEvent: (event: VirtualEvent) => void;
  onCreate: () => void;
  formatDate: (dateString: string) => string;
  formatDuration: (minutes: number) => string;
  getTimeUntil: (scheduledAt: string) => string;
}

function MyEventsView({ events, onOpenEvent, onCreate, formatDate, formatDuration, getTimeUntil }: MyEventsViewProps) {
  const t = useTranslations("virtualEvents");

  if (events.length === 0) {
    return (
      <div className="text-center py-16">
        <Calendar className="w-16 h-16 text-gray-300 mx-auto mb-4" />
        <h3 className="text-lg font-medium text-gray-900 mb-2">{t("noMyEvents")}</h3>
        <p className="text-gray-500 mb-6">{t("noMyEventsDesc")}</p>
        <button onClick={onCreate} className="btn-primary">
          <Plus className="w-4 h-4 mr-2" />
          {t("createEvent")}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-bold">{t("myEvents")}</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {events.map((event: VirtualEvent) => (
          <EventCard
            key={event.id}
            event={event}
            onClick={() => onOpenEvent(event)}
            formatDate={formatDate}
            formatDuration={formatDuration}
            getTimeUntil={getTimeUntil}
            isMyEvent={true}
          />
        ))}
      </div>
    </div>
  );
}

interface CreateEventForm {
  title: string;
  description: string;
  type: string;
  category: string;
  tags: string;
  scheduledAt: string;
  durationMinutes: number;
  timezone: string;
  maxAttendees: string;
  visibility: string;
  ticketPrice: number;
  currency: string;
  chatEnabled: boolean;
  reactionsEnabled: boolean;
  pollsEnabled: boolean;
  qnaEnabled: boolean;
  isRecorded: boolean;
  breakoutRoomsEnabled: boolean;
  virtualGiftsEnabled: boolean;
  requireApproval: boolean;
  ageRestriction: string;
  language: string;
  thumbnailUrl: string;
  bannerUrl: string;
}

interface CreateEventViewProps {
  form: CreateEventForm;
  setForm: (form: CreateEventForm) => void;
  creating: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}

function CreateEventView({ form, setForm, creating, onSubmit, onCancel }: CreateEventViewProps) {
  const t = useTranslations("virtualEvents");
  const tc = useTranslations("common");

  return (
    <div className="max-w-3xl mx-auto">
      <div className="bg-white rounded-2xl p-6 border border-gray-100">
        <h2 className="text-xl font-bold mb-6">{t("create.title")}</h2>
        <form onSubmit={onSubmit} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label className="label-input">{t("create.eventTitle")}</label>
              <input
                type="text"
                value={form.title}
                onChange={e => setForm({ ...form, title: e.target.value })}
                placeholder="Enter event title"
                className="input-field"
                required
              />
            </div>
            <div className="md:col-span-2">
              <label className="label-input">{t("create.description")}</label>
              <textarea
                value={form.description}
                onChange={e => setForm({ ...form, description: e.target.value })}
                placeholder="Describe your event..."
                rows={4}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-input">{t("create.type")}</label>
              <select
                value={form.type}
                onChange={e => setForm({ ...form, type: e.target.value })}
                className="input-field"
              >
                {Object.entries(EVENT_TYPE_CONFIG).map(([key, config]) => (
                  <option key={key} value={key}>{config.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label-input">{t("create.category")}</label>
              <input
                type="text"
                value={form.category}
                onChange={e => setForm({ ...form, category: e.target.value })}
                className="input-field"
              />
            </div>
            <div className="md:col-span-2">
              <label className="label-input">{t("create.tags")}</label>
              <input
                type="text"
                value={form.tags}
                onChange={e => setForm({ ...form, tags: e.target.value })}
                placeholder="tag1, tag2, tag3"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-input">{t("create.scheduledAt")}</label>
              <input
                type="datetime-local"
                value={form.scheduledAt}
                onChange={e => setForm({ ...form, scheduledAt: e.target.value })}
                className="input-field"
                required
              />
            </div>
            <div>
              <label className="label-input">{t("create.durationMinutes")}</label>
              <input
                type="number"
                value={form.durationMinutes}
                onChange={e => setForm({ ...form, durationMinutes: parseInt(e.target.value) })}
                min={15}
                max={480}
                step={15}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-input">{t("create.timezone")}</label>
              <input
                type="text"
                value={form.timezone}
                onChange={e => setForm({ ...form, timezone: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-input">{t("create.maxAttendees")}</label>
              <input
                type="number"
                value={form.maxAttendees}
                onChange={e => setForm({ ...form, maxAttendees: e.target.value })}
                min={2}
                max={10000}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-input">{t("create.visibility")}</label>
              <select
                value={form.visibility}
                onChange={e => setForm({ ...form, visibility: e.target.value })}
                className="input-field"
              >
                {Object.entries(VISIBILITY_CONFIG).map(([key, config]) => (
                  <option key={key} value={key}>{config.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label-input">{t("create.ticketPrice")}</label>
              <input
                type="number"
                value={form.ticketPrice}
                onChange={e => setForm({ ...form, ticketPrice: parseInt(e.target.value) || 0 })}
                min={0}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-input">{t("create.currency")}</label>
              <input
                type="text"
                value={form.currency}
                onChange={e => setForm({ ...form, currency: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-input">{t("create.ageRestriction")}</label>
              <input
                type="number"
                value={form.ageRestriction}
                onChange={e => setForm({ ...form, ageRestriction: e.target.value })}
                min={18}
                max={100}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-input">{t("create.language")}</label>
              <input
                type="text"
                value={form.language}
                onChange={e => setForm({ ...form, language: e.target.value })}
                className="input-field"
              />
            </div>
            <div className="md:col-span-2">
              <label className="label-input">{t("create.thumbnailUrl")}</label>
              <input
                type="url"
                value={form.thumbnailUrl}
                onChange={e => setForm({ ...form, thumbnailUrl: e.target.value })}
                placeholder="https://example.com/thumbnail.jpg"
                className="input-field"
              />
            </div>
            <div className="md:col-span-2">
              <label className="label-input">{t("create.bannerUrl")}</label>
              <input
                type="url"
                value={form.bannerUrl}
                onChange={e => setForm({ ...form, bannerUrl: e.target.value })}
                placeholder="https://example.com/banner.jpg"
                className="input-field"
              />
            </div>
          </div>

          {/* Feature Toggles */}
          <div className="border-t pt-6 space-y-4">
            <h3 className="font-semibold">{t("create.features")}</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                { key: "isRecorded", label: t("create.isRecorded") },
                { key: "chatEnabled", label: t("create.chatEnabled") },
                { key: "reactionsEnabled", label: t("create.reactionsEnabled") },
                { key: "pollsEnabled", label: t("create.pollsEnabled") },
                { key: "breakoutRoomsEnabled", label: t("create.breakoutRoomsEnabled") },
                { key: "virtualGiftsEnabled", label: t("create.virtualGiftsEnabled") },
                { key: "requireApproval", label: t("create.requireApproval") },
              ].map(({ key, label }) => (
                <label key={key} className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form[key as keyof typeof form])}
                    onChange={e => setForm({ ...form, [key]: e.target.checked })}
                    className="w-4 h-4 text-primary border-gray-300 rounded focus:ring-primary"
                  />
                  <span className="text-sm text-gray-700">{label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex gap-4 pt-4 border-t">
            <button type="button" onClick={onCancel} className="btn-secondary flex-1">
              {tc("cancel")}
            </button>
            <button type="submit" disabled={creating} className="btn-primary flex-1">
              {creating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin mr-2" />
                  {t("creating")}
                </>
              ) : (
                t("create.createButton")
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface EventCardProps {
  event: VirtualEvent;
  onClick: (event: VirtualEvent) => void;
  onRegister?: (eventId: string) => void;
  onCancelRegistration?: (eventId: string) => void;
  onCheckIn?: (eventId: string) => void;
  registering?: boolean;
  checkingIn?: boolean;
  formatDate: (dateString: string) => string;
  formatDuration: (minutes: number) => string;
  getTimeUntil: (scheduledAt: string) => string;
  isMyEvent?: boolean;
}

function EventCard({ event, onClick, onRegister, onCancelRegistration, onCheckIn, registering, checkingIn, formatDate, formatDuration, getTimeUntil, isMyEvent }: EventCardProps) {
  const t = useTranslations("virtualEvents");
  const typeConfig = EVENT_TYPE_CONFIG[event.type] || EVENT_TYPE_CONFIG.custom;
  const statusConfig = STATUS_CONFIG[event.status] || STATUS_CONFIG.draft;
  const visibilityConfig = VISIBILITY_CONFIG[event.visibility] || VISIBILITY_CONFIG.public;
  const isRegistered = event.attendeeStatus === 'registered' || event.attendeeStatus === 'checked_in' || event.attendeeStatus === 'attended';
  const isCheckedIn = event.attendeeStatus === 'checked_in' || event.attendeeStatus === 'attended';
  const isWaitlisted = event.attendeeStatus === 'waitlisted';
  const canCheckIn = event.status === 'live' && isRegistered && !isCheckedIn;

  return (
    <div 
      className="bg-white rounded-2xl p-4 border border-gray-100 hover:border-primary/30 hover:shadow-lg transition-all cursor-pointer"
      onClick={() => !isMyEvent && onClick(event)}
    >
      {/* Thumbnail/Banner */}
      {event.bannerUrl && (
        <div className="relative h-32 rounded-xl overflow-hidden mb-4">
          <img src={event.bannerUrl} alt="" className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
          <div className="absolute bottom-2 left-2 right-2 flex justify-between">
            <span className={`px-2 py-1 rounded text-xs font-medium ${statusConfig.color}`}>
              {statusConfig.icon}
              {statusConfig.label}
            </span>
            <span className="px-2 py-1 rounded text-xs font-medium bg-white/90 text-gray-700 flex items-center gap-1">
              {visibilityConfig.icon}
              {visibilityConfig.label}
            </span>
          </div>
        </div>
      )}

      {/* Event Type Badge */}
      <div className="flex items-center gap-2 mb-2">
        <span className={`px-2 py-1 rounded-full text-xs font-medium ${typeConfig.color} bg-opacity-10`}>
          {typeConfig.icon}
          {typeConfig.label}
        </span>
        {event.category && (
          <span className="px-2 py-1 rounded-full text-xs text-gray-600 bg-gray-100">
            {event.category}
          </span>
        )}
      </div>

      <h3 className="font-bold text-gray-900 mb-1 line-clamp-1">{event.title}</h3>
      <p className="text-sm text-gray-500 mb-3 line-clamp-2">{event.description}</p>

      {/* Meta Info */}
      <div className="space-y-2 mb-3 text-sm text-gray-600">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4" />
          <span>{formatDate(event.scheduledAt)}</span>
          <span className="text-gray-400">•</span>
          <Clock className="w-4 h-4" />
          <span>{formatDuration(event.durationMinutes)}</span>
        </div>
        <div className="flex items-center gap-2">
          <MapPinIcon className="w-4 h-4" />
          <span>{getTimeUntil(event.scheduledAt)}</span>
        </div>
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4" />
          <span>{event.currentAttendees}/{event.maxAttendees || '∞'}</span>
        </div>
      </div>

      {/* Host */}
      <div className="flex items-center gap-2 pt-3 border-t border-gray-100">
        {event.hostPhotos?.[0] ? (
          <img src={event.hostPhotos[0]} alt="" className="w-8 h-8 rounded-full" />
        ) : (
          <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary text-sm font-medium">
            {event.hostName?.[0]?.toUpperCase()}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-gray-900 truncate">{event.hostName}</p>
          <p className="text-xs text-gray-500">Host</p>
        </div>
        {event.hostVerified && <UserCheck className="w-4 h-4 text-green-500" />}
      </div>

      {/* Actions */}
      {!isMyEvent && (
        <div className="mt-4 flex gap-2">
          {event.status === 'cancelled' || event.status === 'ended' ? (
            <button className="flex-1 btn-secondary text-sm" disabled>
              {event.status === 'ended' ? t("ended") : t("cancelled")}
            </button>
          ) : isWaitlisted ? (
            <button className="flex-1 btn-secondary text-sm" onClick={e => { e.stopPropagation(); onCancelRegistration?.(event.id); }}>
              {t("leaveWaitlist")}
            </button>
          ) : isCheckedIn ? (
            <button className="flex-1 btn-primary text-sm" disabled>
              <CheckCircle className="w-4 h-4 mr-1" />
              {t("checkedIn")}
            </button>
          ) : isRegistered ? (
            <>
              {canCheckIn && (
                <button 
                  className="flex-1 btn-primary text-sm" 
                  onClick={e => { e.stopPropagation(); onCheckIn?.(event.id); }}
                  disabled={checkingIn}
                >
                  {checkingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <Video className="w-4 h-4 mr-1" />}
                  {t("checkIn")}
                </button>
              )}
              <button 
                className="flex-1 btn-secondary text-sm" 
                onClick={e => { e.stopPropagation(); onCancelRegistration?.(event.id); }}
              >
                {t("cancelRegistration")}
              </button>
            </>
          ) : (
            <button 
              className="flex-1 btn-primary text-sm" 
              onClick={e => { e.stopPropagation(); onRegister?.(event.id); }}
              disabled={registering}
            >
              {registering ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ticket className="w-4 h-4 mr-1" />}
              {event.ticketPrice > 0 ? `${t("register")} (${event.ticketPrice/100} ${event.currency})` : t("register")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface EventListItemProps {
  event: VirtualEvent;
  onClick: () => void;
  onRegister: (eventId: string) => void;
  onCancelRegistration: (eventId: string) => void;
  onCheckIn: (eventId: string) => void;
  registering: boolean;
  checkingIn: boolean;
  formatDate: (dateString: string) => string;
  formatDuration: (minutes: number) => string;
  getTimeUntil: (scheduledAt: string) => string;
}

function EventListItem({ event, onClick, onRegister, onCancelRegistration, onCheckIn, registering, checkingIn, formatDate, formatDuration, getTimeUntil }: EventListItemProps) {
  const t = useTranslations("virtualEvents");
  const typeConfig = EVENT_TYPE_CONFIG[event.type] || EVENT_TYPE_CONFIG.custom;
  const statusConfig = STATUS_CONFIG[event.status] || STATUS_CONFIG.draft;
  const isRegistered = event.attendeeStatus === 'registered' || event.attendeeStatus === 'checked_in' || event.attendeeStatus === 'attended';
  const isCheckedIn = event.attendeeStatus === 'checked_in' || event.attendeeStatus === 'attended';
  const isWaitlisted = event.attendeeStatus === 'waitlisted';
  const canCheckIn = event.status === 'live' && isRegistered && !isCheckedIn;

  return (
    <div 
      className="bg-white rounded-xl p-4 border border-gray-100 hover:border-primary/30 hover:shadow-md transition-all flex gap-4 cursor-pointer"
      onClick={onClick}
    >
      <div className="relative w-24 h-24 rounded-xl overflow-hidden flex-shrink-0">
        {event.thumbnailUrl ? (
          <img src={event.thumbnailUrl} alt="" className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full bg-primary/10 flex items-center justify-center">
            {typeConfig.icon}
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
        <div className="absolute bottom-1 left-1 right-1 flex justify-between">
          <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${statusConfig.color}`}>
            {statusConfig.label}
          </span>
        </div>
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${typeConfig.color} bg-opacity-10`}>
            {typeConfig.icon}
            {typeConfig.label}
          </span>
        </div>
        <h3 className="font-semibold text-gray-900 truncate mb-1">{event.title}</h3>
        <p className="text-sm text-gray-500 truncate mb-2">{event.description}</p>
        <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500">
          <span className="flex items-center gap-1"><Calendar className="w-3 h-3" /> {formatDate(event.scheduledAt)}</span>
          <span className="flex items-center gap-1"><Clock className="w-3 h-3" /> {formatDuration(event.durationMinutes)}</span>
          <span className="flex items-center gap-1"><Users className="w-3 h-3" /> {event.currentAttendees}/{event.maxAttendees || '∞'}</span>
          <span className="flex items-center gap-1"><MapPinIcon className="w-3 h-3" /> {getTimeUntil(event.scheduledAt)}</span>
        </div>
      </div>
      <div className="flex flex-col items-end gap-2">
        {event.status === 'cancelled' || event.status === 'ended' ? (
          <span className={`px-3 py-1.5 rounded-full text-sm font-medium ${statusConfig.color}`}>
            {statusConfig.label}
          </span>
        ) : isWaitlisted ? (
          <button className="btn-secondary text-sm px-3 py-1.5" onClick={e => { e.stopPropagation(); onCancelRegistration?.(event.id); }}>
            {t("leaveWaitlist")}
          </button>
        ) : isCheckedIn ? (
          <span className="px-3 py-1.5 rounded-full text-sm font-medium bg-green-100 text-green-700 flex items-center gap-1">
            <CheckCircle className="w-3 h-3" />
            {t("checkedIn")}
          </span>
        ) : isRegistered ? (
          <div className="flex flex-col gap-1">
            {canCheckIn && (
              <button className="btn-primary text-sm px-3 py-1.5" onClick={e => { e.stopPropagation(); onCheckIn?.(event.id); }} disabled={checkingIn}>
                {checkingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <Video className="w-3 h-3 mr-1" />}
                {t("checkIn")}
              </button>
            )}
            <button className="btn-secondary text-sm px-3 py-1.5" onClick={e => { e.stopPropagation(); onCancelRegistration?.(event.id); }}>
              {t("cancelRegistration")}
            </button>
          </div>
        ) : (
          <button className="btn-primary text-sm px-3 py-1.5" onClick={e => { e.stopPropagation(); onRegister?.(event.id); }} disabled={registering}>
            {registering ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ticket className="w-3 h-3 mr-1" />}
            {t("register")}
          </button>
        )}
      </div>
    </div>
  );
}

interface EventDetailModalProps {
  event: VirtualEvent;
  attendee: EventAttendee | null;
  onClose: () => void;
  onRegister: (eventId: string) => void;
  onCancelRegistration: (eventId: string) => void;
  onCheckIn: (eventId: string) => void;
  registering: boolean;
  checkingIn: boolean;
  formatDate: (dateString: string) => string;
  formatDuration: (minutes: number) => string;
  getTimeUntil: (scheduledAt: string) => string;
}

function EventDetailModal({ event, attendee, onClose, onRegister, onCancelRegistration, onCheckIn, registering, checkingIn, formatDate, formatDuration, getTimeUntil }: EventDetailModalProps) {
  const t = useTranslations("virtualEvents");
  const tc = useTranslations("common");
  const typeConfig = EVENT_TYPE_CONFIG[event.type] || EVENT_TYPE_CONFIG.custom;
  const statusConfig = STATUS_CONFIG[event.status] || STATUS_CONFIG.draft;
  const visibilityConfig = VISIBILITY_CONFIG[event.visibility] || VISIBILITY_CONFIG.public;
  const isRegistered = attendee?.status === 'registered' || attendee?.status === 'checked_in' || attendee?.status === 'attended';
  const isCheckedIn = attendee?.status === 'checked_in' || attendee?.status === 'attended';
  const isWaitlisted = attendee?.status === 'waitlisted';
  const canCheckIn = event.status === 'live' && isRegistered && !isCheckedIn;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in">
      <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-in zoom-in-95">
        {/* Header */}
        <div className="relative h-48 overflow-hidden">
          {event.bannerUrl && <img src={event.bannerUrl} alt="" className="w-full h-full object-cover" />}
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-transparent" />
          <div className="absolute bottom-0 left-0 right-0 p-4 flex flex-col gap-2 text-white">
            <div className="flex items-center gap-3 flex-wrap">
              <span className={`px-3 py-1 rounded-full text-sm font-medium ${typeConfig.color} bg-opacity-20 backdrop-blur`}>
                {typeConfig.icon}
                {typeConfig.label}
              </span>
              <span className={`px-3 py-1 rounded-full text-sm font-medium ${statusConfig.color} bg-opacity-20 backdrop-blur`}>
                {statusConfig.icon}
                {statusConfig.label}
              </span>
              <span className="px-3 py-1 rounded-full text-sm font-medium bg-white/20 backdrop-blur">
                {visibilityConfig.icon}
                {visibilityConfig.label}
              </span>
            </div>
            <h2 className="text-2xl font-bold">{event.title}</h2>
          </div>
          <button onClick={onClose} className="absolute top-4 right-4 p-2 bg-white/20 backdrop-blur rounded-full text-white hover:bg-white/30 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Description */}
          <div>
            <h3 className="text-lg font-bold mb-2">{tc("description")}</h3>
            <p className="text-gray-600 whitespace-pre-wrap">{event.description}</p>
          </div>

          {/* Meta Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <MetaItem icon={<Calendar className="w-5 h-5" />} label={tc("date")} value={formatDate(event.scheduledAt)} />
            <MetaItem icon={<Clock className="w-5 h-5" />} label={tc("duration")} value={formatDuration(event.durationMinutes)} />
            <MetaItem icon={<Users className="w-5 h-5" />} label={t("attendees")} value={`${event.currentAttendees}/${event.maxAttendees || '∞'}`} />
            <MetaItem icon={<MapPinIcon className="w-5 h-5" />} label={tc("timeUntil")} value={getTimeUntil(event.scheduledAt)} />
          </div>

          {/* Tags */}
          {event.tags?.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {event.tags.map((tag: string) => (
                <span key={tag} className="px-2 py-1 bg-gray-100 text-gray-700 text-sm rounded-full">{tag}</span>
              ))}
            </div>
          )}

          {/* Host Info */}
          <div className="bg-gray-50 rounded-xl p-4 flex items-center gap-4">
            {event.hostPhotos?.[0] ? (
              <img src={event.hostPhotos[0]} alt="" className="w-12 h-12 rounded-full" />
            ) : (
              <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary text-lg font-medium">
                {event.hostName?.[0]?.toUpperCase()}
              </div>
            )}
            <div>
              <p className="font-semibold text-gray-900">{event.hostName}</p>
              <p className="text-sm text-gray-500">{tc("host")}</p>
            </div>
            {event.hostVerified && <UserCheck className="w-6 h-6 text-green-500 ml-auto" />}
          </div>

          {/* Actions */}
          <div className="flex flex-wrap gap-3 pt-4 border-t">
            {event.status === 'cancelled' || event.status === 'ended' ? (
              <button className="flex-1 btn-secondary" disabled>
                {event.status === 'ended' ? t("ended") : t("cancelled")}
              </button>
            ) : isWaitlisted ? (
              <button className="flex-1 btn-secondary" onClick={() => { onCancelRegistration?.(event.id); onClose(); }}>
                {t("leaveWaitlist")}
              </button>
            ) : isCheckedIn ? (
              <button className="flex-1 btn-primary" disabled>
                <CheckCircle className="w-4 h-4 mr-2" />
                {t("checkedIn")}
              </button>
            ) : isRegistered ? (
              <>
                {canCheckIn && (
                  <button className="flex-1 btn-primary" onClick={() => { onCheckIn?.(event.id); onClose(); }} disabled={checkingIn}>
                    {checkingIn ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Video className="w-4 h-4 mr-2" />}
                    {t("checkIn")}
                  </button>
                )}
                <button className="flex-1 btn-secondary" onClick={() => { onCancelRegistration?.(event.id); onClose(); }}>
                  {t("cancelRegistration")}
                </button>
              </>
            ) : (
              <button className="flex-1 btn-primary" onClick={() => { onRegister?.(event.id); onClose(); }} disabled={registering}>
                {registering ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Ticket className="w-4 h-4 mr-2" />}
                {t("register")}
              </button>
            )}
            <button onClick={onClose} className="btn-secondary px-6">
              {tc("close")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function MetaItem({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="bg-gray-50 rounded-xl p-4">
      <div className="flex items-center gap-2 text-gray-500 mb-1">
        {icon}
        <span className="text-sm font-medium">{label}</span>
      </div>
      <p className="font-semibold text-gray-900">{value}</p>
    </div>
  );
}

// Input components
const inputFieldClass = "w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-900 placeholder-gray-400 focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none transition";
const labelClass = "block text-sm font-medium text-gray-700 mb-1.5";
const btnPrimaryClass = "inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-white font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed";
const btnSecondaryClass = "inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-medium hover:bg-gray-200 transition-colors";

const _InputField = ({ className = "", ...props }: React.InputHTMLAttributes<HTMLInputElement>) => (
  <input className={`${inputFieldClass} ${className}`} {...props} />
);
const _Label = ({ className = "", ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) => (
  <label className={`${labelClass} ${className}`} {...props} />
);
const _ButtonPrimary = ({ className = "", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button className={`${btnPrimaryClass} ${className}`} {...props} />
);
const _ButtonSecondary = ({ className = "", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button className={`${btnSecondaryClass} ${className}`} {...props} />
);
