"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Clock3,
  Crop,
  Eye,
  Globe,
  ImagePlus,
  LoaderCircle,
  MessageCircle,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Trash2,
  Type,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import StoryFrameControls from "@/components/StoryFrameControls";
import {
  defaultStoryFrame,
  hasStoryFrameEdits,
  STORY_FILTER_CSS,
  type StoryFrame,
  type StoryPhotoFilter,
} from "@/lib/storyFrame";
import { useRouter } from "@/i18n/navigation";
import { apiFetch } from "@/lib/database";
import { getApiUrl } from "@/lib/api";
import { useHardwareBack } from "@/lib/hardwareBack";
import { useAuth } from "@/components/AuthProvider";
import { useOnboarding } from "@/components/onboarding";
import { Loading } from "@/components/Loading";
import ProfileImage from "@/components/ProfileImage";
import { useAppStore } from "@/lib/store";
import {
  createMomentStory,
  MomentsApiError,
  deleteMomentStory,
  getMomentCloseFriends,
  getMomentStoryMediaBlob,
  getMomentStories,
  getMomentStoryReplies,
  getMomentStoryViews,
  markMomentStoryViewed,
  parseMomentPhotos,
  replyToMomentStory,
  saveMomentCloseFriends,
  updateMomentStory,
  uploadMomentStoryPhoto,
  uploadMomentVideo,
  type MomentSticker,
  type StoryVideoEdits,
  type MomentCloseFriendCandidate,
  type MomentReceivedReply,
  type MomentStory,
  type MomentStoryViewer,
  type MomentTextOverlay,
  type MomentVisibility,
} from "@/lib/moments";

interface StoryGroup {
  uid: string;
  stories: MomentStory[];
}

type StudioSelection = { kind: "text"; index: number } | { kind: "sticker"; index: number } | null;
type StudioTab = "media" | "filter" | "text" | "stickers";

const STORY_SWATCHES = ["#ffffff", "#111827", "#fb7185", "#f59e0b", "#10b981", "#38bdf8", "#a855f7", "#ec4899"];
const PHOTO_FILTER_OPTIONS: { id: StoryPhotoFilter; labelKey: "filterOriginal" | "filterWarm" | "filterVivid" | "filterCool" | "filterMono" | "filterFade" }[] = [
  { id: "original", labelKey: "filterOriginal" },
  { id: "warm", labelKey: "filterWarm" },
  { id: "vivid", labelKey: "filterVivid" },
  { id: "cool", labelKey: "filterCool" },
  { id: "mono", labelKey: "filterMono" },
  { id: "fade", labelKey: "filterFade" },
];

const storyStickerOptions = [
  { id: "heart", glyph: "❤️" }, { id: "sparkles", glyph: "✨" }, { id: "star", glyph: "⭐" },
  { id: "laugh", glyph: "😂" }, { id: "fire", glyph: "🔥" }, { id: "clap", glyph: "👏" },
  { id: "flower", glyph: "🌸" }, { id: "party", glyph: "🎉" },
];

function storyPhoto(story: MomentStory): string | null {
  return parseMomentPhotos(story.user_photos)[0] || null;
}

function storyStickerGlyph(stickerId: string): string {
  return storyStickerOptions.find((sticker) => sticker.id === stickerId)?.glyph || stickerId;
}

function overlayTextStyle(overlay: MomentTextOverlay): { className: string; backgroundColor?: string; fontSizePx: number } {
  const fontSizePx = overlay.animation === "sm" ? 15 : overlay.animation === "lg" ? 24 : 19;
  const styleKey = overlay.font || "classic";
  if (styleKey === "bold") {
    return {
      className: "font-black uppercase tracking-wide drop-shadow-[0_3px_10px_rgba(0,0,0,0.9)]",
      fontSizePx,
    };
  }
  if (styleKey === "pill") {
    const isDark = overlay.color.toLowerCase() === "#111827";
    return {
      className: "rounded-xl px-3 py-1 font-bold shadow-lg",
      backgroundColor: isDark ? "rgba(255,255,255,0.92)" : "rgba(15,23,42,0.78)",
      fontSizePx,
    };
  }
  return {
    className: "font-extrabold drop-shadow-[0_2px_8px_rgba(0,0,0,0.88)]",
    fontSizePx,
  };
}

function MomentImage({
  story, alt, priority = false, mode = "cover", muted = true, paused = false, loop = true,
  onEnded, onVideoDuration, onVideoProgress, onAutoMuted, onReady,
}: {
  story: MomentStory;
  alt: string;
  priority?: boolean;
  mode?: "cover" | "contain";
  muted?: boolean;
  paused?: boolean;
  loop?: boolean;
  onEnded?: () => void;
  onVideoDuration?: (durationSec: number) => void;
  onVideoProgress?: (progress: number) => void;
  onAutoMuted?: () => void;
  onReady?: () => void;
}) {
  const common = useTranslations("common");
  const isVideo = story.media_type === "video" && priority;
  const mediaPath = !priority && story.media_type === "video"
    ? story.thumbnail_url || storyPhoto(story)
    : story.media_url;
  const protectedMedia = Boolean(mediaPath?.startsWith("/api/stories/"));
  const anchor = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const onAutoMutedRef = useRef(onAutoMuted);
  useEffect(() => { onAutoMutedRef.current = onAutoMuted; }, [onAutoMuted]);
  const [visible, setVisible] = useState(priority);
  const [objectUrl, setObjectUrl] = useState("");
  const [useBlob, setUseBlob] = useState(false);
  const [buffering, setBuffering] = useState(isVideo);
  const [streamRetry, setStreamRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const download = Boolean(mediaPath) && protectedMedia && (!isVideo || useBlob);

  useEffect(() => {
    const node = anchor.current;
    if (!node || visible) return;
    if (typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "160px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!download || !visible || !mediaPath) return;
    let url = "";
    const controller = new AbortController();
    void apiFetch(mediaPath, { signal: controller.signal }, 0).then(async (response) => {
      if (!response.ok) throw new Error("story_media_unavailable");
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setObjectUrl(url);
    }).catch(() => { if (!controller.signal.aborted) { setBuffering(false); setFailed(true); } });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [download, visible, mediaPath, retry]);

  const src = download ? objectUrl : protectedMedia && mediaPath ? getApiUrl(mediaPath) : mediaPath;
  useEffect(() => {
    const player = video.current;
    if (!player || !isVideo || !src) return;
    player.muted = muted;
    if (paused) {
      player.pause();
      return;
    }
    const playAttempt = player.play();
    if (playAttempt && typeof playAttempt.catch === "function") {
      playAttempt.catch((err: unknown) => {
        const name = err && typeof err === "object" && "name" in err ? String((err as { name?: unknown }).name) : "";
        if (name === "NotAllowedError" && !player.muted) {
          player.muted = true;
          onAutoMutedRef.current?.();
          void player.play().catch(() => {});
        }
      });
    }
  }, [paused, src, muted, isVideo]);

  function onError() {
    if (isVideo && protectedMedia && !useBlob) {
      if (streamRetry < 1) {
        setBuffering(true);
        setStreamRetry((value) => value + 1);
      } else {
        setBuffering(true);
        setUseBlob(true);
      }
    } else {
      setBuffering(false);
      setFailed(true);
    }
  }

  function handleVideoReady(el: HTMLVideoElement, requireFrameCheck: boolean) {
    if (el.videoWidth === 0 || el.videoHeight === 0) {
      if (requireFrameCheck) onError();
      return;
    }
    setBuffering(false);
    onReady?.();
  }

  const fitClass = mode === "contain" ? "object-contain" : "object-cover";
  const posterUrl = isVideo && story.thumbnail_url && !story.thumbnail_url.startsWith("/api/stories/")
    ? getApiUrl(story.thumbnail_url)
    : undefined;
  return <div ref={anchor} className="absolute inset-0 bg-[#17141a]">
    {failed && priority ? <button type="button" onClick={() => {
      setFailed(false);
      setBuffering(isVideo);
      setUseBlob(false);
      setStreamRetry(0);
      setObjectUrl("");
      setRetry((value) => value + 1);
    }} className="absolute left-1/2 top-1/2 z-20 min-h-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white px-4 text-sm font-semibold text-primary">
      {common("retry")}
    </button> : !failed && src ? isVideo ? (
      <>
        <video key={`${src}:${streamRetry}:${retry}`}
          ref={video}
          src={src}
          poster={posterUrl}
          crossOrigin={protectedMedia && !useBlob ? "use-credentials" : undefined}
          autoPlay={!paused}
          preload={priority ? "auto" : "metadata"}
          muted={muted}
          loop={loop}
          playsInline
          onCanPlay={(event) => handleVideoReady(event.currentTarget, false)}
          onPlaying={(event) => handleVideoReady(event.currentTarget, true)}
          onWaiting={() => setBuffering(true)}
          onStalled={() => setBuffering(true)}
          onLoadedMetadata={(event) => {
            const duration = event.currentTarget.duration;
            if (Number.isFinite(duration) && duration >= 1) onVideoDuration?.(duration);
          }}
          onTimeUpdate={(event) => {
            const el = event.currentTarget;
            if (el.videoWidth > 0 && el.readyState >= 2) setBuffering(false);
            if (Number.isFinite(el.duration) && el.duration > 0) {
              onVideoProgress?.(Math.min(1, Math.max(0, el.currentTime / el.duration)));
            }
          }}
          onError={onError}
          onEnded={() => {
            onVideoProgress?.(1);
            onEnded?.();
          }}
          aria-label={alt}
          className={`absolute inset-0 z-10 h-full w-full transform-gpu ${fitClass}`}
        />
        {buffering && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <LoaderCircle size={28} className="animate-spin text-white drop-shadow" />
          </div>
        )}
      </>
    ) : <Image key={`${src}:${retry}`} src={src} alt={alt} fill unoptimized priority={priority} onLoad={onReady} onError={onError} className={fitClass} /> : null}
  </div>;
}

function groupStories(stories: MomentStory[], ownUid: string): StoryGroup[] {
  const grouped = new Map<string, MomentStory[]>();
  for (const story of stories) {
    const list = grouped.get(story.uid) || [];
    list.push(story);
    grouped.set(story.uid, list);
  }
  return [...grouped.entries()]
    .map(([uid, items]) => ({ uid, stories: items.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)) }))
    .sort((a, b) => {
      if (a.uid === ownUid) return -1;
      if (b.uid === ownUid) return 1;
      const aUnseen = a.stories.some((story) => !story.viewed);
      const bUnseen = b.stories.some((story) => !story.viewed);
      if (aUnseen !== bUnseen) return aUnseen ? -1 : 1;
      return Date.parse(b.stories[b.stories.length - 1]?.created_at || "") - Date.parse(a.stories[a.stories.length - 1]?.created_at || "");
    });
}

