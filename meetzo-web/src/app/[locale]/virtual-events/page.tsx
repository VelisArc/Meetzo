"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import { Calendar, Clock, MapPin, Users, Star as _Star, Filter as _Filter, Plus, ChevronLeft as _ChevronLeft, ChevronRight as _ChevronRight, CheckCircle, Clock as _ClockIcon, X, Search, Ticket, Video, Gamepad2, Coffee, BookOpen, Music as _Music, Dumbbell, Heart, Sparkles, ArrowRight as _ArrowRight, MessageSquare, Shield, Trophy } from "lucide-react";

/* eslint-disable @next/next/no-img-element -- member-uploaded images come from arbitrary CDN/R2 URLs; next/image would need a remotePatterns entry per host */
interface VirtualEvent {
  id: string;
  hostUid: string;
  hostName: string;
  hostPhotos: string[];
  title: string;
  description: string;
  eventType: string;
  category: string;
  tags: string[];
  startTime: string;
  endTime: string;
  timezone: string;
  maxParticipants: number;
  currentParticipants: number;
  registeredCount: number;
  isPublic: boolean;
  requiresApproval: boolean;
  entryFeeCredits: number;
  minAge?: number;
  maxAge?: number;
  genderPreference: string;
  location?: string;
  thumbnailUrl?: string;
  status: string;
  settings: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  userRegistration?: {
    status: string;
    registeredAt: string;
  } | null;
}

interface EventFilters {
  category: string;
  eventType: string;
  search: string;
  status: string;
  upcomingOnly: boolean;
}

const EVENT_TYPES = [
  { value: "speed_dating", label: "Speed Dating", icon: Heart },
  { value: "mixer", label: "Mixer", icon: Users },
  { value: "workshop", label: "Workshop", icon: BookOpen },
  { value: "watch_party", label: "Watch Party", icon: Video },
  { value: "game_night", label: "Game Night", icon: Gamepad2 },
  { value: "discussion", label: "Discussion", icon: MessageSquare },
  { value: "custom", label: "Custom", icon: Sparkles },
];

const CATEGORIES = [
  { value: "dating", label: "Dating", icon: Heart },
  { value: "social", label: "Social", icon: Users },
  { value: "learning", label: "Learning", icon: BookOpen },
  { value: "entertainment", label: "Entertainment", icon: Video },
  { value: "wellness", label: "Wellness", icon: Dumbbell },
  { value: "professional", label: "Professional", icon: Trophy },
  { value: "hobby", label: "Hobby", icon: Coffee },
  { value: "other", label: "Other", icon: Sparkles },
];

const STATUS_OPTIONS = [
  { value: "all", label: "All" },
  { value: "scheduled", label: "Upcoming" },
  { value: "live", label: "Live Now" },
  { value: "ended", label: "Ended" },
];