export default function MomentsHub() {
  const t = useTranslations("moments");
  const editor = useTranslations("storyEditor");
  const tc = useTranslations("common");
  const router = useRouter();
  const { user, loading: authLoading, needsOnboarding } = useAuth();
  const { openOnboarding } = useOnboarding();
  const profile = useAppStore((state) => state.profile);

  const [stories, setStories] = useState<MomentStory[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);

  const [composerOpen, setComposerOpen] = useState(false);
  const [closeFriendsOpen, setCloseFriendsOpen] = useState(false);
  const [closeFriendsLoading, setCloseFriendsLoading] = useState(false);
  const [closeFriendsSaving, setCloseFriendsSaving] = useState(false);
  const [closeFriendsError, setCloseFriendsError] = useState(false);
  const [closeFriendCandidates, setCloseFriendCandidates] = useState<MomentCloseFriendCandidate[]>([]);
  const [closeFriendUids, setCloseFriendUids] = useState<string[]>([]);

  const [editingStoryId, setEditingStoryId] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedMediaType, setSelectedMediaType] = useState<"image" | "video" | null>(null);
  const [durationSeconds, setDurationSeconds] = useState<number | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [visibility, setVisibility] = useState<MomentVisibility>("matches");
  const [textOverlays, setTextOverlays] = useState<MomentTextOverlay[]>([]);
  const [stickers, setStickers] = useState<MomentSticker[]>([]);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editorTab, setEditorTab] = useState<StudioTab>("filter");
  const [selectedOverlay, setSelectedOverlay] = useState<StudioSelection>(null);
  const [videoEdits, setVideoEdits] = useState<StoryVideoEdits>({ start: 0, end: 0, muted: false, look: "original" });
  const [sourceLength, setSourceLength] = useState(0);
  const previewVideo = useRef<HTMLVideoElement>(null);
  const storyFileInput = useRef<HTMLInputElement>(null);
  const [frame, setFrame] = useState<StoryFrame>(defaultStoryFrame);
  const [sourceRatio, setSourceRatio] = useState(0);
  const [publishDetail, setPublishDetail] = useState("");
  const [previewPlaying, setPreviewPlaying] = useState(false);

  const editedFrame = hasStoryFrameEdits(frame);
  const cropWidth = 100 - frame.left - frame.right;
  const cropHeight = 100 - frame.top - frame.bottom;
  const cropRatio = ((sourceRatio || 1) * cropWidth) / cropHeight;
  const sideways = frame.rotation % 180 !== 0;
  const outputRatio = sideways ? 1 / cropRatio : cropRatio;
  const previewFilterCss = selectedMediaType === "video"
    ? (videoEdits.look === "mono" ? "grayscale(1)" : videoEdits.look === "warm" ? "sepia(.35) saturate(1.2)" : undefined)
    : STORY_FILTER_CSS[frame.filter || "original"] === "none" ? undefined : STORY_FILTER_CSS[frame.filter || "original"];

  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const postInFlight = useRef(false);
  const selection = useRef(0);
  const [publishFailed, setPublishFailed] = useState(false);
  const [posting, setPosting] = useState(false);

  const [activeGroupUid, setActiveGroupUid] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [viewerMuted, setViewerMuted] = useState(false);
  const [holdPaused, setHoldPaused] = useState(false);
  const [videoDurationSec, setVideoDurationSec] = useState<number | null>(null);
  const [videoProgress, setVideoProgress] = useState(0);
  const handleVideoAutoMuted = useCallback(() => setViewerMuted(true), []);
  const [replyDraft, setReplyDraft] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [replyNotice, setReplyNotice] = useState<string | null>(null);
  const [replyMatchId, setReplyMatchId] = useState<string | null>(null);
  const [repliesOpen, setRepliesOpen] = useState(false);
  const [receivedReplies, setReceivedReplies] = useState<MomentReceivedReply[]>([]);
  const [repliesLoading, setRepliesLoading] = useState(false);
  const [viewsOpen, setViewsOpen] = useState(false);
  const [storyViews, setStoryViews] = useState<MomentStoryViewer[]>([]);
  const [viewsLoading, setViewsLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MomentStory | null>(null);
  const [deleting, setDeleting] = useState(false);

  const groups = useMemo(() => groupStories(stories, user?.uid || ""), [stories, user?.uid]);
  const activeGroup = groups.find((group) => group.uid === activeGroupUid) || null;
  const activeStory = activeGroup?.stories[activeIndex] || null;
  const isOwnStory = Boolean(activeStory && activeStory.uid === user?.uid);
  const ownGroup = groups.find((group) => group.uid === user?.uid) || null;
  const otherGroups = groups.filter((group) => group.uid !== user?.uid);
  const activeStoryId = activeStory?.id || null;
  const activeStoryUid = activeStory?.uid || null;
  const activeStoryViewed = activeStory?.viewed || false;
  const viewedStoryRequestRef = useRef<string | null>(null);
  const [readyStoryId, setReadyStoryId] = useState<string | null>(null);
  const mediaReady = readyStoryId === activeStoryId;

  const viewerPaused = holdPaused || repliesOpen || viewsOpen || Boolean(replyDraft) || Boolean(replyNotice) || Boolean(deleteTarget);

  const storyDurationSec = !activeStory
    ? 7
    : activeStory.media_type === "video"
      ? Math.min(62, Math.max(2, videoDurationSec || activeStory.duration_seconds || 15))
      : 7;

  const closeViewer = useCallback(() => {
    setActiveGroupUid(null);
    setReadyStoryId(null);
    setRepliesOpen(false);
    setViewsOpen(false);
    setHoldPaused(false);
    setVideoDurationSec(null);
    setVideoProgress(0);
    setReplyDraft("");
    setReplyNotice(null);
    setReplyMatchId(null);
  }, []);

  const moveStory = useCallback((direction: -1 | 1) => {
    setReplyNotice(null);
    setReplyMatchId(null);
    setRepliesOpen(false);
    setViewsOpen(false);
    setHoldPaused(false);
    setVideoDurationSec(null);
    setVideoProgress(0);
    const groupIndex = groups.findIndex((group) => group.uid === activeGroupUid);
    const group = groups[groupIndex];
    if (!group) return;
    const nextIndex = activeIndex + direction;
    if (nextIndex >= 0 && nextIndex < group.stories.length) {
      setActiveIndex(nextIndex);
      return;
    }
    const nextGroup = groups[groupIndex + direction];
    if (!nextGroup) {
      setActiveGroupUid(null);
      return;
    }
    setActiveGroupUid(nextGroup.uid);
    setActiveIndex(direction > 0 ? 0 : nextGroup.stories.length - 1);
  }, [activeGroupUid, activeIndex, groups]);

  const loadStories = useCallback(async (signal?: AbortSignal, silent = false) => {
    if (!silent) setLoading(true);
    setLoadFailed(false);
    try {
      const next = await getMomentStories(signal);
      if (!signal?.aborted) setStories(next);
    } catch {
      if (!signal?.aborted) setLoadFailed(true);
    } finally {
      if (!signal?.aborted && !silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace("/auth");
      return;
    }
    const controller = new AbortController();
    void loadStories(controller.signal);
    return () => controller.abort();
  }, [authLoading, user, router, loadStories]);

  useEffect(() => {
    if (!activeStoryId || !mediaReady || !user || activeStoryUid === user.uid || activeStoryViewed || viewedStoryRequestRef.current === activeStoryId) return;
    const storyId = activeStoryId;
    viewedStoryRequestRef.current = storyId;
    setStories((previous) => previous.map((story) => story.id === storyId ? { ...story, viewed: true } : story));
    void markMomentStoryViewed(storyId).catch(() => {
      if (viewedStoryRequestRef.current === storyId) viewedStoryRequestRef.current = null;
      setStories((previous) => previous.map((story) => story.id === storyId ? { ...story, viewed: false } : story));
    });
  }, [activeStoryId, activeStoryUid, activeStoryViewed, mediaReady, user]);

  // Pause-resumable countdown timer for active story (images advance cleanly after 7s;
  // videos advance on natural `onEnded` or max duration safety timer).
  const remainingMsRef = useRef<number>(7000);
  const lastStoryTimerIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeStoryId) {
      lastStoryTimerIdRef.current = null;
      return;
    }
    if (lastStoryTimerIdRef.current !== activeStoryId) {
      lastStoryTimerIdRef.current = activeStoryId;
      remainingMsRef.current = storyDurationSec * 1000;
    }
  }, [activeStoryId, storyDurationSec]);

  useEffect(() => {
    if (!activeStoryId || !mediaReady || viewerPaused) return;
    if (activeStory?.media_type === "video") return;
    const startedAt = Date.now();
    const waitMs = Math.max(250, remainingMsRef.current);
    const timer = window.setTimeout(() => moveStory(1), waitMs);
    return () => {
      window.clearTimeout(timer);
      const elapsed = Date.now() - startedAt;
      remainingMsRef.current = Math.max(0, remainingMsRef.current - elapsed);
    };
  }, [activeStoryId, activeStory?.media_type, mediaReady, viewerPaused, moveStory]);

  useEffect(() => {
    if (!repliesOpen || !activeStoryId || !isOwnStory) return;
    const controller = new AbortController();
    setReceivedReplies([]);
    setRepliesLoading(true);
    void getMomentStoryReplies(activeStoryId, controller.signal)
      .then(setReceivedReplies)
      .catch(() => setReceivedReplies([]))
      .finally(() => { if (!controller.signal.aborted) setRepliesLoading(false); });
    return () => controller.abort();
  }, [repliesOpen, activeStoryId, isOwnStory]);

  useEffect(() => {
    if (!viewsOpen || !activeStoryId || !isOwnStory) return;
    const controller = new AbortController();
    setStoryViews([]);
    setViewsLoading(true);
    void getMomentStoryViews(activeStoryId, controller.signal)
      .then(setStoryViews)
      .catch(() => setStoryViews([]))
      .finally(() => { if (!controller.signal.aborted) setViewsLoading(false); });
    return () => controller.abort();
  }, [viewsOpen, activeStoryId, isOwnStory]);

  const openGroup = (group: StoryGroup, startIndex?: number) => {
    const index = typeof startIndex === "number"
      ? Math.max(0, Math.min(group.stories.length - 1, startIndex))
      : group.uid === user?.uid
        ? Math.max(0, group.stories.length - 1)
        : Math.max(0, group.stories.findIndex((story) => !story.viewed));
    setActiveGroupUid(group.uid);
    setActiveIndex(index);
    setVideoDurationSec(null);
    setVideoProgress(0);
    setHoldPaused(false);
    setReplyNotice(null);
    setReplyMatchId(null);
    setReplyDraft("");
    setRepliesOpen(false);
    setViewsOpen(false);
  };

  const setMediaFile = (file: File | undefined) => {
    if (!file || postInFlight.current) return;
    const selectionId = ++selection.current;
    setFrame(defaultStoryFrame);
    setSourceRatio(0);
    setMediaError(null);
    setSelectedOverlay(null);

    const fileName = file.name;
    const types: [RegExp, string][] = [
      [/\.jpe?g$/i, "image/jpeg"], [/\.png$/i, "image/png"], [/\.webp$/i, "image/webp"],
      [/\.gif$/i, "image/gif"], [/\.mp4$/i, "video/mp4"], [/\.mov$/i, "video/quicktime"],
      [/\.webm$/i, "video/webm"], [/\.3gp$/i, "video/3gpp"],
    ];
    let mime = file.type.toLowerCase().split(";")[0];
    if (mime === "image/jpg") mime = "image/jpeg";
    if (!mime) mime = types.find(([pattern]) => pattern.test(fileName))?.[1] || "";
    if (mime && file.type !== mime) {
      file = new File([file], file.name, { type: mime, lastModified: file.lastModified });
    }
    const selected = file;
    const isVideo = mime.startsWith("video/");
    if (!isVideo && !mime.startsWith("image/")) {
      setMediaError(t("imageRequired"));
      setComposerOpen(true);
      return;
    }
    if (isVideo && !["video/mp4", "video/quicktime", "video/webm", "video/3gpp"].includes(mime)) {
      setMediaError(t("videoUnsupported"));
      setComposerOpen(true);
      return;
    }
    if (isVideo && file.size > 45_000_000) {
      setMediaError(t("videoTooLarge"));
      setComposerOpen(true);
      return;
    }
    if (!isVideo && file.size > 14 * 1024 * 1024) {
      setMediaError(t("imageTooLarge"));
      setComposerOpen(true);
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    if (isVideo) {
      const probe = document.createElement("video");
      probe.preload = "metadata";
      probe.onloadedmetadata = () => {
        const seconds = probe.duration;
        probe.removeAttribute("src");
        probe.load();
        if (selectionId !== selection.current) {
          URL.revokeObjectURL(nextUrl);
          return;
        }
        if (!Number.isFinite(seconds) || seconds < 1.5 || seconds > 62) {
          URL.revokeObjectURL(nextUrl);
          setMediaError(t("videoTooLong"));
          setComposerOpen(true);
          return;
        }
        setPreviewUrl((previous) => {
          if (previous?.startsWith("blob:")) URL.revokeObjectURL(previous);
          return nextUrl;
        });
        setSelectedFile(selected);
        setSelectedMediaType("video");
        setComposerOpen(true);
        setEditorOpen(true);
        setDurationSeconds(Math.ceil(seconds));
        const length = Math.floor(seconds * 10) / 10;
        setSourceLength(length);
        setVideoEdits({ start: 0, end: length, muted: false, look: "original" });
        setEditorTab("media");
      };
      probe.onerror = () => {
        URL.revokeObjectURL(nextUrl);
        if (selectionId === selection.current) {
          setMediaError(t("videoUnsupported"));
          setComposerOpen(true);
        }
      };
      probe.src = nextUrl;
      return;
    }
    setPreviewUrl((previous) => {
      if (previous?.startsWith("blob:")) URL.revokeObjectURL(previous);
      return nextUrl;
    });
    setSelectedFile(file);
    setSelectedMediaType("image");
    setDurationSeconds(null);
    setComposerOpen(true);
    setEditorOpen(true);
    setEditorTab("filter");
  };

  const closeComposer = () => {
    selection.current++;
    setEditorOpen(false);
    setSelectedOverlay(null);
    setFrame(defaultStoryFrame);
    setVideoEdits({ start: 0, end: 0, muted: false, look: "original" });
    setPublishFailed(false);
    setPublishDetail("");
    setUploadProgress(null);
    if (previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setSelectedFile(null);
    setSelectedMediaType(null);
    setDurationSeconds(null);
    setEditingStoryId(null);
    setMediaError(null);
    setCaption("");
    setVisibility("matches");
    setTextOverlays([]);
    setStickers([]);
    setComposerOpen(false);
  };

  const openStoryEditor = async (story: MomentStory) => {
    if (previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    let nextPreview = story.media_url;
    if (story.media_url.startsWith("/api/stories/")) {
      try { nextPreview = URL.createObjectURL(await getMomentStoryMediaBlob(story.id)); }
      catch { setNotice({ text: t("storyUpdateFailed"), error: true }); return; }
    }
    setSelectedFile(null);
    setSelectedMediaType(story.media_type);
    setDurationSeconds(story.duration_seconds);
    setPreviewUrl(nextPreview);
    setMediaError(null);
    setEditingStoryId(story.id);
    setCaption(story.caption);
    setVisibility(story.visibility);
    setTextOverlays(story.text_overlays);
    setStickers(story.stickers);
    setSelectedOverlay(null);
    setComposerOpen(true);
    setEditorOpen(true);
    setEditorTab("text");
  };

  const openComposer = () => {
    if (needsOnboarding) {
      openOnboarding();
      return;
    }
    selection.current++;
    if (previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setSelectedFile(null);
    setSelectedMediaType(null);
    setDurationSeconds(null);
    setEditingStoryId(null);
    setMediaError(null);
    setCaption("");
    setVisibility("matches");
    setTextOverlays([]);
    setStickers([]);
    setSelectedOverlay(null);
    setEditorOpen(false);
    setComposerOpen(true);
  };

  const addTextOverlay = () => {
    setTextOverlays((previous) => {
      if (previous.length >= 5) return previous;
      const nextIndex = previous.length;
      setSelectedOverlay({ kind: "text", index: nextIndex });
      return [
        ...previous,
        {
          text: "",
          x: 50,
          y: Math.min(72, 28 + nextIndex * 11),
          color: "#ffffff",
          font: "classic",
          animation: "md",
        },
      ];
    });
  };

  const addStickerItem = (stickerId: string) => {
    setStickers((previous) => {
      if (previous.length >= 8) return previous;
      const nextIndex = previous.length;
      setSelectedOverlay({ kind: "sticker", index: nextIndex });
      return [
        ...previous,
        {
          stickerId,
          x: 30 + ((nextIndex * 13) % 45),
          y: 45 + ((nextIndex * 9) % 28),
          scale: 1,
          rotation: 0,
        },
      ];
    });
  };

  const postStory = async () => {
    if (!user || posting || (!selectedFile && !(editingStoryId && previewUrl)) || (visibility === "close_friends" && closeFriendUids.length === 0)) return;
    if (editingStoryId && visibility === "close_friends" && !selectedFile) {
      const existingStory = stories.find((story) => story.id === editingStoryId);
      if (existingStory?.media_type === "image" && !existingStory.media_url.startsWith("/api/stories/")) {
        setMediaError(t("imageRequired"));
        return;
      }
    }
    if (editingStoryId && visibility !== "close_friends" && !selectedFile) {
      const existingStory = stories.find((story) => story.id === editingStoryId);
      if (existingStory?.visibility === "close_friends" && existingStory.media_type === "image") {
        setMediaError(t("reuploadForAudience"));
        return;
      }
    }
    if (postInFlight.current) return;
    postInFlight.current = true;
    selection.current++;
    setPosting(true);
    const postDuration = selectedFile && videoEdits.end ? Math.max(1, Math.ceil(videoEdits.end - videoEdits.start)) : durationSeconds;
    setPublishFailed(false);
    setPublishDetail("");
    setUploadProgress(selectedFile ? 0 : null);
    setNotice(null);
    try {
      const mediaUrl = selectedFile
        ? selectedMediaType === "video"
          ? await uploadMomentVideo(
              selectedFile,
              setUploadProgress,
              videoEdits.start || videoEdits.end < sourceLength || videoEdits.muted || videoEdits.look !== "original" || editedFrame
                ? { ...videoEdits, frame }
                : undefined
            )
          : await uploadMomentStoryPhoto(selectedFile, setUploadProgress, frame)
        : previewUrl;
      if (!mediaUrl) throw new Error("upload_failed");
      const cleanOverlays = textOverlays.filter((overlay) => overlay.text.trim());
      const wasEditing = Boolean(editingStoryId);
      if (editingStoryId) {
        await updateMomentStory(editingStoryId, {
          ...(selectedFile ? { mediaUrl, mediaType: selectedMediaType || "image", durationSeconds: selectedMediaType === "video" ? postDuration : null } : {}),
          caption: caption.trim(), visibility, textOverlays: cleanOverlays, stickers,
        });
      } else {
        await createMomentStory({
          mediaUrl,
          mediaType: selectedMediaType || "image",
          durationSeconds: selectedMediaType === "video" ? postDuration : undefined,
          caption: caption.trim(),
          visibility,
          textOverlays: cleanOverlays,
          stickers,
        });
      }
      closeComposer();
      await loadStories(undefined, true);
      setNotice({ text: t(wasEditing ? "storyUpdated" : "posted") });
    } catch (error) {
      setPublishFailed(true);
      setUploadProgress(null);
      const detail = error instanceof MomentsApiError ? error.detail || "" : "";
      setPublishDetail(detail);
      setNotice({ text: detail || t(editingStoryId ? "storyUpdateFailed" : "postFailed"), error: true });
    } finally {
      postInFlight.current = false;
      setPosting(false);
    }
  };

  const openCloseFriends = async () => {
    if (needsOnboarding) {
      openOnboarding();
      return;
    }
    setCloseFriendsOpen(true);
    setCloseFriendsLoading(true);
    setCloseFriendsError(false);
    try {
      const data = await getMomentCloseFriends();
      const eligible = new Set(data.candidates.map((candidate) => candidate.uid));
      setCloseFriendCandidates(data.candidates);
      setCloseFriendUids(data.friendUids.filter((uid) => eligible.has(uid)));
    } catch {
      setCloseFriendsError(true);
    } finally {
      setCloseFriendsLoading(false);
    }
  };

  const saveCloseFriends = async () => {
    if (closeFriendsSaving) return;
    setCloseFriendsSaving(true);
    setCloseFriendsError(false);
    try {
      const saved = await saveMomentCloseFriends(closeFriendUids);
      setCloseFriendUids(saved);
      setCloseFriendsOpen(false);
      setNotice({ text: t("closeFriendsSaved") });
    } catch {
      setCloseFriendsError(true);
    } finally {
      setCloseFriendsSaving(false);
    }
  };

  const sendReply = async (text: string, type: "text" | "emoji" = "text") => {
    if (!activeStory || !text.trim() || sendingReply) return;
    setSendingReply(true);
    setReplyNotice(null);
    setReplyMatchId(null);
    try {
      const result = await replyToMomentStory(activeStory.id, text.trim(), type);
      setReplyDraft("");
      setReplyMatchId(result.matchId);
      setReplyNotice(t("replySent"));
      setStories((previous) => previous.map((story) => story.id === activeStory.id ? { ...story, reply_count: story.reply_count + 1 } : story));
    } catch {
      setReplyNotice(t("replyFailed"));
    } finally {
      setSendingReply(false);
    }
  };

  const removeStory = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteMomentStory(deleteTarget.id);
      setStories((previous) => previous.filter((story) => story.id !== deleteTarget.id));
      setActiveGroupUid(null);
      setDeleteTarget(null);
      setNotice({ text: t("storyDeleted") });
    } catch {
      setNotice({ text: t("deleteFailed"), error: true });
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => {
    if (!composerOpen && !activeStoryId && !deleteTarget) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [composerOpen, activeStoryId, deleteTarget]);

  useEffect(() => {
    return () => {
      if (previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useHardwareBack(Boolean(deleteTarget), () => setDeleteTarget(null));
  useHardwareBack(composerOpen && !deleteTarget && !posting, () => editorOpen ? setEditorOpen(false) : closeComposer());
  useHardwareBack(Boolean(activeStory) && !deleteTarget && !composerOpen, closeViewer);

  if (authLoading || !user || (loading && !stories.length)) {
    return <div className="flex min-h-[50vh] flex-1 items-center justify-center"><Loading label={t("loading")} /></div>;
  }

  const activeTextOverlay = selectedOverlay?.kind === "text" ? textOverlays[selectedOverlay.index] ?? null : null;
  const activeSticker = selectedOverlay?.kind === "sticker" ? stickers[selectedOverlay.index] ?? null : null;

  return (
    <main className="mx-auto min-h-full w-full max-w-4xl px-4 pb-10 pt-5 sm:px-6">
      <header className="mb-5 flex items-start justify-between gap-4">
        <div>
          <p className="mb-1 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-rose-500"><Sparkles size={13} />{t("eyebrow")}</p>
          <h1 className="text-2xl font-black tracking-tight text-primary sm:text-3xl">{t("title")}</h1>
          <p className="mt-1 max-w-xl text-sm leading-relaxed text-primary-muted">{t("subtitle")}</p>
        </div>
        <button type="button" onClick={openComposer} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white shadow-lg shadow-primary/15 transition hover:brightness-105 active:scale-[.98]">
          <Plus size={17} /> <span className="hidden sm:inline">{t("addStory")}</span><span className="sm:hidden">{t("addPhoto")}</span>
        </button>
      </header>

      {notice && <div role="status" className={`mb-4 flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm ${notice.error ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}><span>{notice.text}</span><button type="button" onClick={() => setNotice(null)} aria-label={tc("close")}><X size={16} /></button></div>}

      <section aria-label={t("storyCircles")} className="mb-6 overflow-hidden rounded-3xl border border-primary/8 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-extrabold text-primary">{t("recentMoments")}</h2>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary-muted"><Clock3 size={13} />{t("expiresIn48")}</span>
        </div>
        <div className="flex gap-4 overflow-x-auto pb-1">
          <div className="relative flex w-[72px] shrink-0 flex-col items-center gap-1.5 text-center">
            <button type="button" onClick={() => ownGroup ? openGroup(ownGroup) : openComposer()} className="flex flex-col items-center gap-1.5">
              <span className={`relative grid h-[68px] w-[68px] place-items-center rounded-full p-[3px] ${ownGroup ? "bg-gradient-to-tr from-amber-400 via-rose-500 to-fuchsia-600" : "border-2 border-dashed border-primary/25 bg-primary/5"}`}>
                <span className="grid h-full w-full place-items-center overflow-hidden rounded-full border-[3px] border-white bg-white">
                  {ownGroup?.stories.length ? <ProfileImage src={storyPhoto(ownGroup.stories[ownGroup.stories.length - 1]) || profile?.photos?.[0]} alt={profile?.fullName || t("yourStory")} width={62} height={62} className="h-full w-full rounded-full object-cover" fallbackText={profile?.fullName} /> : profile?.photos?.[0] ? <ProfileImage src={profile.photos[0]} alt={profile.fullName || t("yourStory")} width={62} height={62} className="h-full w-full rounded-full object-cover" fallbackText={profile.fullName} /> : <Camera size={21} className="text-primary/50" />}
                </span>
              </span>
              <span className="w-full truncate text-[11px] font-semibold text-primary">{t("yourStory")}</span>
            </button>
            <button
              type="button"
              onClick={openComposer}
              aria-label={t("addStory")}
              className="absolute right-0 top-[44px] grid h-6 w-6 place-items-center rounded-full border-2 border-white bg-primary text-white shadow"
            >
              <Plus size={13} />
            </button>
          </div>
          {otherGroups.map((group) => {
            const latest = group.stories[group.stories.length - 1];
            const unseen = group.stories.some((story) => !story.viewed);
            return <button key={group.uid} type="button" onClick={() => openGroup(group)} className="flex w-[68px] shrink-0 flex-col items-center gap-1.5 text-center">
              <span className={`grid h-[66px] w-[66px] place-items-center rounded-full p-[3px] ${unseen ? "bg-gradient-to-tr from-amber-400 via-rose-500 to-fuchsia-600" : "bg-gray-200"}`}>
                <span className="h-full w-full overflow-hidden rounded-full border-[3px] border-white bg-white"><ProfileImage src={storyPhoto(latest) || undefined} alt={latest.user_name || t("storyOwner")} width={60} height={60} className="h-full w-full rounded-full object-cover" fallbackText={latest.user_name} /></span>
              </span>
              <span className="w-full truncate text-[11px] font-semibold text-primary">{latest.user_name || t("storyOwner")}</span>
            </button>;
          })}
          {!otherGroups.length && !ownGroup?.stories.length && (
            <button type="button" onClick={openComposer} className="flex min-w-40 items-center gap-2 rounded-2xl border border-dashed border-primary/15 px-3 py-2 text-left text-xs text-primary-muted">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-rose-50 text-rose-500"><ImagePlus size={17} /></span>
              {t("firstStoryHint")}
            </button>
          )}
        </div>
      </section>

      {loadFailed && <div role="alert" className="mb-5 rounded-2xl border border-rose-100 bg-rose-50 p-4 text-sm text-rose-800"><p>{t("loadFailed")}</p><button type="button" onClick={() => void loadStories()} className="mt-2 font-bold underline">{tc("retry")}</button></div>}

      {ownGroup && ownGroup.stories.length > 0 && (
        <section className="mb-7">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-primary">{t("yourStories")}</h2>
              <p className="mt-0.5 text-xs text-primary-muted">{t("yourStoryCount", { count: ownGroup.stories.length })}</p>
            </div>
            <button type="button" onClick={openComposer} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-primary/15 bg-white px-3 text-xs font-bold text-primary shadow-sm hover:bg-primary/5">
              <Plus size={14} />{t("addStory")}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {ownGroup.stories.map((story, index) => (
              <div key={story.id} className="group relative aspect-[9/14] overflow-hidden rounded-3xl bg-[#17141a] shadow-sm ring-1 ring-black/10">
                <button type="button" onClick={() => openGroup(ownGroup, index)} aria-label={story.caption || t("yourStory")} className="absolute inset-0 h-full w-full text-left">
                  <MomentImage key={story.id} story={story} alt={story.caption || t("yourStory")} mode="cover" />
                  <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-black/35" />
                </button>
                <div className="pointer-events-none absolute left-2.5 right-2.5 top-2.5 flex items-center justify-between gap-1 text-[11px] font-bold text-white">
                  <span className="inline-flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 backdrop-blur">
                    <Eye size={12} />{story.view_count}
                  </span>
                  <div className="pointer-events-auto flex items-center gap-1">
                    <button type="button" onClick={() => void openStoryEditor(story)} aria-label={t("editStory")} className="grid h-7 w-7 place-items-center rounded-full bg-black/45 text-white backdrop-blur hover:bg-black/70"><Pencil size={12} /></button>
                    <button type="button" onClick={() => setDeleteTarget(story)} aria-label={t("deleteStory")} className="grid h-7 w-7 place-items-center rounded-full bg-black/45 text-white backdrop-blur hover:bg-rose-600"><Trash2 size={12} /></button>
                  </div>
                </div>
                <div className="pointer-events-none absolute bottom-2.5 left-2.5 right-2.5 flex items-end justify-between gap-2 text-white">
                  <span className="line-clamp-2 text-xs font-semibold leading-snug">{story.caption || t("tapToView")}</span>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-black/40 px-2 py-0.5 text-[10px] font-bold backdrop-blur">
                    <MessageCircle size={10} />{story.reply_count}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div><h2 className="text-lg font-extrabold text-primary">{t("exploreTitle")}</h2><p className="mt-0.5 text-xs text-primary-muted">{t("exploreHint")}</p></div>
          <span className="rounded-full bg-primary/5 px-3 py-1 text-xs font-bold text-primary-muted">{otherGroups.length}</span>
        </div>
        {otherGroups.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {otherGroups.map((group) => {
            const latest = group.stories[group.stories.length - 1];
            const unseen = group.stories.some((story) => !story.viewed);
            return <button key={group.uid} type="button" onClick={() => openGroup(group)} className="group relative aspect-[9/14] overflow-hidden rounded-3xl bg-[#17141a] text-left shadow-sm ring-1 ring-black/5">
              <MomentImage key={latest.id} story={latest} alt={latest.caption || t("storyPreview", { name: latest.user_name || t("storyOwner") })} mode="cover" />
              <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-black/25" />
              <span className="absolute left-3 top-3 flex items-center gap-2">
                <span className={`grid h-9 w-9 place-items-center overflow-hidden rounded-full border-2 ${unseen ? "border-rose-400" : "border-white/80"} bg-white`}><ProfileImage src={storyPhoto(latest) || undefined} alt={latest.user_name || t("storyOwner")} width={36} height={36} className="h-full w-full rounded-full object-cover" fallbackText={latest.user_name} /></span>
                <span className="max-w-[120px] truncate text-xs font-bold text-white drop-shadow">{latest.user_name || t("storyOwner")}</span>
              </span>
              <span className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2 text-white">
                <span className="line-clamp-2 text-xs font-semibold leading-snug">{latest.caption || t("tapToView")}</span>
                <span className="shrink-0 rounded-full bg-black/35 px-2 py-1 text-[10px] font-bold backdrop-blur">{t("storyCount", { count: group.stories.length })}</span>
              </span>
            </button>;
          })}
        </div> : !ownGroup?.stories.length ? <div className="rounded-3xl border border-dashed border-primary/15 bg-white px-5 py-10 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-rose-50 text-rose-500"><Camera size={25} /></span>
          <h3 className="mt-3 text-base font-bold text-primary">{t("emptyTitle")}</h3>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-primary-muted">{t("emptyBody")}</p>
          <button type="button" onClick={openComposer} className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white"><Plus size={15} />{t("addStory")}</button>
        </div> : (
          <div className="rounded-2xl border border-dashed border-primary/12 bg-white px-4 py-6 text-center text-xs text-primary-muted">
            {t("emptyBody")}
          </div>
        )}
      </section>

      <input
        ref={storyFileInput}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp,image/gif,image/heic,image/heif,video/mp4,video/quicktime,video/webm,video/3gpp"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          setMediaFile(file);
        }}
      />

      {composerOpen && !closeFriendsOpen && createPortal(
        <div
          className={editorOpen
            ? "fixed inset-0 z-[195] flex justify-center bg-[#0d0b14] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
            : "fixed inset-0 z-[195] flex items-end justify-center bg-black/65 px-0 pt-[max(16px,env(safe-area-inset-top))] backdrop-blur-sm sm:items-center sm:p-4"}
          onClick={() => { if (!posting && !editorOpen) closeComposer(); }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="moment-compose-title"
            className={editorOpen
              ? "relative flex min-h-0 w-full max-w-md flex-1 flex-col overflow-hidden bg-[#0d0b14] text-white sm:my-3 sm:max-h-[94dvh] sm:rounded-[28px] sm:ring-1 sm:ring-white/15"
              : "flex max-h-[calc(100dvh-28px)] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-white shadow-2xl sm:max-h-[90dvh] sm:rounded-[28px]"}
            onClick={(event) => event.stopPropagation()}
          >
            <header className={editorOpen
              ? "flex shrink-0 items-center justify-between gap-2 px-4 py-3 border-b border-white/10"
              : "flex shrink-0 items-center justify-between gap-3 px-5 py-4 border-b border-gray-100"}
            >
              <div className="min-w-0">
                <h2 id="moment-compose-title" className={editorOpen ? "text-sm font-extrabold text-white" : "text-lg font-black text-primary"}>
                  {editorOpen ? t("editStory") : editingStoryId ? t("editStory") : t("composeTitle")}
                </h2>
                {!editorOpen && <p className="mt-0.5 text-xs text-primary-muted">{t("expiresIn48")}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {editorOpen && !editingStoryId && (
                  <button
                    type="button"
                    onClick={() => storyFileInput.current?.click()}
                    className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
                    aria-label={t("changePhoto")}
                    title={t("changePhoto")}
                  >
                    <ImagePlus size={16} />
                  </button>
                )}
                {editorOpen && editedFrame && (
                  <button
                    type="button"
                    onClick={() => setFrame(defaultStoryFrame)}
                    className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
                    aria-label={editor("reset")}
                    title={editor("reset")}
                  >
                    <RotateCcw size={15} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => editorOpen ? setEditorOpen(false) : closeComposer()}
                  disabled={posting}
                  aria-label={tc("close")}
                  className={editorOpen
                    ? "grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white disabled:opacity-50"
                    : "grid h-9 w-9 place-items-center rounded-full bg-gray-100 text-gray-600 disabled:opacity-50"}
                >
                  <X size={17} />
                </button>
              </div>
            </header>

            <div inert={posting} className={editorOpen ? "relative flex min-h-0 flex-1 flex-col overflow-hidden" : "min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4"}>
              {/* Unified 9:16 Stage (matching Story Viewer proportions 1:1) */}
              <div
                onClick={() => { if (editorOpen) setSelectedOverlay(null); }}
                className={editorOpen
                  ? "relative mx-auto my-2 flex aspect-[9/16] min-h-0 flex-1 max-w-full items-center justify-center overflow-hidden rounded-2xl bg-black ring-1 ring-white/15"
                  : "relative mx-auto flex aspect-[9/16] w-full max-w-[180px] items-center justify-center overflow-hidden rounded-3xl border border-primary/10 bg-[#17141a] text-center shadow-sm"}
              >
                {previewUrl ? (
                  <div className="relative flex h-full w-full items-center justify-center overflow-hidden [container-type:size]">
                    <div className="relative overflow-hidden" style={{ width: "min(100cqw, calc(100cqh * " + outputRatio + "))", aspectRatio: outputRatio }}>
                      <div className="absolute left-1/2 top-1/2 overflow-hidden" style={{ width: sideways ? cropRatio * 100 + "%" : "100%", height: sideways ? 100 / cropRatio + "%" : "100%", transform: "translate(-50%, -50%) rotate(" + frame.rotation + "deg)" }}>
                        <div className="absolute" style={{ width: 10000 / cropWidth + "%", height: 10000 / cropHeight + "%", left: -100 * frame.left / cropWidth + "%", top: -100 * frame.top / cropHeight + "%" }}>
                          {selectedMediaType === "video" ? (
                            <video
                              ref={previewVideo}
                              onLoadedMetadata={(event) => setSourceRatio(event.currentTarget.videoWidth / event.currentTarget.videoHeight)}
                              src={previewUrl}
                              autoPlay={!editorOpen}
                              controls={false}
                              muted={!editorOpen || videoEdits.muted}
                              loop
                              playsInline
                              style={{ filter: previewFilterCss }}
                              onPause={() => setPreviewPlaying(false)}
                              onPlay={(event) => {
                                setPreviewPlaying(true);
                                if (editorOpen && videoEdits.end && (event.currentTarget.currentTime < videoEdits.start || event.currentTarget.currentTime >= videoEdits.end)) {
                                  event.currentTarget.currentTime = videoEdits.start;
                                }
                              }}
                              onTimeUpdate={(event) => {
                                if (editorOpen && videoEdits.end && !event.currentTarget.paused && event.currentTarget.currentTime >= videoEdits.end) {
                                  event.currentTarget.currentTime = videoEdits.start;
                                }
                              }}
                              className="absolute inset-0 h-full w-full object-contain"
                            />
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={previewUrl}
                              alt={t("selectedPhoto")}
                              onLoad={(event) => setSourceRatio(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)}
                              style={{ filter: previewFilterCss }}
                              className="absolute inset-0 h-full w-full object-contain"
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => storyFileInput.current?.click()}
                    className="flex h-full w-full flex-col items-center justify-center gap-2.5 bg-gradient-to-br from-rose-50 to-amber-50 p-5 text-primary-muted transition hover:brightness-[.98]"
                  >
                    <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white text-rose-500 shadow-sm"><ImagePlus size={25} /></span>
                    <span className="text-sm font-bold text-primary">{t("choosePhoto")}</span>
                    <span className="text-[11px]">{t("storyMediaHint")}</span>
                  </button>
                )}

                {previewUrl && (
                  <span inert={!editorOpen || posting} className="pointer-events-none absolute inset-0">
                    {textOverlays.map((overlay, index) => {
                      const active = editorOpen && selectedOverlay?.kind === "text" && selectedOverlay.index === index;
                      if (!overlay.text.trim() && !active) return null;
                      const styled = overlayTextStyle(overlay);
                      return (
                        <span
                          key={`preview-text-${index}`}
                          onPointerDown={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            setSelectedOverlay({ kind: "text", index });
                            event.currentTarget.setPointerCapture(event.pointerId);
                          }}
                          onPointerMove={(event) => {
                            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                            const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
                            if (!bounds?.width || !bounds.height) return;
                            const x = Math.max(6, Math.min(94, ((event.clientX - bounds.left) / bounds.width) * 100));
                            const y = Math.max(8, Math.min(92, ((event.clientY - bounds.top) / bounds.height) * 100));
                            setTextOverlays((previous) => previous.map((item, itemIndex) => itemIndex === index ? { ...item, x, y } : item));
                          }}
                          onPointerUp={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
                          }}
                          onClick={(event) => { event.preventDefault(); event.stopPropagation(); setSelectedOverlay({ kind: "text", index }); }}
                          className={`pointer-events-auto absolute max-w-[88%] -translate-x-1/2 -translate-y-1/2 touch-none cursor-move whitespace-pre-wrap text-center ${styled.className} ${active ? "ring-2 ring-rose-400 ring-offset-2 ring-offset-transparent rounded-lg px-1.5" : ""}`}
                          style={{
                            left: `${overlay.x}%`,
                            top: `${overlay.y}%`,
                            color: overlay.color,
                            backgroundColor: styled.backgroundColor,
                            fontSize: editorOpen ? `${styled.fontSizePx}px` : `${Math.round(styled.fontSizePx * 0.65)}px`,
                          }}
                        >
                          {overlay.text || t("textOverlayPlaceholder")}
                        </span>
                      );
                    })}
                    {stickers.map((sticker, index) => {
                      const active = editorOpen && selectedOverlay?.kind === "sticker" && selectedOverlay.index === index;
                      return (
                        <span
                          key={`preview-sticker-${index}`}
                          onPointerDown={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            setSelectedOverlay({ kind: "sticker", index });
                            event.currentTarget.setPointerCapture(event.pointerId);
                          }}
                          onPointerMove={(event) => {
                            if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                            const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
                            if (!bounds?.width || !bounds.height) return;
                            const x = Math.max(6, Math.min(94, ((event.clientX - bounds.left) / bounds.width) * 100));
                            const y = Math.max(8, Math.min(92, ((event.clientY - bounds.top) / bounds.height) * 100));
                            setStickers((previous) => previous.map((item, itemIndex) => itemIndex === index ? { ...item, x, y } : item));
                          }}
                          onPointerUp={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
                          }}
                          onClick={(event) => { event.preventDefault(); event.stopPropagation(); setSelectedOverlay({ kind: "sticker", index }); }}
                          className={`pointer-events-auto absolute touch-none cursor-move text-4xl drop-shadow-lg ${active ? "ring-2 ring-rose-400 rounded-xl p-0.5" : ""}`}
                          style={{
                            left: `${sticker.x}%`,
                            top: `${sticker.y}%`,
                            transform: `translate(-50%, -50%) scale(${editorOpen ? sticker.scale : sticker.scale * 0.68}) rotate(${sticker.rotation}deg)`,
                          }}
                        >
                          {storyStickerGlyph(sticker.stickerId)}
                        </span>
                      );
                    })}
                  </span>
                )}

                {previewUrl && !editorOpen && !posting && (
                  <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditorOpen(true)}
                      className="inline-flex items-center gap-1 rounded-full bg-slate-950/80 px-3 py-1.5 text-[11px] font-bold text-white backdrop-blur hover:bg-black"
                    >
                      <Pencil size={12} />{t("editStory")}
                    </button>
                    {!editingStoryId && (
                      <button
                        type="button"
                        onClick={() => storyFileInput.current?.click()}
                        className="inline-flex items-center gap-1 rounded-full bg-slate-950/80 px-2.5 py-1.5 text-[11px] font-bold text-white backdrop-blur hover:bg-black"
                        aria-label={t("changePhoto")}
                      >
                        <ImagePlus size={12} />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {mediaError && <p role="alert" className="px-2 text-center text-xs font-semibold text-rose-600">{mediaError}</p>}

              {!editorOpen && (
                <>
                  <label className="block text-xs font-bold text-primary">
                    {t("captionLabel")}
                    <textarea
                      value={caption}
                      onChange={(event) => setCaption(event.target.value)}
                      maxLength={240}
                      rows={2}
                      placeholder={t("captionPlaceholder")}
                      className="mt-1.5 w-full resize-none rounded-2xl border border-primary/10 bg-gray-50 px-3.5 py-2.5 text-sm font-normal outline-none focus:border-primary/40"
                    />
                  </label>
                  <div>
                    <p className="mb-2 text-xs font-bold text-primary">{t("audienceLabel")}</p>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => setVisibility("matches")} aria-pressed={visibility === "matches"} className={`flex min-h-11 items-center gap-2 rounded-2xl border px-2.5 py-2 text-left text-xs font-semibold leading-snug ${visibility === "matches" ? "border-rose-300 bg-rose-50 text-rose-800" : "border-gray-200 text-gray-600"}`}><Users size={15} className="shrink-0" /><span className="min-w-0 flex-1">{t("matchesOnly")}</span>{visibility === "matches" && <Check size={14} className="shrink-0" />}</button>
                      <button type="button" onClick={() => setVisibility("country")} aria-pressed={visibility === "country"} className={`flex min-h-11 items-center gap-2 rounded-2xl border px-2.5 py-2 text-left text-xs font-semibold leading-snug ${visibility === "country" ? "border-rose-300 bg-rose-50 text-rose-800" : "border-gray-200 text-gray-600"}`}><Sparkles size={15} className="shrink-0" /><span className="min-w-0 flex-1">{t("countryAudience")}</span>{visibility === "country" && <Check size={14} className="shrink-0" />}</button>
                      <button type="button" onClick={() => setVisibility("global")} aria-pressed={visibility === "global"} className={`flex min-h-11 items-center gap-2 rounded-2xl border px-2.5 py-2 text-left text-xs font-semibold leading-snug ${visibility === "global" ? "border-rose-300 bg-rose-50 text-rose-800" : "border-gray-200 text-gray-600"}`}><Globe size={15} className="shrink-0" /><span className="min-w-0 flex-1">{t("globalAudience")}</span>{visibility === "global" && <Check size={14} className="shrink-0" />}</button>
                      <button type="button" onClick={() => { setVisibility("close_friends"); void openCloseFriends(); }} aria-pressed={visibility === "close_friends"} className={`flex min-h-11 items-center gap-2 rounded-2xl border px-2.5 py-2 text-left text-xs font-semibold leading-snug ${visibility === "close_friends" ? "border-rose-300 bg-rose-50 text-rose-800" : "border-gray-200 text-gray-600"}`}><Users size={15} className="shrink-0" /><span className="min-w-0 flex-1">{t("closeFriends")}</span>{visibility === "close_friends" && <Check size={14} className="shrink-0" />}</button>
                    </div>
                    <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-primary-muted">
                      <ShieldCheck size={13} className="mt-0.5 shrink-0 text-emerald-600" />
                      {visibility === "matches" ? t("matchesPrivacy") : visibility === "country" ? t("countryPrivacy") : visibility === "global" ? t("globalPrivacy") : t("closeFriendsPrivacy")}
                    </p>
                  </div>
                </>
              )}

              {/* Redesigned Dark Story Studio Controls */}
              {editorOpen && (
                <div className="shrink-0 space-y-2.5 border-t border-white/10 bg-[#14111d] px-3.5 py-2.5">
                  {previewUrl && (textOverlays.length > 0 || stickers.length > 0) && !activeTextOverlay && !activeSticker && (
                    <p className="text-center text-[11px] text-white/55">{t("studioTapToEdit")}</p>
                  )}

                  {/* Selected Text Overlay Inspector */}
                  {activeTextOverlay && selectedOverlay?.kind === "text" && (
                    <div className="space-y-2 rounded-2xl border border-white/15 bg-white/10 p-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={activeTextOverlay.text}
                          maxLength={160}
                          autoFocus
                          placeholder={t("textOverlayPlaceholder")}
                          aria-label={t("textOverlayLabel", { index: selectedOverlay.index + 1 })}
                          onChange={(event) => {
                            const nextText = event.target.value;
                            setTextOverlays((previous) => previous.map((item, idx) => idx === selectedOverlay.index ? { ...item, text: nextText } : item));
                          }}
                          className="min-h-9 min-w-0 flex-1 rounded-xl bg-black/40 px-3 text-xs text-white outline-none ring-1 ring-white/20 focus:ring-rose-400"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setTextOverlays((previous) => previous.filter((_, idx) => idx !== selectedOverlay.index));
                            setSelectedOverlay(null);
                          }}
                          aria-label={t("removeOverlay", { index: selectedOverlay.index + 1 })}
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-rose-600/80 text-white"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          {([["classic", "textStyleClassic"], ["bold", "textStyleBold"], ["pill", "textStylePill"]] as const).map(([styleVal, labelKey]) => (
                            <button
                              key={styleVal}
                              type="button"
                              aria-pressed={(activeTextOverlay.font || "classic") === styleVal}
                              onClick={() => setTextOverlays((previous) => previous.map((item, idx) => idx === selectedOverlay.index ? { ...item, font: styleVal } : item))}
                              className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-bold text-white aria-pressed:bg-rose-600"
                            >
                              {t(labelKey)}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-1">
                          {([["sm", "S"], ["md", "M"], ["lg", "L"]] as const).map(([sizeVal, shortLabel]) => (
                            <button
                              key={sizeVal}
                              type="button"
                              aria-pressed={(activeTextOverlay.animation || "md") === sizeVal}
                              onClick={() => setTextOverlays((previous) => previous.map((item, idx) => idx === selectedOverlay.index ? { ...item, animation: sizeVal } : item))}
                              className="h-7 w-7 rounded-lg bg-white/10 text-[11px] font-bold text-white aria-pressed:bg-rose-600"
                            >
                              {shortLabel}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 overflow-x-auto pt-0.5">
                        {STORY_SWATCHES.map((swatch) => (
                          <button
                            key={swatch}
                            type="button"
                            onClick={() => setTextOverlays((previous) => previous.map((item, idx) => idx === selectedOverlay.index ? { ...item, color: swatch } : item))}
                            aria-label={swatch}
                            className={`h-6 w-6 shrink-0 rounded-full border-2 ${activeTextOverlay.color.toLowerCase() === swatch ? "scale-110 border-rose-400" : "border-white/40"}`}
                            style={{ backgroundColor: swatch }}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Selected Sticker Inspector */}
                  {activeSticker && selectedOverlay?.kind === "sticker" && (
                    <div className="space-y-2 rounded-2xl border border-white/15 bg-white/10 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-lg">{storyStickerGlyph(activeSticker.stickerId)}</span>
                        <label className="flex min-w-0 flex-1 items-center gap-2 text-[11px] text-white/80">
                          <span>{t("stickerScale")}</span>
                          <input
                            type="range"
                            min={0.6}
                            max={2.4}
                            step={0.1}
                            value={activeSticker.scale}
                            onChange={(event) => {
                              const scale = Number(event.target.value);
                              setStickers((previous) => previous.map((item, idx) => idx === selectedOverlay.index ? { ...item, scale } : item));
                            }}
                            className="w-full accent-rose-500"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setStickers((previous) => previous.filter((_, idx) => idx !== selectedOverlay.index));
                            setSelectedOverlay(null);
                          }}
                          aria-label={t("removeSticker", { sticker: storyStickerGlyph(activeSticker.stickerId) })}
                          className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-rose-600/80 text-white"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <label className="flex items-center gap-2 text-[11px] text-white/80">
                        <span>{t("stickerRotate")}</span>
                        <input
                          type="range"
                          min={-180}
                          max={180}
                          step={5}
                          value={activeSticker.rotation}
                          onChange={(event) => {
                            const rotation = Number(event.target.value);
                            setStickers((previous) => previous.map((item, idx) => idx === selectedOverlay.index ? { ...item, rotation } : item));
                          }}
                          className="w-full accent-rose-500"
                        />
                        <span className="w-9 text-right tabular-nums">{activeSticker.rotation}°</span>
                      </label>
                    </div>
                  )}

                  {/* Active Studio Tab Drawer */}
                  {editorTab === "filter" && selectedMediaType === "image" && (
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {PHOTO_FILTER_OPTIONS.map((opt) => {
                        const selected = (frame.filter || "original") === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setFrame((prev) => ({ ...prev, filter: opt.id }))}
                            className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-bold transition ${selected ? "border-rose-400 bg-rose-600 text-white" : "border-white/15 bg-white/10 text-white/80 hover:bg-white/20"}`}
                          >
                            {t(opt.labelKey)}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {editorTab === "media" && selectedFile && selectedMediaType === "image" && (
                    <div className="max-h-[26dvh] overflow-y-auto">
                      <StoryFrameControls frame={frame} source={sourceRatio} onChange={setFrame} />
                    </div>
                  )}

                  {editorTab === "media" && selectedMediaType === "video" && (
                    <div className="max-h-[26dvh] space-y-2 overflow-y-auto rounded-2xl border border-white/10 bg-white/5 p-3 text-white">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const video = previewVideo.current;
                            if (!video) return;
                            if (video.paused) void video.play().catch(() => {});
                            else video.pause();
                          }}
                          className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-white/15 px-3 text-xs font-bold text-white"
                        >
                          {previewPlaying ? <Pause size={13} /> : <Play size={13} />}
                          {editor(previewPlaying ? "pausePreview" : "playPreview")}
                        </button>
                        <button
                          type="button"
                          aria-pressed={videoEdits.muted}
                          onClick={() => setVideoEdits((edits) => ({ ...edits, muted: !edits.muted }))}
                          className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 text-xs font-bold aria-pressed:bg-rose-600"
                        >
                          {videoEdits.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                          {editor("mute")}
                        </button>
                      </div>
                      {selectedFile && (
                        <>
                          <label className="block text-[11px] font-semibold text-white/80">
                            {editor("start", { time: videoEdits.start.toFixed(1) })}
                            <input
                              className="block w-full accent-rose-500"
                              type="range"
                              min={0}
                              max={Math.max(0, videoEdits.end - 1.5)}
                              step={0.1}
                              value={videoEdits.start}
                              onChange={(event) => {
                                const start = Number(event.target.value);
                                setVideoEdits((edits) => ({ ...edits, start }));
                                if (previewVideo.current) previewVideo.current.currentTime = start;
                              }}
                            />
                          </label>
                          <label className="block text-[11px] font-semibold text-white/80">
                            {editor("end", { time: videoEdits.end.toFixed(1) })}
                            <input
                              className="block w-full accent-rose-500"
                              type="range"
                              min={Math.min(sourceLength, videoEdits.start + 1.5)}
                              max={sourceLength}
                              step={0.1}
                              value={videoEdits.end}
                              onChange={(event) => setVideoEdits((edits) => ({ ...edits, end: Number(event.target.value) }))}
                            />
                          </label>
                          <div className="flex flex-wrap gap-1.5">
                            {(["original", "warm", "mono"] as const).map((look) => (
                              <button
                                type="button"
                                key={look}
                                aria-pressed={videoEdits.look === look}
                                onClick={() => setVideoEdits((edits) => ({ ...edits, look }))}
                                className="min-h-8 rounded-full border border-white/15 bg-white/10 px-3 text-xs font-bold aria-pressed:bg-rose-600"
                              >
                                {editor(look)}
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {editorTab === "text" && (
                    <div className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/5 px-3 py-2">
                      <span className="text-xs text-white/75">{t("overlayHint")}</span>
                      <button
                        type="button"
                        disabled={textOverlays.length >= 5}
                        onClick={addTextOverlay}
                        className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-rose-600 px-3.5 text-xs font-bold text-white disabled:opacity-40"
                      >
                        <Type size={14} />{t("addTextOverlay")}
                      </button>
                    </div>
                  )}

                  {editorTab === "stickers" && (
                    <div className="flex items-center justify-between gap-1.5 overflow-x-auto rounded-2xl border border-white/10 bg-white/5 px-3 py-2">
                      {storyStickerOptions.map((sticker) => (
                        <button
                          key={sticker.id}
                          type="button"
                          disabled={stickers.length >= 8}
                          onClick={() => addStickerItem(sticker.id)}
                          aria-label={t("addSticker", { sticker: sticker.glyph })}
                          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10 text-xl transition hover:bg-white/20 active:scale-95 disabled:opacity-40"
                        >
                          {sticker.glyph}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Bottom Studio Dock Tabs */}
                  <div className="grid grid-cols-4 gap-1.5">
                    {selectedMediaType === "image" && (
                      <button
                        type="button"
                        aria-pressed={editorTab === "filter"}
                        onClick={() => setEditorTab("filter")}
                        className="flex min-h-10 flex-col items-center justify-center gap-0.5 rounded-xl bg-white/5 text-[10px] font-bold text-white/75 aria-pressed:bg-white/20 aria-pressed:text-white"
                      >
                        <SlidersHorizontal size={15} />
                        {t("studioTabFilter")}
                      </button>
                    )}
                    {selectedFile && (
                      <button
                        type="button"
                        aria-pressed={editorTab === "media"}
                        onClick={() => setEditorTab("media")}
                        className="flex min-h-10 flex-col items-center justify-center gap-0.5 rounded-xl bg-white/5 text-[10px] font-bold text-white/75 aria-pressed:bg-white/20 aria-pressed:text-white"
                      >
                        <Crop size={15} />
                        {t("studioTabMedia")}
                      </button>
                    )}
                    <button
                      type="button"
                      aria-pressed={editorTab === "text"}
                      onClick={() => {
                        setEditorTab("text");
                        if (textOverlays.length === 0) addTextOverlay();
                      }}
                      className="flex min-h-10 flex-col items-center justify-center gap-0.5 rounded-xl bg-white/5 text-[10px] font-bold text-white/75 aria-pressed:bg-white/20 aria-pressed:text-white"
                    >
                      <Type size={15} />
                      {t("studioTabText")}
                    </button>
                    <button
                      type="button"
                      aria-pressed={editorTab === "stickers"}
                      onClick={() => setEditorTab("stickers")}
                      className="flex min-h-10 flex-col items-center justify-center gap-0.5 rounded-xl bg-white/5 text-[10px] font-bold text-white/75 aria-pressed:bg-white/20 aria-pressed:text-white"
                    >
                      <Smile size={15} />
                      {t("studioTabStickers")}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <footer className={editorOpen ? "shrink-0 bg-[#14111d] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-1" : "shrink-0 border-t border-slate-200 bg-white px-4 pt-3 pb-[max(1rem,calc(env(safe-area-inset-bottom,0px)+1rem))]"}>
              {posting && uploadProgress !== null && (
                <div className="mb-3 flex items-center gap-3 text-sm font-semibold text-primary">
                  <progress aria-label={t("uploadProgress")} max={100} value={uploadProgress} className="h-2 min-w-0 flex-1 accent-rose-600" />
                  <span>{uploadProgress}%</span>
                </div>
              )}
              {publishFailed && <p role="alert" className="mb-3 text-sm text-rose-600">{publishDetail || t(editingStoryId ? "storyUpdateFailed" : "postFailed")}</p>}
              {editorOpen ? (
                <button type="button" onClick={() => setEditorOpen(false)} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-rose-600 px-4 text-sm font-bold text-white shadow-lg">
                  <Check size={17} />{tc("continue")}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={(!selectedFile && !(editingStoryId && previewUrl)) || posting || Boolean(mediaError) || (visibility === "close_friends" && closeFriendUids.length === 0)}
                  onClick={() => void postStory()}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white shadow-lg shadow-primary/15 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {posting ? <><LoaderCircle size={17} className="animate-spin" />{editingStoryId ? t("savingStory") : t("posting")}</> : editingStoryId ? <><Check size={17} />{t("saveStoryChanges")}</> : <><Plus size={17} />{t("postStory")}</>}
                </button>
              )}
            </footer>
          </section>
        </div>,
        document.body
      )}

      {/* Redesigned Unified 9:16 Story Viewer */}
      {activeStory && activeGroup && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/95 p-0 text-white sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={t("storyDialog", { name: activeStory.user_name || t("storyOwner") })}
        >
          <div className="relative flex h-[100dvh] w-full max-w-md flex-col justify-between overflow-hidden bg-black sm:h-[min(820px,92dvh)] sm:rounded-[28px] sm:ring-1 sm:ring-white/15">
            {/* Unified 9:16 Stage matching Editor coordinate space */}
            <div
              onPointerDown={() => setHoldPaused(true)}
              onPointerUp={() => setHoldPaused(false)}
              onPointerCancel={() => setHoldPaused(false)}
              onPointerLeave={() => setHoldPaused(false)}
              className="absolute inset-0 flex items-center justify-center bg-black"
            >
              <div className="relative aspect-[9/16] max-h-full w-full max-w-full overflow-hidden bg-[#17141a]">
                <MomentImage
                  key={activeStory.id}
                  story={activeStory}
                  onReady={() => setReadyStoryId(activeStory.id)}
                  alt={activeStory.caption || t("storyPreview", { name: activeStory.user_name || t("storyOwner") })}
                  priority
                  mode="contain"
                  muted={viewerMuted}
                  paused={viewerPaused}
                  loop={false}
                  onVideoDuration={setVideoDurationSec}
                  onVideoProgress={setVideoProgress}
                  onAutoMuted={handleVideoAutoMuted}
                  onEnded={() => moveStory(1)}
                />
                <div className="pointer-events-none absolute inset-0 z-10">
                  {activeStory.text_overlays.map((overlay, index) => {
                    const styled = overlayTextStyle(overlay);
                    return (
                      <span
                        key={`story-overlay-${index}`}
                        className={`absolute max-w-[88%] -translate-x-1/2 -translate-y-1/2 whitespace-pre-wrap text-center ${styled.className}`}
                        style={{
                          left: `${overlay.x}%`,
                          top: `${overlay.y}%`,
                          color: overlay.color,
                          backgroundColor: styled.backgroundColor,
                          fontSize: `${styled.fontSizePx}px`,
                        }}
                      >
                        {overlay.text}
                      </span>
                    );
                  })}
                  {activeStory.stickers.map((sticker, index) => (
                    <span
                      key={`story-sticker-${index}`}
                      className="absolute text-4xl drop-shadow-lg"
                      style={{ left: `${sticker.x}%`, top: `${sticker.y}%`, transform: `translate(-50%,-50%) scale(${sticker.scale}) rotate(${sticker.rotation}deg)` }}
                    >
                      {storyStickerGlyph(sticker.stickerId)}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/65 via-transparent to-black/75" />

            <div className="relative z-20 p-3 pt-[max(12px,env(safe-area-inset-top))]">
              <div className="mb-3 flex gap-1">
                {activeGroup.stories.map((story, index) => {
                  const isActive = index === activeIndex;
                  const isActiveVideo = isActive && activeStory.media_type === "video";
                  return (
                    <span key={story.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/30">
                      <span
                        style={
                          isActiveVideo
                            ? { width: `${Math.round(Math.min(1, Math.max(0, videoProgress)) * 1000) / 10}%` }
                            : isActive
                              ? ({ ["--story-duration" as string]: `${storyDurationSec}s` })
                              : undefined
                        }
                        className={`block h-full rounded-full ${
                          index < activeIndex
                            ? "w-full bg-white"
                            : isActiveVideo
                              ? "bg-white transition-[width] duration-100 ease-linear"
                              : isActive
                                ? `bg-white moment-progress ${viewerPaused || !mediaReady ? "moment-progress-paused" : ""}`
                                : "w-0"
                        }`}
                      />
                    </span>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => { closeViewer(); router.push(`/?profile=${encodeURIComponent(activeStory.uid)}`); }}
                  aria-label={t("openStoryProfile", { name: activeStory.user_name || t("storyOwner") })}
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl text-left"
                >
                  <span className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-white/70 bg-white/20">
                    <ProfileImage src={storyPhoto(activeStory) || undefined} alt={activeStory.user_name || t("storyOwner")} width={40} height={40} className="h-full w-full rounded-full object-cover" fallbackText={activeStory.user_name} fallbackClassName="flex h-full w-full items-center justify-center bg-white/20 text-sm font-bold text-white" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-sm">{activeStory.user_name || t("storyOwner")}</strong>
                    <span className="text-[11px] text-white/75">
                      {new Date(activeStory.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                      {holdPaused ? ` · ${t("paused")}` : ""}
                    </span>
                  </span>
                </button>
                {activeStory.media_type === "video" && (
                  <button
                    type="button"
                    onClick={() => setViewerMuted((m) => !m)}
                    aria-label={viewerMuted ? t("unmute") : t("mute")}
                    className="grid h-9 w-9 place-items-center rounded-full bg-black/35 text-white backdrop-blur"
                  >
                    {viewerMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                  </button>
                )}
                {isOwnStory && (
                  <button
                    type="button"
                    onClick={() => { setViewsOpen(false); setRepliesOpen((open) => !open); }}
                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold backdrop-blur ${repliesOpen ? "bg-rose-600 text-white" : "bg-black/35 text-white"}`}
                  >
                    <MessageCircle size={14} />{activeStory.reply_count}
                  </button>
                )}
                {isOwnStory && (
                  <button type="button" onClick={() => { closeViewer(); void openStoryEditor(activeStory); }} aria-label={t("editStory")} className="grid h-9 w-9 place-items-center rounded-full bg-black/35 text-white backdrop-blur">
                    <Pencil size={15} />
                  </button>
                )}
                {isOwnStory && (
                  <button type="button" onClick={() => setDeleteTarget(activeStory)} aria-label={t("deleteStory")} className="grid h-9 w-9 place-items-center rounded-full bg-black/35 text-white backdrop-blur">
                    <Trash2 size={15} />
                  </button>
                )}
                <button type="button" onClick={closeViewer} aria-label={tc("close")} className="grid h-9 w-9 place-items-center rounded-full bg-black/35 text-white backdrop-blur">
                  <X size={18} />
                </button>
              </div>
            </div>

            <button type="button" aria-label={t("previousStory")} onClick={() => moveStory(-1)} className="absolute bottom-24 left-0 top-20 z-10 w-[26%]" />
            <button type="button" aria-label={t("nextStory")} onClick={() => moveStory(1)} className="absolute bottom-24 right-0 top-20 z-10 w-[26%]" />

            <div className="pointer-events-none relative z-20 mt-auto max-h-[55dvh] overflow-y-auto overscroll-contain px-5 pb-[max(4.5rem,calc(env(safe-area-inset-bottom,0px)+4.5rem))] sm:pb-5">
              {activeStory.caption && <p className="mb-4 max-h-28 overflow-y-auto whitespace-pre-wrap text-center text-base font-semibold leading-relaxed drop-shadow-lg">{activeStory.caption}</p>}
              {viewsOpen && isOwnStory ? (
                <div className="pointer-events-auto mb-3 max-h-64 overflow-y-auto rounded-2xl bg-black/75 p-3.5 backdrop-blur-md ring-1 ring-white/15">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-white"><Eye size={14} />{t("storyViews")} ({storyViews.length || activeStory.view_count})</h3>
                    <button type="button" onClick={() => setViewsOpen(false)} aria-label={tc("close")} className="grid h-6 w-6 place-items-center rounded-full bg-white/10 text-white"><X size={13} /></button>
                  </div>
                  {viewsLoading ? (
                    <div className="flex items-center justify-center py-4 text-xs text-white/75"><LoaderCircle size={15} className="mr-2 animate-spin" />{t("loading")}</div>
                  ) : storyViews.length ? (
                    <div className="space-y-2">
                      {storyViews.map((viewer) => {
                        const avatar = parseMomentPhotos(viewer.viewer_photos)[0];
                        return (
                          <button
                            key={viewer.viewer_uid}
                            type="button"
                            onClick={() => { closeViewer(); router.push(`/?profile=${encodeURIComponent(viewer.viewer_uid)}`); }}
                            className="flex w-full items-center gap-3 rounded-xl bg-white/10 px-3 py-2 text-left transition hover:bg-white/20"
                          >
                            <span className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-white/40 bg-white/15">
                              <ProfileImage src={avatar || undefined} alt={viewer.viewer_name || t("storyOwner")} width={40} height={40} className="h-full w-full rounded-full object-cover" fallbackText={viewer.viewer_name} fallbackClassName="flex h-full w-full items-center justify-center bg-white/15 text-xs font-bold text-white" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5 text-sm font-bold text-white">
                                <span className="truncate">{viewer.viewer_name || t("storyOwner")}</span>
                                {viewer.viewer_age ? <span className="shrink-0 font-normal text-white/75">{viewer.viewer_age}</span> : null}
                                {viewer.viewer_verified && <ShieldCheck size={13} className="shrink-0 text-sky-400" />}
                              </span>
                              <span className="block truncate text-[11px] text-white/70">
                                {[viewer.viewer_location, new Date(viewer.viewed_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })].filter(Boolean).join(" · ")}
                              </span>
                            </span>
                            <ArrowRight size={14} className="shrink-0 text-white/60" />
                          </button>
                        );
                      })}
                    </div>
                  ) : <p className="py-3 text-center text-xs text-white/70">{t("noViews")}</p>}
                </div>
              ) : repliesOpen && isOwnStory ? (
                <div className="pointer-events-auto mb-3 max-h-64 overflow-y-auto rounded-2xl bg-black/75 p-3.5 backdrop-blur-md ring-1 ring-white/15">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-white"><MessageCircle size={14} />{t("reactionsTitle")}</h3>
                    <button type="button" onClick={() => setRepliesOpen(false)} aria-label={tc("close")} className="grid h-6 w-6 place-items-center rounded-full bg-white/10 text-white"><X size={13} /></button>
                  </div>
                  {repliesLoading ? (
                    <div className="flex items-center justify-center py-4 text-xs text-white/75"><LoaderCircle size={15} className="mr-2 animate-spin" />{t("loading")}</div>
                  ) : receivedReplies.length ? (
                    <div className="space-y-2">
                      {receivedReplies.map((reply) => {
                        const avatar = parseMomentPhotos(reply.sender_photos)[0];
                        return (
                          <div key={reply.id} className="flex items-center gap-2.5 rounded-xl bg-white/10 px-3 py-2">
                            <button
                              type="button"
                              onClick={() => { if (reply.sender_uid) { closeViewer(); router.push(`/?profile=${encodeURIComponent(reply.sender_uid)}`); } }}
                              className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-white/40 bg-white/15"
                              aria-label={reply.sender_name || t("storyOwner")}
                            >
                              <ProfileImage src={avatar || undefined} alt={reply.sender_name || t("storyOwner")} width={36} height={36} className="h-full w-full rounded-full object-cover" fallbackText={reply.sender_name} fallbackClassName="flex h-full w-full items-center justify-center bg-white/15 text-xs font-bold text-white" />
                            </button>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => { if (reply.sender_uid) { closeViewer(); router.push(`/?profile=${encodeURIComponent(reply.sender_uid)}`); } }}
                                  className="inline-flex min-w-0 items-center gap-1 text-left text-xs font-bold text-white hover:underline"
                                >
                                  <span className="truncate">{reply.sender_name || t("storyOwner")}</span>
                                  {reply.sender_verified && <ShieldCheck size={12} className="shrink-0 text-sky-400" />}
                                </button>
                                {reply.matchId && (
                                  <button type="button" onClick={() => { closeViewer(); router.push(`/chat?match=${encodeURIComponent(reply.matchId!)}`); }} className="shrink-0 text-[10px] font-bold text-rose-300 underline underline-offset-2">{t("openChat")}</button>
                                )}
                              </div>
                              <p className={reply.message_type === "emoji" ? "mt-0.5 text-xl leading-none" : "mt-0.5 text-sm text-white/90"}>{reply.message_text}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : <p className="py-3 text-center text-xs text-white/70">{t("noReplies")}</p>}
                </div>
              ) : !isOwnStory && (
                <div className="pointer-events-auto">
                  <div className="mb-2 flex justify-center gap-2">
                    {["❤️", "✨", "👏", "😂"].map((emoji) => (
                      <button key={emoji} type="button" disabled={sendingReply} onClick={() => void sendReply(emoji, "emoji")} className="grid h-10 w-10 place-items-center rounded-full bg-black/35 text-lg backdrop-blur transition hover:scale-110 disabled:opacity-50">{emoji}</button>
                    ))}
                  </div>
                  <form onSubmit={(event) => { event.preventDefault(); void sendReply(replyDraft); }} className="flex min-h-12 items-center gap-2 rounded-full border border-white/35 bg-black/40 pl-4 pr-1.5 backdrop-blur">
                    <input value={replyDraft} onChange={(event) => setReplyDraft(event.target.value)} maxLength={300} placeholder={t("replyPlaceholder")} className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/70" />
                    <button type="submit" disabled={!replyDraft.trim() || sendingReply} aria-label={t("sendReply")} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-primary disabled:opacity-50">
                      {sendingReply ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={15} />}
                    </button>
                  </form>
                </div>
              )}
              {replyNotice && (
                <div className="mt-2 text-center">
                  <p role="status" className="text-xs font-semibold text-white drop-shadow">{replyNotice}</p>
                  {replyMatchId && (
                    <button type="button" onClick={() => { closeViewer(); router.push(`/chat?match=${encodeURIComponent(replyMatchId)}`); }} className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-primary">
                      <MessageCircle size={13} />{t("openChat")}
                    </button>
                  )}
                </div>
              )}
              {isOwnStory && (
                <div className="pointer-events-auto mt-2 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => { setRepliesOpen(false); setViewsOpen((open) => !open); }}
                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold backdrop-blur transition ${viewsOpen ? "bg-white text-primary" : "bg-black/45 text-white hover:bg-black/65"}`}
                  >
                    <Eye size={14} />{t("viewCount", { count: activeStory.view_count })}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setViewsOpen(false); setRepliesOpen((open) => !open); }}
                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold backdrop-blur transition ${repliesOpen ? "bg-rose-600 text-white" : "bg-black/45 text-white hover:bg-black/65"}`}
                  >
                    <MessageCircle size={14} />{activeStory.reply_count}
                  </button>
                </div>
              )}
            </div>

            <button type="button" onClick={() => moveStory(-1)} aria-label={t("previousStory")} className="absolute left-3 top-1/2 z-30 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white backdrop-blur transition hover:bg-black/70 sm:grid"><ArrowLeft size={17} /></button>
            <button type="button" onClick={() => moveStory(1)} aria-label={t("nextStory")} className="absolute right-3 top-1/2 z-30 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white backdrop-blur transition hover:bg-black/70 sm:grid"><ArrowRight size={17} /></button>
          </div>
        </div>,
        document.body
      )}

      {closeFriendsOpen && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 p-4" role="presentation" onClick={() => { if (!closeFriendsSaving) setCloseFriendsOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="moment-close-friends-title" className="flex max-h-[min(680px,90dvh)] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <header className="flex items-start justify-between gap-3 border-b border-gray-100 p-5">
              <div>
                <h2 id="moment-close-friends-title" className="text-base font-bold text-primary">{t("closeFriendsTitle")}</h2>
                <p className="mt-1 text-xs leading-relaxed text-primary-muted">{t("closeFriendsHelp")}</p>
              </div>
              <button type="button" onClick={() => setCloseFriendsOpen(false)} disabled={closeFriendsSaving} aria-label={tc("close")} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gray-100 text-gray-600"><X size={17} /></button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {closeFriendsLoading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-sm text-primary-muted"><LoaderCircle size={17} className="animate-spin" />{tc("loading")}</div>
              ) : closeFriendsError ? (
                <div className="py-8 text-center">
                  <p role="alert" className="text-sm text-rose-700">{t("closeFriendsError")}</p>
                  <button type="button" onClick={() => void openCloseFriends()} className="mt-3 min-h-10 rounded-full border px-4 text-sm font-semibold">{t("closeFriendsRetry")}</button>
                </div>
              ) : closeFriendCandidates.length ? (
                <div className="space-y-2">
                  {closeFriendCandidates.map((friend) => {
                    const selected = closeFriendUids.includes(friend.uid);
                    return (
                      <label key={friend.uid} className="flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border border-gray-100 px-3 py-2 hover:bg-rose-50/50">
                        <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-rose-100 text-sm font-bold text-rose-700">{friend.fullName.trim().slice(0, 1).toLocaleUpperCase() || "?"}</span>
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-primary">{friend.fullName || t("storyOwner")}</span>
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={!selected && closeFriendUids.length >= 100}
                          onChange={() => setCloseFriendUids((previous) => selected ? previous.filter((uid) => uid !== friend.uid) : previous.length < 100 ? [...previous, friend.uid] : previous)}
                          className="h-5 w-5 accent-rose-600"
                          aria-label={`${friend.fullName}: ${selected ? t("closeFriendRemove") : t("closeFriendAdd")}`}
                        />
                      </label>
                    );
                  })}
                </div>
              ) : <p className="rounded-2xl bg-gray-50 px-4 py-8 text-center text-sm text-primary-muted">{t("closeFriendsEmpty")}</p>}
            </div>
            <footer className="flex items-center justify-between gap-3 border-t border-gray-100 p-4">
              <span className="text-xs font-medium text-primary-muted">{t("closeFriendsCount", { count: closeFriendUids.length })}</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setCloseFriendsOpen(false)} disabled={closeFriendsSaving} className="min-h-10 rounded-full bg-gray-100 px-4 text-sm font-semibold text-gray-700">{tc("cancel")}</button>
                <button type="button" onClick={() => void saveCloseFriends()} disabled={closeFriendsLoading || closeFriendsSaving || closeFriendsError} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white disabled:opacity-50">
                  {closeFriendsSaving && <LoaderCircle size={15} className="animate-spin" />}
                  {closeFriendsSaving ? t("closeFriendsSaving") : t("closeFriendsSave")}
                </button>
              </div>
            </footer>
          </section>
        </div>,
        document.body
      )}

      {deleteTarget && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 p-4" role="presentation" onClick={() => setDeleteTarget(null)}>
          <section role="dialog" aria-modal="true" aria-labelledby="moment-delete-title" className="w-full max-w-sm rounded-3xl bg-white p-5 text-center shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-rose-600"><Trash2 size={21} /></span>
            <h2 id="moment-delete-title" className="mt-3 text-base font-bold text-primary">{t("deleteConfirmTitle")}</h2>
            <p className="mt-1 text-sm text-primary-muted">{t("deleteConfirmBody")}</p>
            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="min-h-10 flex-1 rounded-full bg-gray-100 text-sm font-semibold text-gray-700">{tc("cancel")}</button>
              <button type="button" onClick={() => void removeStory()} disabled={deleting} className="min-h-10 flex-1 rounded-full bg-rose-600 text-sm font-bold text-white disabled:opacity-50">{deleting ? t("deleting") : tc("delete")}</button>
            </div>
          </section>
        </div>,
        document.body
      )}
    </main>
  );
}