export default function VirtualEventsPage() {
  const t = useTranslations("virtualEvents");
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [events, setEvents] = useState<VirtualEvent[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<VirtualEvent | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEventDetail, setShowEventDetail] = useState(false);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [filters, setFilters] = useState<EventFilters>({
    category: "",
    eventType: "",
    search: "",
    status: "scheduled",
    upcomingOnly: true,
  });
  const [createForm, setCreateForm] = useState({
    title: "",
    description: "",
    eventType: "mixer",
    category: "social",
    startTime: "",
    endTime: "",
    timezone: "UTC",
    maxParticipants: 50,
    isPublic: true,
    requiresApproval: false,
    entryFeeCredits: 0,
    tags: "" as string,
    minAge: "",
    maxAge: "",
    genderPreference: "any",
    location: "",
    thumbnailUrl: "",
    settings: {
      allowChat: true,
      allowVideo: true,
      allowScreenShare: false,
      matchmakingEnabled: true,
      icebreakersEnabled: true,
      recordingEnabled: false,
      waitlistEnabled: true,
      reminderMinutes: [1440, 60, 15],
    },
  });

  const fetchEvents = useCallback(async (pageNum = 0, append = false) => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({
        limit: "20",
        offset: String(pageNum * 20),
        status: filters.status,
        upcoming: String(filters.upcomingOnly),
      });
      if (filters.category) params.append("category", filters.category);
      if (filters.eventType) params.append("eventType", filters.eventType);
      if (filters.search) params.append("search", filters.search);

      const res = await apiFetch(`/api/virtual-events?${params}`);
      if (res.ok) {
        const data = await res.json();
        if (append) {
          setEvents(prev => [...prev, ...data.events]);
        } else {
          setEvents(data.events);
        }
        setHasMore(data.hasMore);
        setPage(pageNum);
      }
    } catch (err) {
      console.error("Failed to fetch events:", err);
    } finally {
      setIsLoading(false);
    }
  }, [filters.category, filters.eventType, filters.search, filters.status, filters.upcomingOnly]);

  useEffect(() => {
    fetchEvents(0, false);
  }, [fetchEvents]);

  const handleRegister = async (eventId: string) => {
    try {
      const res = await apiFetch(`/api/virtual-events/${eventId}/register`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        alert(data.status === "waitlisted" ? t("waitlisted") : t("registered"));
        fetchEvents(page, false);
        if (selectedEvent?.id === eventId) {
          const updated = events.find(e => e.id === eventId);
          if (updated) setSelectedEvent({ ...updated, userRegistration: { status: data.status, registeredAt: new Date().toISOString() } });
        }
      } else {
        const err = await res.json();
        alert(err.error || t("registrationFailed"));
      }
    } catch (err) {
      console.error("Registration failed:", err);
    }
  };

  const handleCancel = async (eventId: string) => {
    if (!confirm(t("confirmCancel"))) return;
    try {
      const res = await apiFetch(`/api/virtual-events/${eventId}/register`, { method: "DELETE" });
      if (res.ok) {
        alert(t("cancelled"));
        fetchEvents(page, false);
        if (selectedEvent?.id === eventId) {
          const updated = events.find(e => e.id === eventId);
          if (updated) setSelectedEvent({ ...updated, userRegistration: null });
        }
      }
    } catch (err) {
      console.error("Cancel failed:", err);
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch("/api/virtual-events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...createForm,
          tags: createForm.tags.split(",").map(t => t.trim()).filter(Boolean),
          minAge: createForm.minAge ? parseInt(createForm.minAge) : undefined,
          maxAge: createForm.maxAge ? parseInt(createForm.maxAge) : undefined,
          startTime: new Date(createForm.startTime).toISOString(),
          endTime: new Date(createForm.endTime).toISOString(),
        }),
      });
      if (res.ok) {
        alert(t("eventCreated"));
        setShowCreateModal(false);
        setCreateForm({
          title: "",
          description: "",
          eventType: "mixer",
          category: "social",
          startTime: "",
          endTime: "",
          timezone: "UTC",
          maxParticipants: 50,
          isPublic: true,
          requiresApproval: false,
          entryFeeCredits: 0,
          tags: "",
          minAge: "",
          maxAge: "",
          genderPreference: "any",
          location: "",
          thumbnailUrl: "",
          settings: {
            allowChat: true,
            allowVideo: true,
            allowScreenShare: false,
            matchmakingEnabled: true,
            icebreakersEnabled: true,
            recordingEnabled: false,
            waitlistEnabled: true,
            reminderMinutes: [1440, 60, 15],
          },
        });
        fetchEvents(0, false);
      } else {
        const err = await res.json();
        alert(err.error || t("createFailed"));
      }
    } catch (err) {
      console.error("Create event failed:", err);
    }
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  };

  const formatTimeRange = (start: string, end: string) => {
    const startDate = new Date(start);
    const endDate = new Date(end);
    return `${startDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} - ${endDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  };

  const getEventTypeIcon = (type: string) => {
    const found = EVENT_TYPES.find(t => t.value === type);
    return found ? found.icon : Sparkles;
  };

  const getCategoryIcon = (cat: string) => {
    const found = CATEGORIES.find(c => c.value === cat);
    return found ? found.icon : Sparkles;
  };

  const EventTypeIcon = ({ type, className }: { type: string; className?: string }) => {
    const Icon = getEventTypeIcon(type);
    return <Icon className={className} />;
  };

  const CategoryIcon = ({ category, className }: { category: string; className?: string }) => {
    const Icon = getCategoryIcon(category);
    return <Icon className={className} />;
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case "live": return "bg-green-100 text-green-700";
      case "scheduled": return "bg-blue-100 text-blue-700";
      case "ended": return "bg-gray-100 text-gray-700";
      case "cancelled": return "bg-red-100 text-red-700";
      default: return "bg-gray-100 text-gray-700";
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "live": return t("status.live");
      case "scheduled": return t("status.scheduled");
      case "ended": return t("status.ended");
      case "cancelled": return t("status.cancelled");
      default: return status;
    }
  };

  if (authLoading) {
    return (
      <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
        <div className="text-center">
          <h2 className="text-xl font-semibold text-primary mb-2">{t("signInRequired")}</h2>
          <p className="text-primary/60 mb-4">{t("signInRequiredDesc")}</p>
          <button
            onClick={() => router.push("/auth?returnUrl=/virtual-events")}
            className="px-6 py-3 text-sm font-semibold text-white bg-primary rounded-xl hover:bg-primary/90 transition-colors"
          >
            {t("signIn")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold text-primary flex items-center gap-2">
            <Calendar className="w-10 h-10 text-primary" />
            {t("title")}
          </h1>
          <p className="text-primary/60 mt-1">{t("subtitle")}</p>
        </div>
        <button
          onClick={() => setShowCreateModal(true)}
          className="px-6 py-3 text-sm font-semibold text-white bg-primary rounded-xl hover:bg-primary/90 transition-colors flex items-center gap-2"
        >
          <Plus size={20} />
          {t("createEvent")}
        </button>
      </div>

      {/* Filters */}
      <div className="mb-6 p-4 bg-white border border-primary/10 rounded-xl">
        <div className="flex flex-wrap gap-4 items-end">
          <div className="flex-1 min-w-[200px]">
            <label className="block text-sm font-medium text-primary/70 mb-1">{t("search")}</label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-primary/50" />
              <input
                type="text"
                value={filters.search}
                onChange={(e) => setFilters(prev => ({ ...prev, search: e.target.value }))}
                placeholder={t("searchPlaceholder")}
                className="w-full pl-10 pr-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm"
              />
            </div>
          </div>
          <div className="min-w-[150px]">
            <label className="block text-sm font-medium text-primary/70 mb-1">{t("category")}</label>
            <select
              value={filters.category}
              onChange={(e) => setFilters(prev => ({ ...prev, category: e.target.value }))}
              className="w-full px-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm bg-white"
            >
              <option value="">{t("allCategories")}</option>
              {CATEGORIES.map(cat => (
                <option key={cat.value} value={cat.value}>{cat.label}</option>
              ))}
            </select>
          </div>
          <div className="min-w-[150px]">
            <label className="block text-sm font-medium text-primary/70 mb-1">{t("eventType")}</label>
            <select
              value={filters.eventType}
              onChange={(e) => setFilters(prev => ({ ...prev, eventType: e.target.value }))}
              className="w-full px-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm bg-white"
            >
              <option value="">{t("allTypes")}</option>
              {EVENT_TYPES.map(type => (
                <option key={type.value} value={type.value}>{type.label}</option>
              ))}
            </select>
          </div>
          <div className="min-w-[150px]">
            <label className="block text-sm font-medium text-primary/70 mb-1">{t("statusLabel")}</label>
            <select
              value={filters.status}
              onChange={(e) => setFilters(prev => ({ ...prev, status: e.target.value }))}
              className="w-full px-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm bg-white"
            >
              {STATUS_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={filters.upcomingOnly}
              onChange={(e) => setFilters(prev => ({ ...prev, upcomingOnly: e.target.checked }))}
              className="w-4 h-4 text-primary border-primary/20 rounded focus:ring-primary"
            />
            <span className="text-sm text-primary/70">{t("upcomingOnly")}</span>
          </label>
        </div>
      </div>

      {/* Events Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {events.length === 0 && !isLoading ? (
          <div className="col-span-full text-center py-16">
            <Calendar className="w-16 h-16 text-primary/30 mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-primary mb-2">{t("noEvents")}</h3>
            <p className="text-primary/60">{t("noEventsDesc")}</p>
          </div>
        ) : (
          events.map(event => (
            <article
              key={event.id}
              className="bg-white border border-primary/10 rounded-2xl overflow-hidden hover:shadow-xl hover:border-primary/30 transition-all cursor-pointer"
              onClick={() => { setSelectedEvent(event); setShowEventDetail(true); }}
            >
              <div className="relative h-40 bg-gradient-to-br from-primary/10 to-primary/5">
                {event.thumbnailUrl && (
                  <img src={event.thumbnailUrl} alt="" className="w-full h-full object-cover" />
                )}
                <div className="absolute top-3 right-3">
                  <span className={`px-2 py-1 rounded-full text-xs font-medium ${getStatusColor(event.status)}`}>
                    {getStatusLabel(event.status)}
                  </span>
                </div>
                <div className="absolute bottom-3 left-3 flex gap-2">
                  <span className="px-2 py-1 rounded-full text-xs font-medium bg-white/90 text-primary/70 flex items-center gap-1">
                    <EventTypeIcon type={event.eventType} className="w-3 h-3" />
                    {EVENT_TYPES.find(t => t.value === event.eventType)?.label || event.eventType}
                  </span>
                  <span className="px-2 py-1 rounded-full text-xs font-medium bg-white/90 text-primary/70 flex items-center gap-1">
                    <CategoryIcon category={event.category} className="w-3 h-3" />
                    {CATEGORIES.find(c => c.value === event.category)?.label || event.category}
                  </span>
                </div>
              </div>
              <div className="p-4">
                <h3 className="font-semibold text-primary mb-2 line-clamp-2">{event.title}</h3>
                <p className="text-sm text-primary/60 mb-3 line-clamp-2">{event.description}</p>
                <div className="space-y-2 text-sm text-primary/70">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4" />
                    <span>{formatDate(event.startTime)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4" />
                    <span>{formatTimeRange(event.startTime, event.endTime)}</span>
                  </div>
                  {event.location && (
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4" />
                      <span className="truncate">{event.location}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4" />
                    <span>{event.currentParticipants}/{event.maxParticipants} {t("spots")}</span>
                    <div className="ml-2 h-2 flex-1 bg-primary/10 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-primary rounded-full transition-all"
                        style={{ width: `${Math.min(100, (event.currentParticipants / event.maxParticipants) * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
                {event.entryFeeCredits > 0 && (
                  <div className="mt-3 flex items-center gap-2 text-sm">
                    <Ticket className="w-4 h-4" />
                    <span className="font-medium text-amber-600">{event.entryFeeCredits} {t("credits")}</span>
                  </div>
                )}
                {event.tags.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1">
                    {event.tags.slice(0, 4).map(tag => (
                      <span key={tag} className="px-2 py-0.5 text-xs bg-primary/10 text-primary/70 rounded-full">
                        {tag}
                      </span>
                    ))}
                    {event.tags.length > 4 && (
                      <span className="px-2 py-0.5 text-xs bg-primary/10 text-primary/70 rounded-full">
                        +{event.tags.length - 4}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </article>
          ))
        )}
      </div>

      {/* Load More */}
      {hasMore && (
        <div className="text-center mt-8">
          <button
            onClick={() => fetchEvents(page + 1, true)}
            disabled={isLoading}
            className="px-8 py-3 text-sm font-semibold text-primary/70 hover:text-primary hover:bg-primary/5 rounded-xl transition-colors disabled:opacity-50"
          >
            {isLoading ? t("loading") : t("loadMore")}
          </button>
        </div>
      )}

      {/* Create Event Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" onClick={() => setShowCreateModal(false)}>
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="p-6 border-b border-primary/10 flex items-center justify-between sticky top-0 bg-white z-10">
              <h2 className="text-xl font-bold text-primary">{t("createEvent")}</h2>
              <button onClick={() => setShowCreateModal(false)} className="p-2 rounded-xl hover:bg-primary/10 transition-colors">
                <X size={24} />
              </button>
            </div>
            <form onSubmit={handleCreateEvent} className="p-6 space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-primary/70 mb-1">{t("title")} *</label>
                  <input
                    type="text"
                    value={createForm.title}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, title: e.target.value }))}
                    placeholder={t("titlePlaceholder")}
                    required
                    className="w-full px-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm"
                    maxLength={120}
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-primary/70 mb-1">{t("description")} *</label>
                  <textarea
                    value={createForm.description}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, description: e.target.value }))}
                    placeholder={t("descriptionPlaceholder")}
                    required
                    rows={4}
                    className="w-full px-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm"
                    maxLength={5000}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-primary/70 mb-1">{t("eventType")} *</label>
                  <select
                    value={createForm.eventType}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, eventType: e.target.value }))}
                    className="w-full px-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm bg-white"
                  >
                    {EVENT_TYPES.map(type => (
                      <option key={type.value} value={type.value}>{type.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-primary/70 mb-1">{t("category")} *</label>
                  <select
                    value={createForm.category}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, category: e.target.value }))}
                    className="w-full px-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm bg-white"
                  >
                    {CATEGORIES.map(cat => (
                      <option key={cat.value} value={cat.value}>{cat.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-primary/70 mb-1">{t("startTime")} *</label>
                  <input
                    type="datetime-local"
                    value={createForm.startTime}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, startTime: e.target.value }))}
                    required
                    min={new Date(Date.now() + 5 * 60000).toISOString().slice(0, 16)}
                    className="w-full px-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-primary/70 mb-1">{t("endTime")} *</label>
                  <input
                    type="datetime-local"
                    value={createForm.endTime}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, endTime: e.target.value }))}
                    required
                    min={new Date(Date.now() + 10 * 60000).toISOString().slice(0, 16)}
                    className="w-full px-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-primary/70 mb-1">{t("maxParticipants")} *</label>
                  <input
                    type="number"
                    value={createForm.maxParticipants}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, maxParticipants: parseInt(e.target.value) || 50 }))}
                    min={2}
                    max={1000}
                    required
                    className="w-full px-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-primary/70 mb-1">{t("entryFeeCredits")}</label>
                  <input
                    type="number"
                    value={createForm.entryFeeCredits}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, entryFeeCredits: parseInt(e.target.value) || 0 }))}
                    min={0}
                    max={10000}
                    className="w-full px-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-primary/70 mb-1">{t("tags")}</label>
                  <input
                    type="text"
                    value={createForm.tags}
                    onChange={(e) => setCreateForm(prev => ({ ...prev, tags: e.target.value }))}
                    placeholder={t("tagsPlaceholder")}
                    className="w-full px-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm"
                  />
                </div>
              </div>

              <div className="border-t border-primary/10 pt-6">
                <h3 className="font-semibold text-primary mb-4">{t("advancedSettings")}</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createForm.isPublic}
                      onChange={(e) => setCreateForm(prev => ({ ...prev, isPublic: e.target.checked }))}
                      className="w-4 h-4 text-primary border-primary/20 rounded focus:ring-primary"
                    />
                    <span className="text-sm text-primary/70">{t("isPublic")}</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createForm.requiresApproval}
                      onChange={(e) => setCreateForm(prev => ({ ...prev, requiresApproval: e.target.checked }))}
                      className="w-4 h-4 text-primary border-primary/20 rounded focus:ring-primary"
                    />
                    <span className="text-sm text-primary/70">{t("requiresApproval")}</span>
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-primary/10">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-6 py-2.5 text-sm font-medium text-primary/70 hover:text-primary hover:bg-primary/5 rounded-xl transition-colors"
                >
                  {t("cancel")}
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 text-sm font-semibold text-white bg-primary rounded-xl hover:bg-primary/90 transition-colors"
                >
                  {t("createEvent")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Event Detail Modal */}
      {showEventDetail && selectedEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" onClick={() => { setShowEventDetail(false); setSelectedEvent(null); }}>
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white rounded-2xl shadow-xl" onClick={e => e.stopPropagation()}>
            <div className="relative h-48 bg-gradient-to-br from-primary/10 to-primary/5">
              {selectedEvent.thumbnailUrl && (
                <img src={selectedEvent.thumbnailUrl} alt="" className="w-full h-full object-cover" />
              )}
              <div className="absolute top-4 right-4">
                <span className={`px-3 py-1 rounded-full text-sm font-medium ${getStatusColor(selectedEvent.status)}`}>
                  {getStatusLabel(selectedEvent.status)}
                </span>
              </div>
              <button
                onClick={() => { setShowEventDetail(false); setSelectedEvent(null); }}
                className="absolute top-4 left-4 p-2 rounded-full bg-white/90 hover:bg-white transition-colors shadow"
              >
                <X size={24} />
              </button>
            </div>
            <div className="p-6 space-y-6">
              <div>
                <div className="flex flex-wrap gap-2 mb-3">
                  <span className="px-3 py-1 rounded-full text-sm font-medium bg-primary/10 text-primary/70 flex items-center gap-1">
                    <EventTypeIcon type={selectedEvent.eventType} className="w-4 h-4" />
                    {EVENT_TYPES.find(t => t.value === selectedEvent.eventType)?.label || selectedEvent.eventType}
                  </span>
                  <span className="px-3 py-1 rounded-full text-sm font-medium bg-primary/10 text-primary/70 flex items-center gap-1">
                    <CategoryIcon category={selectedEvent.category} className="w-4 h-4" />
                    {CATEGORIES.find(c => c.value === selectedEvent.category)?.label || selectedEvent.category}
                  </span>
                  {selectedEvent.entryFeeCredits > 0 && (
                    <span className="px-3 py-1 rounded-full text-sm font-medium bg-amber/10 text-amber-700 flex items-center gap-1">
                      <Ticket className="w-4 h-4" />
                      {selectedEvent.entryFeeCredits} {t("credits")}
                    </span>
                  )}
                </div>
                <h2 className="text-2xl font-bold text-primary mb-2">{selectedEvent.title}</h2>
                <p className="text-primary/60">{selectedEvent.description}</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-primary/5 rounded-xl">
                <div className="flex items-center gap-3">
                  <div className="p-3 rounded-xl bg-white">
                    <Calendar className="w-6 h-6 text-primary" />
                  </div>
                  <div>
                    <p className="text-sm text-primary/60">{t("dateTime")}</p>
                    <p className="font-medium text-primary">{formatDate(selectedEvent.startTime)} · {formatTimeRange(selectedEvent.startTime, selectedEvent.endTime)}</p>
                  </div>
                </div>
                {selectedEvent.location && (
                  <div className="flex items-center gap-3">
                    <div className="p-3 rounded-xl bg-white">
                      <MapPin className="w-6 h-6 text-primary" />
                    </div>
                    <div>
                      <p className="text-sm text-primary/60">{t("location")}</p>
                      <p className="font-medium text-primary truncate">{selectedEvent.location}</p>
                    </div>
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <div className="p-3 rounded-xl bg-white">
                    <Users className="w-6 h-6 text-primary" />
                  </div>
                  <div>
                    <p className="text-sm text-primary/60">{t("capacity")}</p>
                    <p className="font-medium text-primary">{selectedEvent.currentParticipants}/{selectedEvent.maxParticipants} {t("spots")}</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="p-3 rounded-xl bg-white">
                    <Shield className="w-6 h-6 text-primary" />
                  </div>
                  <div>
                    <p className="text-sm text-primary/60">{t("host")}</p>
                    <p className="font-medium text-primary">{selectedEvent.hostName}</p>
                  </div>
                </div>
              </div>

              {selectedEvent.tags.length > 0 && (
                <div>
                  <h3 className="font-semibold text-primary mb-2">{t("tags")}</h3>
                  <div className="flex flex-wrap gap-2">
                    {selectedEvent.tags.map(tag => (
                      <span key={tag} className="px-3 py-1 rounded-full text-sm bg-primary/10 text-primary/70">
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-4 border-t border-primary/10 flex gap-3">
                {selectedEvent.userRegistration ? (
                  <>
                    <span className="flex-1 px-4 py-3 rounded-xl bg-green-100 text-green-700 text-center font-medium flex items-center justify-center gap-2">
                      <CheckCircle className="w-5 h-5" />
                      {selectedEvent.userRegistration.status === "waitlisted" ? t("waitlisted") : t("registered")}
                    </span>
                    <button
                      onClick={() => handleCancel(selectedEvent.id)}
                      className="px-6 py-3 rounded-xl bg-red-100 text-red-700 font-medium hover:bg-red-200 transition-colors"
                    >
                      {t("cancelRegistration")}
                    </button>
                  </>
                ) : (
                  <>
                    {selectedEvent.status === "scheduled" && new Date(selectedEvent.startTime) > new Date() && selectedEvent.currentParticipants < selectedEvent.maxParticipants ? (
                      <button
                        onClick={() => handleRegister(selectedEvent.id)}
                        className="flex-1 px-6 py-3 rounded-xl bg-primary text-white font-medium hover:bg-primary/90 transition-colors"
                      >
                        {selectedEvent.entryFeeCredits > 0 ? `${t("register")} (${selectedEvent.entryFeeCredits} ${t("credits")})` : t("register")}
                      </button>
                    ) : selectedEvent.status === "live" ? (
                      <button className="flex-1 px-6 py-3 rounded-xl bg-green-500 text-white font-medium" disabled>
                        {t("joinNow")}
                      </button>
                    ) : (
                      <button className="flex-1 px-6 py-3 rounded-xl bg-gray-100 text-gray-500 font-medium" disabled>
                        {t("registrationClosed")}
                      </button>
                    )}
                    {selectedEvent.status === "scheduled" && new Date(selectedEvent.startTime) > new Date() && selectedEvent.currentParticipants >= selectedEvent.maxParticipants && selectedEvent.settings.waitlistEnabled && (
                      <button
                        type="button"
                        onClick={() => handleRegister(selectedEvent.id)}
                        className="px-6 py-3 rounded-xl bg-amber-100 text-amber-700 font-medium hover:bg-amber-200 transition-colors"
                      >
                        {t("joinWaitlist")}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}