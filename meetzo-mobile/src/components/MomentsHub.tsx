"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Clock3,
  Crown,
  Eye,
  ImagePlus,
  LoaderCircle,
  MessageCircle,
  Pencil,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Type,
  Trash2,
  Users,
  X,
} from "lucide-react";
import StoryFrameControls from "@/components/StoryFrameControls";
import { defaultStoryFrame, hasStoryFrameEdits, type StoryFrame } from "@/lib/storyFrame";
import { useRouter } from "@/i18n/navigation";
import { useHardwareBack } from "@/lib/hardwareBack";
import { useAuth } from "@/components/AuthProvider";
import { Loading } from "@/components/Loading";
import ProfileImage from "@/components/ProfileImage";
import { useAppStore } from "@/lib/store";
import { isPremiumActive } from "@/lib/plans";
import {
  createMomentStory,
  MomentsApiError,
  deleteMomentStory,
  getMomentCloseFriends,
  getMomentStoryMediaBlob,
  getMomentStories,
  getMomentStoryReplies,
  markMomentStoryViewed,
  parseMomentPhotos,
  replyToMomentStory,
  saveMomentCloseFriends,
  type MomentCloseFriendCandidate,
  updateMomentStory,
  uploadMomentStoryPhoto,
  uploadMomentVideo,
  type MomentSticker,
  type StoryVideoEdits,
  type MomentReceivedReply,
  type MomentStory,
  type MomentTextOverlay,
  type MomentVisibility,
} from "@/lib/moments";

interface StoryGroup {
  uid: string;
  stories: MomentStory[];
}

const storyStickerOptions = [
  { id: "heart", glyph: "❤️" },
  { id: "sparkles", glyph: "✨" },
  { id: "star", glyph: "⭐" },
  { id: "laugh", glyph: "😂" },
  { id: "fire", glyph: "🔥" },
  { id: "clap", glyph: "👏" },
  { id: "flower", glyph: "🌸" },
  { id: "party", glyph: "🎉" },
];

function storyStickerGlyph(stickerId: string): string {
  return storyStickerOptions.find((sticker) => sticker.id === stickerId)?.glyph || stickerId;
}

function storyPhoto(story: MomentStory): string | null {
  return parseMomentPhotos(story.user_photos)[0] || null;
}

function MomentImage({ story, alt, priority = false }: { story: MomentStory; alt: string; priority?: boolean }) {
  const requiresProtectedMedia = story.media_url.startsWith("/api/stories/");
  const [protectedMedia, setProtectedMedia] = useState<{ storyId: string; url: string } | null>(null);
  const protectedUrlRef = useRef<string | null>(null);
  useEffect(() => {
    if (!requiresProtectedMedia) return;
    const controller = new AbortController();
    setProtectedMedia(null);
    void getMomentStoryMediaBlob(story.id, controller.signal).then((blob) => {
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      protectedUrlRef.current = url;
      setProtectedMedia({ storyId: story.id, url });
    }).catch(() => {});
    return () => {
      controller.abort();
      if (protectedUrlRef.current) URL.revokeObjectURL(protectedUrlRef.current);
      protectedUrlRef.current = null;
    };
  }, [requiresProtectedMedia, story.id]);
  const protectedUrl = protectedMedia?.storyId === story.id ? protectedMedia.url : null;
  if (requiresProtectedMedia && !protectedUrl) return <div role="img" aria-label={alt} className="absolute inset-0 bg-[#17141a]" />;
  const src = protectedUrl || story.media_url;
  if (story.media_type === "video") {
    return <video src={src} poster={requiresProtectedMedia ? undefined : story.thumbnail_url || storyPhoto(story) || undefined} autoPlay={priority} muted loop playsInline aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />;
  }
  return <Image src={src} alt={alt} fill unoptimized priority={priority} className="object-cover" />;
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
  const { user, loading: authLoading } = useAuth();
  const profile = useAppStore((state) => state.profile);
  const premiumActive = isPremiumActive(profile);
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
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [visibility, setVisibility] = useState<MomentVisibility>("matches");
  const [textOverlays, setTextOverlays] = useState<MomentTextOverlay[]>([]);
  const [stickers, setStickers] = useState<MomentSticker[]>([]);
  const [overlayColor, setOverlayColor] = useState("#ffffff");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorTool, setEditorTool] = useState<"text" | "stickers" | "video" | "frame" | null>(null);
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
  const cropRatio = (sourceRatio || 1) * cropWidth / cropHeight;
  const sideways = frame.rotation % 180 !== 0;
  const outputRatio = sideways ? 1 / cropRatio : cropRatio;
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const postInFlight = useRef(false);
  const selection = useRef(0);
  const [publishFailed, setPublishFailed] = useState(false);
  const [posting, setPosting] = useState(false);
  const [activeGroupUid, setActiveGroupUid] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [replyDraft, setReplyDraft] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [replyNotice, setReplyNotice] = useState<string | null>(null);
  const [replyMatchId, setReplyMatchId] = useState<string | null>(null);
  const [repliesOpen, setRepliesOpen] = useState(false);
  const [receivedReplies, setReceivedReplies] = useState<MomentReceivedReply[]>([]);
  const [repliesLoading, setRepliesLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MomentStory | null>(null);
  const [deleting, setDeleting] = useState(false);

  const groups = useMemo(() => groupStories(stories, user?.uid || ""), [stories, user?.uid]);
  const activeGroup = groups.find((group) => group.uid === activeGroupUid) || null;
  const activeStory = activeGroup?.stories[activeIndex] || null;
  const isOwnStory = Boolean(activeStory && activeStory.uid === user?.uid);
  const ownGroup = groups.find((group) => group.uid === user?.uid);
  const otherGroups = groups.filter((group) => group.uid !== user?.uid);
  const activeStoryId = activeStory?.id || null;
  const activeStoryUid = activeStory?.uid || null;
  const activeStoryViewed = activeStory?.viewed || false;
  const viewedStoryRequestRef = useRef<string | null>(null);
  const viewerPaused = repliesOpen || Boolean(replyDraft) || Boolean(replyNotice);

  const closeViewer = useCallback(() => {
    setActiveGroupUid(null);
    setRepliesOpen(false);
    setReplyDraft("");
    setReplyNotice(null);
    setReplyMatchId(null);
  }, []);

  const moveStory = useCallback((direction: -1 | 1) => {
    setReplyNotice(null);
    setReplyMatchId(null);
    setRepliesOpen(false);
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
    if (!activeStoryId || !user || activeStoryUid === user.uid || activeStoryViewed || viewedStoryRequestRef.current === activeStoryId) return;
    const storyId = activeStoryId;
    viewedStoryRequestRef.current = storyId;
    setStories((previous) => previous.map((story) => story.id === storyId ? { ...story, viewed: true } : story));
    void markMomentStoryViewed(storyId).catch(() => {
      setStories((previous) => previous.map((story) => story.id === storyId ? { ...story, viewed: false } : story));
    });
  }, [activeStoryId, activeStoryUid, activeStoryViewed, user]);

  useEffect(() => {
    if (!activeStoryId || viewerPaused) return;
    const durationMs = activeStory?.media_type === "video" && activeStory.duration_seconds
      ? Math.min(60, activeStory.duration_seconds) * 1000
      : 7000;
    const timer = window.setTimeout(() => moveStory(1), durationMs);
    return () => window.clearTimeout(timer);
  }, [activeStoryId, activeStory?.media_type, activeStory?.duration_seconds, viewerPaused, moveStory]);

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

  const openGroup = (group: StoryGroup) => {
    const index = group.uid === user?.uid
      ? Math.max(0, group.stories.length - 1)
      : Math.max(0, group.stories.findIndex((story) => !story.viewed));
    setActiveGroupUid(group.uid);
    setActiveIndex(index);
    setReplyNotice(null);
    setReplyMatchId(null);
    setReplyDraft("");
    setRepliesOpen(false);
  };



  const setMediaFile = (file: File | undefined) => {
    if (!file || postInFlight.current) return;
    const selectionId = ++selection.current;
    setFrame(defaultStoryFrame);
    setSourceRatio(0);
    setPhotoError(null);
    const fileName = file.name;
    const types: [RegExp, string][] = [
      [/\.jpe?g$/i, "image/jpeg"], [/\.png$/i, "image/png"], [/\.webp$/i, "image/webp"],
      [/\.gif$/i, "image/gif"], [/\.mp4$/i, "video/mp4"], [/\.mov$/i, "video/quicktime"],
    ];
    const mime = file.type.toLowerCase() || types.find(([pattern]) => pattern.test(fileName))?.[1];
    if (mime && !file.type) file = new File([file], file.name, { type: mime, lastModified: file.lastModified });
    const selected = file;
    const isVideo = selected.type.toLowerCase().startsWith("video/");
    if (!isVideo && !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type.toLowerCase())) {
      setPhotoError(t("imageRequired"));
      return;
    }
    if (isVideo && !["video/mp4", "video/quicktime"].includes(file.type.toLowerCase())) {
      setPhotoError(t("videoUnsupported"));
      return;
    }
    if (isVideo && file.size > 45_000_000) {
      setPhotoError(t("videoTooLarge"));
      return;
    }
    if (!isVideo && file.size > 14 * 1024 * 1024) {
      setPhotoError(t("imageTooLarge"));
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
        if (!Number.isFinite(seconds) || seconds < 3 || seconds > 60) {
          URL.revokeObjectURL(nextUrl);
          setPhotoError(t("videoTooLong"));
          return;
        }
        setPreviewUrl((previous) => {
          if (previous?.startsWith("blob:")) URL.revokeObjectURL(previous);
          return nextUrl;
        });
        setSelectedFile(selected);
        setSelectedMediaType("video");
        setEditorOpen(true);
        setDurationSeconds(Math.ceil(seconds));
        const length = Math.floor(seconds * 10) / 10;
        setSourceLength(length);
        setVideoEdits({ start: 0, end: length, muted: false, look: "original" });
        setEditorTool("frame");
      };
      probe.onerror = () => {
        URL.revokeObjectURL(nextUrl);
        if (selectionId === selection.current) setPhotoError(t("videoUnsupported"));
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
    setEditorOpen(true);
    setEditorTool("frame");
  };

  const closeComposer = () => {
    selection.current++;
    setEditorOpen(false);
    setEditorTool(null);
    setFrame(defaultStoryFrame);
    setVideoEdits({ start: 0, end: 0, muted: false, look: "original" });
    setPublishFailed(false);
    setPublishDetail("");
    if (previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setSelectedFile(null);
    setSelectedMediaType(null);
    setDurationSeconds(null);
    setPhotoError(null);
    setEditingStoryId(null);
    setCaption("");
    setVisibility("matches");
    setTextOverlays([]);
    setStickers([]);
    setOverlayColor("#ffffff");
    setComposerOpen(false);
  };

  const openComposer = () => {
    selection.current++;
    if (previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setSelectedFile(null);
    setSelectedMediaType(null);
    setDurationSeconds(null);
    setPhotoError(null);
    setEditingStoryId(null);
    setCaption("");
    setVisibility("matches");
    setTextOverlays([]);
    setStickers([]);
    setOverlayColor("#ffffff");
    setComposerOpen(true);
  };

  const startStory = () => {
    openComposer();
    storyFileInput.current?.click();
  };

  const openStoryEditor = async (story: MomentStory) => {
    if (previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    let mediaPreview = story.media_url;
    if (story.media_url.startsWith("/api/stories/")) {
      try { mediaPreview = URL.createObjectURL(await getMomentStoryMediaBlob(story.id)); }
      catch { setNotice({ text: t("storyUpdateFailed"), error: true }); return; }
    }
    setSelectedFile(null);
    setSelectedMediaType(story.media_type);
    setDurationSeconds(story.duration_seconds);
    setPreviewUrl(mediaPreview);
    setPhotoError(null);
    setEditingStoryId(story.id);
    setCaption(story.caption);
    setVisibility(story.visibility);
    setTextOverlays(story.text_overlays);
    setStickers(story.stickers);
    setOverlayColor(story.text_overlays[0]?.color || "#ffffff");
    setComposerOpen(true);
  };

  const addTextOverlay = () => {
    setTextOverlays((previous) => previous.length >= 5 ? previous : [...previous, {
      text: "",
      x: 50,
      y: Math.min(72, 24 + previous.length * 12),
      color: overlayColor,
      font: "sans",
      animation: "none",
    }]);
  };

  const postStory = async () => {
    if (!user || posting || (!selectedFile && !(editingStoryId && previewUrl)) || (visibility === "close_friends" && closeFriendUids.length === 0)) return;
    if (editingStoryId && visibility === "close_friends" && !selectedFile) {
      const existingStory = stories.find((story) => story.id === editingStoryId);
      if (existingStory?.media_type === "image" && !existingStory.media_url.startsWith("/api/stories/")) {
        setPhotoError(t("imageRequired"));
        return;
      }
    }
    if (editingStoryId && visibility !== "close_friends" && !selectedFile) {
      const existingStory = stories.find((story) => story.id === editingStoryId);
      if (existingStory?.visibility === "close_friends" && existingStory.media_type === "image") {
        setPhotoError(t("reuploadForAudience"));
        return;
      }
    }
    if (postInFlight.current) return;
    postInFlight.current = true;
    selection.current++;
    setPosting(true);
    const postDuration = selectedFile && videoEdits.end ? Math.ceil(videoEdits.end - videoEdits.start) : durationSeconds;
    setPublishFailed(false);
    setUploadProgress(selectedFile ? 0 : null);
    setNotice(null);
    try {
      const mediaUrl = selectedFile
        ? selectedMediaType === "video"
          ? await uploadMomentVideo(selectedFile, setUploadProgress, videoEdits.start || videoEdits.end < sourceLength || videoEdits.muted || videoEdits.look !== "original" || editedFrame ? { ...videoEdits, frame } : undefined)
            : await uploadMomentStoryPhoto(selectedFile, setUploadProgress, editedFrame ? frame : undefined)
        : previewUrl;
      if (!mediaUrl) throw new Error("upload_failed");
      const cleanOverlays = textOverlays.filter((overlay) => overlay.text.trim());
      const wasEditing = Boolean(editingStoryId);
      if (editingStoryId) {
        await updateMomentStory(editingStoryId, {
          ...(selectedFile ? { mediaUrl } : {}),
          ...(selectedFile ? { mediaType: selectedMediaType || "image", durationSeconds: selectedMediaType === "video" ? postDuration || undefined : undefined } : {}),
          caption: caption.trim(),
          visibility,
          textOverlays: cleanOverlays,
          stickers,
        });
      } else {
        await createMomentStory({ mediaUrl, mediaType: selectedMediaType || "image", durationSeconds: selectedMediaType === "video" ? postDuration || undefined : undefined, caption: caption.trim(), visibility, textOverlays: cleanOverlays, stickers });
      }
      closeComposer();
      await loadStories(undefined, true);
      setNotice({ text: t(wasEditing ? "storyUpdated" : "posted") });
    } catch (error) {
      setPublishFailed(true);
      setPublishDetail(error instanceof MomentsApiError ? error.detail || "" : "");
      setNotice({ text: t(editingStoryId ? "storyUpdateFailed" : "postFailed"), error: true });
    } finally {
      postInFlight.current = false;
      setPosting(false);
    }
  };

  const openCloseFriends = async () => {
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

  return (
    <main className="mx-auto min-h-full w-full max-w-4xl px-4 pb-8 pt-5 sm:px-6">
      <header className="mb-5 flex items-start justify-between gap-4">
        <div>
          <p className="mb-1 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-rose-500"><Sparkles size={13} />{t("eyebrow")}</p>
          <h1 className="text-2xl font-black tracking-tight text-primary sm:text-3xl">{t("title")}</h1>
          <p className="mt-1 max-w-xl text-sm leading-relaxed text-primary-muted">{t("subtitle")}</p>
        </div>
        <button type="button" onClick={startStory} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white shadow-lg shadow-primary/15 transition hover:brightness-105 active:scale-[.98]">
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
          <button type="button" onClick={() => ownGroup ? openGroup(ownGroup) : startStory()} className="flex w-[68px] shrink-0 flex-col items-center gap-1.5 text-center">
            <span className={`relative grid h-[66px] w-[66px] place-items-center rounded-full p-[3px] ${ownGroup ? "bg-gradient-to-tr from-amber-400 via-rose-500 to-fuchsia-600" : "border-2 border-dashed border-primary/25 bg-primary/5"}`}>
              <span className="grid h-full w-full place-items-center overflow-hidden rounded-full border-[3px] border-white bg-white">
                {ownGroup?.stories.length ? <ProfileImage src={storyPhoto(ownGroup.stories[ownGroup.stories.length - 1]) || profile?.photos?.[0]} alt={profile?.fullName || t("yourStory")} width={60} height={60} className="h-full w-full rounded-full object-cover" fallbackText={profile?.fullName} /> : profile?.photos?.[0] ? <ProfileImage src={profile.photos[0]} alt={profile.fullName || t("yourStory")} width={60} height={60} className="h-full w-full rounded-full object-cover" fallbackText={profile.fullName} /> : <Camera size={21} className="text-primary/50" />}
              </span>
              {!ownGroup?.stories.length && <span className="absolute -bottom-0.5 -right-0.5 grid h-6 w-6 place-items-center rounded-full border-2 border-white bg-primary text-white"><Plus size={13} /></span>}
            </span>
            <span className="w-full truncate text-[11px] font-semibold text-primary">{t("yourStory")}</span>
          </button>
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
          {!otherGroups.length && <button type="button" onClick={startStory} className="flex min-w-40 items-center gap-2 rounded-2xl border border-dashed border-primary/15 px-3 py-2 text-left text-xs text-primary-muted"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-rose-50 text-rose-500"><ImagePlus size={17} /></span>{t("firstStoryHint")}</button>}
        </div>
      </section>

      {loadFailed && <div role="alert" className="mb-5 rounded-2xl border border-rose-100 bg-rose-50 p-4 text-sm text-rose-800"><p>{t("loadFailed")}</p><button type="button" onClick={() => void loadStories()} className="mt-2 font-bold underline">{tc("retry")}</button></div>}

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div><h2 className="text-lg font-extrabold text-primary">{t("exploreTitle")}</h2><p className="mt-0.5 text-xs text-primary-muted">{t("exploreHint")}</p></div>
          <span className="rounded-full bg-primary/5 px-3 py-1 text-xs font-bold text-primary-muted">{otherGroups.length}</span>
        </div>
        {otherGroups.length ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {otherGroups.map((group) => {
            const latest = group.stories[group.stories.length - 1];
            const unseen = group.stories.some((story) => !story.viewed);
            return <button key={group.uid} type="button" onClick={() => openGroup(group)} className="group relative aspect-[.82] overflow-hidden rounded-3xl bg-gray-100 text-left shadow-sm ring-1 ring-black/5">
              <MomentImage story={latest} alt={latest.caption || t("storyPreview", { name: latest.user_name || t("storyOwner") })} />
              <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/5 to-black/10" />
              <span className="absolute left-3 top-3 flex items-center gap-2">
                <span className={`grid h-10 w-10 place-items-center overflow-hidden rounded-full border-2 ${unseen ? "border-rose-400" : "border-white/80"} bg-white`}><ProfileImage src={storyPhoto(latest) || undefined} alt={latest.user_name || t("storyOwner")} width={38} height={38} className="h-full w-full rounded-full object-cover" fallbackText={latest.user_name} /></span>
                <span className="max-w-[130px] truncate text-xs font-bold text-white drop-shadow">{latest.user_name || t("storyOwner")}</span>
              </span>
              <span className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2 text-white">
                <span className="line-clamp-2 text-xs font-semibold leading-snug">{latest.caption || t("tapToView")}</span>
                <span className="shrink-0 rounded-full bg-black/30 px-2 py-1 text-[10px] font-bold backdrop-blur">{t("storyCount", { count: group.stories.length })}</span>
              </span>
            </button>;
          })}
        </div> : <div className="rounded-3xl border border-dashed border-primary/15 bg-white px-5 py-10 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-rose-50 text-rose-500"><Camera size={25} /></span>
          <h3 className="mt-3 text-base font-bold text-primary">{t("emptyTitle")}</h3>
          <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-primary-muted">{t("emptyBody")}</p>
          <button type="button" onClick={startStory} className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white"><Plus size={15} />{t("addStory")}</button>
        </div>}
      </section>

      <input
        ref={storyFileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          setMediaFile(file);
        }}
      />
      {composerOpen && !closeFriendsOpen && createPortal(<div className={editorOpen ? "meetzo-story-dialog meetzo-story-dialog-editor" : "meetzo-story-dialog meetzo-story-dialog-composer backdrop-blur-sm"} style={Capacitor.getPlatform() === "android" ? { paddingBottom: "max(48px, env(safe-area-inset-bottom))", paddingTop: "max(24px, env(safe-area-inset-top))" } : undefined} onClick={() => { if (!posting && !editorOpen) closeComposer(); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="moment-compose-title" className={editorOpen ? "relative flex min-h-0 w-full max-w-2xl flex-1 flex-col overflow-hidden meetzo-story-editor" : "flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-white shadow-2xl sm:rounded-[28px]"} onClick={(event) => event.stopPropagation()}>
          <div className="flex shrink-0 items-center justify-between gap-3 px-5 pb-3 pt-5"><div><h2 id="moment-compose-title" className={editorOpen ? "font-bold text-white" : "text-lg font-black text-primary"}>{editorOpen || editingStoryId ? t("editStory") : t("composeTitle")}</h2>{!editorOpen && <p className="mt-0.5 text-xs text-primary-muted">{t("expiresIn48")}</p>}</div><button type="button" onClick={() => editorOpen ? setEditorOpen(false) : closeComposer()} disabled={posting} aria-label={tc("close")} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gray-100 text-gray-600 disabled:opacity-50"><X size={18} /></button></div>
          <div inert={posting} className={editorOpen ? "relative flex min-h-0 flex-1 flex-col overflow-hidden" : "min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4"}>
            <div className={editorOpen ? "relative min-h-0 flex-1 overflow-hidden bg-black" : "relative flex aspect-[.95] w-full max-h-[34dvh] items-center justify-center overflow-hidden rounded-3xl border border-primary/10 bg-gradient-to-br from-rose-50 to-amber-50 text-center"}>
              {previewUrl ? (
                <div className="absolute inset-0 grid place-items-center overflow-hidden [container-type:size]">
                  <div className="relative overflow-hidden" style={{ width: "min(100cqw, calc(100cqh * " + outputRatio + "))", aspectRatio: outputRatio }}>
                    <div className="absolute left-1/2 top-1/2 overflow-hidden" style={{ width: sideways ? cropRatio * 100 + "%" : "100%", height: sideways ? 100 / cropRatio + "%" : "100%", transform: "translate(-50%, -50%) rotate(" + frame.rotation + "deg)" }}>
                      <div className="absolute" style={{ width: 10000 / cropWidth + "%", height: 10000 / cropHeight + "%", left: -100 * frame.left / cropWidth + "%", top: -100 * frame.top / cropHeight + "%" }}>
                        {selectedMediaType === "video" ? <video ref={previewVideo} onLoadedMetadata={(event) => setSourceRatio(event.currentTarget.videoWidth / event.currentTarget.videoHeight)} src={previewUrl} autoPlay={!editorOpen} controls={false} muted={!editorOpen || videoEdits.muted} loop playsInline style={{ filter: videoEdits.look === "mono" ? "grayscale(1)" : videoEdits.look === "warm" ? "sepia(.35) saturate(1.2)" : undefined }} onPause={() => setPreviewPlaying(false)} onPlay={(event) => { setPreviewPlaying(true); if (editorOpen && videoEdits.end && (event.currentTarget.currentTime < videoEdits.start || event.currentTarget.currentTime >= videoEdits.end)) event.currentTarget.currentTime = videoEdits.start; }} onTimeUpdate={(event) => { if (editorOpen && videoEdits.end && !event.currentTarget.paused && event.currentTarget.currentTime >= videoEdits.end) event.currentTarget.currentTime = videoEdits.start; }} aria-hidden={!editorOpen} className="absolute inset-0 h-full w-full object-contain" /> : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={previewUrl} alt={t("selectedPhoto")} onLoad={(event) => setSourceRatio(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)} className="absolute inset-0 h-full w-full object-contain" />
              )}
                      </div>
                    </div>
                  </div>
                </div>
              ) : <span className="flex flex-col items-center gap-2 p-6 text-primary-muted"><span className="grid h-14 w-14 place-items-center rounded-2xl bg-white text-rose-500 shadow-sm"><ImagePlus size={25} /></span><span className="text-sm font-bold text-primary">{t("choosePhoto")}</span><span className="text-xs">{t("storyMediaHint")}</span></span>}
              {previewUrl && <span inert={!editorOpen || posting} className="pointer-events-none absolute inset-0">
                {textOverlays.map((overlay, index) => overlay.text.trim() && <span key={"preview-text-" + index} onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={(event) => { if (!event.currentTarget.hasPointerCapture(event.pointerId)) return; const bounds = event.currentTarget.parentElement?.getBoundingClientRect(); if (!bounds?.width || !bounds.height) return; const x = Math.max(4, Math.min(96, ((event.clientX - bounds.left) / bounds.width) * 100)); const y = Math.max(6, Math.min(94, ((event.clientY - bounds.top) / bounds.height) * 100)); setTextOverlays((previous) => previous.map((item, itemIndex) => itemIndex === index ? { ...item, x, y } : item)); }} onPointerUp={(event) => { event.preventDefault(); event.stopPropagation(); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} onClick={(event) => { event.preventDefault(); event.stopPropagation(); }} className="pointer-events-auto absolute max-w-[88%] touch-none -translate-x-1/2 -translate-y-1/2 cursor-move whitespace-pre-wrap text-center text-lg font-black drop-shadow-[0_2px_5px_rgba(0,0,0,0.8)]" style={{ left: overlay.x + "%", top: overlay.y + "%", color: overlay.color }}>{overlay.text}</span>)}
                {stickers.map((sticker, index) => <span key={"preview-sticker-" + index} onPointerDown={(event) => { event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={(event) => { if (!event.currentTarget.hasPointerCapture(event.pointerId)) return; const bounds = event.currentTarget.parentElement?.getBoundingClientRect(); if (!bounds?.width || !bounds.height) return; const x = Math.max(4, Math.min(96, ((event.clientX - bounds.left) / bounds.width) * 100)); const y = Math.max(6, Math.min(94, ((event.clientY - bounds.top) / bounds.height) * 100)); setStickers((previous) => previous.map((item, itemIndex) => itemIndex === index ? { ...item, x, y } : item)); }} onPointerUp={(event) => { event.preventDefault(); event.stopPropagation(); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }} onClick={(event) => { event.preventDefault(); event.stopPropagation(); }} className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 touch-none cursor-move text-4xl drop-shadow-lg" style={{ left: sticker.x + "%", top: sticker.y + "%", transform: "translate(-50%, -50%) scale(" + sticker.scale + ") rotate(" + sticker.rotation + "deg)" }}>{storyStickerGlyph(sticker.stickerId)}</span>)}
              </span>}
              {!editorOpen && !posting && (
                <button
                  type="button"
                  aria-label={previewUrl ? t("changePhoto") : t("choosePhoto")}
                  onClick={() => storyFileInput.current?.click()}
                  className="meetzo-story-pick"
                >
                  {previewUrl && <span aria-hidden="true" className="rounded-full bg-slate-950/85 px-3 py-1.5 text-xs font-bold text-white"><ImagePlus size={13} className="mr-1 inline" />{t("changePhoto")}</span>}
                </button>
              )}
            </div>
            {previewUrl && !editorOpen && <button type="button" disabled={posting} onClick={() => setEditorOpen(true)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 text-sm font-bold text-rose-800 disabled:opacity-50"><Pencil size={15} />{t("editStory")}</button>}
            {photoError && <p role="alert" className="-mt-2 text-xs font-medium text-rose-700">{photoError}</p>}
            {!editorOpen && <label className="block text-xs font-bold text-primary">{t("captionLabel")}<textarea value={caption} onChange={(event) => setCaption(event.target.value)} maxLength={240} rows={2} placeholder={t("captionPlaceholder")} className="mt-1.5 w-full resize-none rounded-2xl border border-primary/10 bg-gray-50 px-3.5 py-3 text-sm font-normal outline-none focus:border-primary/40" /><span className="mt-1 block text-right text-[10px] font-medium text-primary-muted">{caption.length}/240</span></label>}
            {editorOpen && <div className="shrink-0 meetzo-story-editor px-4 py-3">
              <div className="flex flex-wrap gap-2">
                {selectedFile && <button type="button" aria-pressed={editorTool === "frame"} onClick={() => setEditorTool(editorTool === "frame" ? null : "frame")} className="rounded-2xl bg-white/10 px-4 py-3 text-sm font-semibold text-white aria-pressed:bg-fuchsia-800">{editor("frame")}</button>}
                {selectedMediaType === "video" && <button type="button" onClick={() => {
                  const video = previewVideo.current;
                  if (!video) return;
                  if (video.paused) void video.play().catch(() => {});
                  else video.pause();
                }} className="rounded-2xl bg-white/10 px-4 py-3 text-sm font-semibold text-white">{editor(previewPlaying ? "pausePreview" : "playPreview")}</button>}
                {selectedFile && selectedMediaType === "video" && <button type="button" aria-pressed={editorTool === "video"} onClick={() => setEditorTool(editorTool === "video" ? null : "video")} className="rounded-2xl bg-white/10 px-4 py-3 text-sm font-semibold aria-pressed:bg-fuchsia-800">{editor("video")}</button>}
                <button type="button" aria-pressed={editorTool === "text"} onClick={() => setEditorTool(editorTool === "text" ? null : "text")} className="rounded-2xl bg-white/10 px-4 py-3 text-sm font-semibold aria-pressed:bg-fuchsia-800">{t("textOverlaysLabel")}</button>
                <button type="button" aria-pressed={editorTool === "stickers"} onClick={() => setEditorTool(editorTool === "stickers" ? null : "stickers")} className="rounded-2xl bg-white/10 px-4 py-3 text-sm font-semibold aria-pressed:bg-fuchsia-800">{t("stickersLabel")}</button>
              </div>
              {editorTool === "frame" && <StoryFrameControls frame={frame} source={sourceRatio} onChange={setFrame} />}
              {editorTool === "video" && <div className="mt-3 max-h-[31dvh] space-y-2 overflow-y-auto rounded-2xl bg-white p-3 text-primary">
                <label className="block text-xs font-semibold">{editor("start", { time: videoEdits.start.toFixed(1) })}<input className="block w-full accent-fuchsia-700" type="range" min={0} max={Math.max(0, videoEdits.end - 3)} step={0.1} value={videoEdits.start} onChange={(event) => { const start = Number(event.target.value); setVideoEdits((edits) => ({ ...edits, start })); if (previewVideo.current) previewVideo.current.currentTime = start; }} /></label>
                <label className="block text-xs font-semibold">{editor("end", { time: videoEdits.end.toFixed(1) })}<input className="block w-full accent-fuchsia-700" type="range" min={videoEdits.start + 3} max={sourceLength} step={0.1} value={videoEdits.end} onChange={(event) => setVideoEdits((edits) => ({ ...edits, end: Number(event.target.value) }))} /></label>
                <div className="flex flex-wrap gap-2">{(["original", "warm", "mono"] as const).map((look) => <button type="button" key={look} aria-pressed={videoEdits.look === look} onClick={() => setVideoEdits((edits) => ({ ...edits, look }))} className="min-h-9 rounded-xl border px-3 text-xs font-bold aria-pressed:bg-fuchsia-100">{editor(look)}</button>)}
                <button type="button" aria-pressed={videoEdits.muted} onClick={() => setVideoEdits((edits) => ({ ...edits, muted: !edits.muted }))} className="min-h-9 rounded-xl border px-3 text-xs font-bold aria-pressed:bg-fuchsia-100">{editor("mute")}</button></div>
              </div>}
              {(editorTool === "text" || editorTool === "stickers") && <div className={"mt-3 max-h-[30dvh] overflow-y-auto rounded-2xl bg-white p-2 text-primary " + (editorTool === "text" ? "[&_[data-editor-stickers]]:hidden" : "[&_[data-editor-text]]:hidden")}>
            <div data-editor-text className="rounded-2xl border border-primary/10 p-3">
              <div className="flex items-center justify-between gap-2"><p className="text-xs font-bold text-primary">{t("textOverlaysLabel")}</p><button type="button" disabled={textOverlays.length >= 5} onClick={addTextOverlay} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary/5 px-3 text-xs font-bold text-primary disabled:opacity-40"><Type size={14} />{t("addTextOverlay")}</button></div>
              {previewUrl && <p className="mt-2 text-[11px] text-primary-muted">{t("dragOverlayHint")}</p>}
              <label className="mt-3 flex items-center justify-between gap-3 text-xs font-semibold text-primary">{t("textColor")}<select value={overlayColor} onChange={(event) => setOverlayColor(event.target.value)} className="min-h-9 rounded-xl border border-primary/10 bg-white px-2 text-xs"><option value="#ffffff">{t("colorWhite")}</option><option value="#ffd166">{t("colorYellow")}</option><option value="#f472b6">{t("colorPink")}</option></select></label>
              {textOverlays.length ? <div className="mt-3 space-y-2">{textOverlays.map((overlay, index) => <div key={"text-editor-" + index} className="flex items-start gap-2"><textarea aria-label={t("textOverlayLabel", { index: index + 1 })} value={overlay.text} onChange={(event) => setTextOverlays((previous) => previous.map((item, itemIndex) => itemIndex === index ? { ...item, text: event.target.value } : item))} maxLength={160} rows={1} placeholder={t("textOverlayPlaceholder")} className="min-h-10 min-w-0 flex-1 resize-y rounded-xl border border-primary/10 bg-gray-50 px-3 py-2.5 text-sm outline-none focus:border-primary/40" /><input type="color" aria-label={t("textColor")} value={/^#[0-9a-f]{6}$/i.test(overlay.color) ? overlay.color : "#ffffff"} onChange={(event) => { const color = event.target.value; setTextOverlays((previous) => previous.map((item, itemIndex) => itemIndex === index ? { ...item, color } : item)); }} className="h-10 w-10 shrink-0 cursor-pointer rounded-xl border border-rose-100 bg-white p-1" /><button type="button" onClick={() => setTextOverlays((previous) => previous.filter((_, itemIndex) => itemIndex !== index))} aria-label={t("removeOverlay", { index: index + 1 })} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gray-100 text-gray-600"><X size={16} /></button></div>)}</div> : <p className="mt-2 text-[11px] text-primary-muted">{t("overlayHint")}</p>}
            </div>
            <div data-editor-stickers className="rounded-2xl border border-primary/10 p-3">
              <p className="text-xs font-bold text-primary">{t("stickersLabel")}</p>
              <div className="mt-2 flex flex-wrap gap-2">{storyStickerOptions.map((sticker) => <button key={sticker.id} type="button" disabled={stickers.length >= 8} onClick={() => setStickers((previous) => previous.length >= 8 ? previous : [...previous, { stickerId: sticker.id, x: 24 + previous.length * 8, y: 68, scale: 1, rotation: 0 }])} aria-label={t("addSticker", { sticker: sticker.glyph })} className="grid h-10 w-10 place-items-center rounded-xl bg-gray-50 text-xl transition active:scale-95 disabled:opacity-40">{sticker.glyph}</button>)}</div>
              {stickers.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{stickers.map((sticker, index) => <button key={"sticker-chip-" + index} type="button" onClick={() => setStickers((previous) => previous.filter((_, itemIndex) => itemIndex !== index))} aria-label={t("removeSticker", { sticker: storyStickerGlyph(sticker.stickerId) })} className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-rose-50 px-2.5 text-xs text-rose-800">{storyStickerGlyph(sticker.stickerId)}<X size={12} /></button>)}</div>}
              <p className="mt-2 text-[11px] text-primary-muted">{t("stickerHint")}</p>
            </div>
            </div>}
            </div>}
            {!editorOpen && <div><p className="mb-2 text-xs font-bold text-primary">{t("audienceLabel")}</p><div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setVisibility("matches")} aria-pressed={visibility === "matches"} className={["flex min-h-12 items-center gap-2 rounded-2xl border px-3 text-left text-xs font-semibold", visibility === "matches" ? "border-rose-300 bg-rose-50 text-rose-800" : "border-gray-200 text-gray-600"].join(" ")}><Users size={16} />{t("matchesOnly")}{visibility === "matches" && <Check size={14} className="ml-auto" />}</button>
              <button type="button" onClick={() => setVisibility("country")} aria-pressed={visibility === "country"} className={["flex min-h-12 items-center gap-2 rounded-2xl border px-3 text-left text-xs font-semibold", visibility === "country" ? "border-rose-300 bg-rose-50 text-rose-800" : "border-gray-200 text-gray-600"].join(" ")}><Sparkles size={16} />{t("countryAudience")}{visibility === "country" && <Check size={14} className="ml-auto" />}</button>
              <button type="button" onClick={() => premiumActive ? setVisibility("global") : router.push("/premium")} aria-pressed={visibility === "global"} className={["flex min-h-12 items-center gap-2 rounded-2xl border px-3 text-left text-xs font-semibold", visibility === "global" ? "border-rose-300 bg-rose-50 text-rose-800" : "border-gray-200 text-gray-600"].join(" ")}><Crown size={16} />{t("globalAudience")}{!premiumActive && <Crown size={13} className="ml-auto text-amber-500" />}{visibility === "global" && <Check size={14} className="ml-auto" />}</button>
              <button type="button" onClick={() => { setVisibility("close_friends"); void openCloseFriends(); }} aria-pressed={visibility === "close_friends"} className={["col-span-2 flex min-h-12 items-center gap-2 rounded-2xl border px-3 text-left text-xs font-semibold", visibility === "close_friends" ? "border-rose-300 bg-rose-50 text-rose-800" : "border-gray-200 text-gray-600"].join(" ")}><Users size={16} />{t("closeFriends")}{visibility === "close_friends" && <Check size={14} className="ml-auto" />}</button>
            </div><p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-primary-muted"><ShieldCheck size={13} className="mt-0.5 shrink-0 text-emerald-600" />{visibility === "matches" ? t("matchesPrivacy") : visibility === "country" ? t("countryPrivacy") : visibility === "global" ? t("globalPrivacy") : t("closeFriendsPrivacy")}</p></div>}
          </div>
          <div className={editorOpen ? "shrink-0 meetzo-story-editor px-5 pb-4 pt-2" : "shrink-0 border-t border-gray-100 bg-white px-5 py-3"}>
            {posting && uploadProgress !== null && (
              <div className="mb-3 flex items-center gap-3 text-sm font-semibold text-primary">
                <progress aria-label={t("uploadProgress")} max={100} value={uploadProgress} className="h-2 min-w-0 flex-1 accent-rose-600" />
                <span>{uploadProgress}%</span>
              </div>
            )}
            {publishFailed && <p role="alert" className="mb-3 text-sm text-rose-700">{publishDetail || t(editingStoryId ? "storyUpdateFailed" : "postFailed")}</p>}
            {editorOpen ? <button type="button" onClick={() => setEditorOpen(false)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-rose-600 px-4 text-sm font-bold text-white"><Check size={17} />{tc("continue")}</button> : <button type="button" disabled={((!selectedFile && !(editingStoryId && previewUrl)) || posting || (visibility === "close_friends" && closeFriendUids.length === 0))} onClick={() => void postStory()} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white shadow-lg shadow-primary/15 disabled:cursor-not-allowed disabled:opacity-50">{posting ? <><LoaderCircle size={17} className="animate-spin" />{t("savingStory")}</> : editingStoryId ? <><Check size={17} />{t("saveStoryChanges")}</> : <><Plus size={17} />{t("postStory")}</>}</button>}
          </div>
        </section>
      </div>, document.body)}

      {activeStory && activeGroup && <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/95 p-0 text-white sm:p-4" role="dialog" aria-modal="true" aria-label={t("storyDialog", { name: activeStory.user_name || t("storyOwner") })}>
        <div className="relative flex h-[100dvh] w-full max-w-md flex-col overflow-hidden bg-[#17141a] sm:h-[min(820px,92dvh)] sm:rounded-[28px] sm:ring-1 sm:ring-white/15">
          <div className="absolute inset-0"><MomentImage story={activeStory} alt={activeStory.caption || t("storyPreview", { name: activeStory.user_name || t("storyOwner") })} priority /></div>
          <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/65" />
          <div className="pointer-events-none absolute inset-0 z-10">
            {activeStory.text_overlays.map((overlay, index) => <span key={"overlay-" + index} className="absolute max-w-[88%] -translate-x-1/2 -translate-y-1/2 whitespace-pre-wrap text-center text-lg font-black drop-shadow-[0_2px_5px_rgba(0,0,0,0.8)]" style={{ left: overlay.x + "%", top: overlay.y + "%", color: overlay.color }}>{overlay.text}</span>)}
            {activeStory.stickers.map((sticker, index) => <span key={"sticker-" + index} className="absolute -translate-x-1/2 -translate-y-1/2 text-4xl drop-shadow-lg" style={{ left: sticker.x + "%", top: sticker.y + "%", transform: "translate(-50%, -50%) scale(" + sticker.scale + ") rotate(" + sticker.rotation + "deg)" }}>{storyStickerGlyph(sticker.stickerId)}</span>)}
          </div>
          <div className="relative z-20 p-3 pt-[max(12px,env(safe-area-inset-top))]">
            <div className="mb-3 flex gap-1">{activeGroup.stories.map((story, index) => <span key={story.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/35"><span className={`block h-full rounded-full ${index < activeIndex ? "w-full bg-white" : index === activeIndex ? `bg-white ${viewerPaused ? "" : "moment-progress"}` : "w-0"}`} /></span>)}</div>
            <div className="flex items-center gap-2.5"><button type="button" onClick={() => { closeViewer(); router.push(`/?profile=${encodeURIComponent(activeStory.uid)}`); }} aria-label={t("openStoryProfile", { name: activeStory.user_name || t("storyOwner") })} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl text-left"><span className="h-10 w-10 shrink-0 overflow-hidden rounded-full border border-white/70 bg-white/20"><ProfileImage src={storyPhoto(activeStory) || undefined} alt={activeStory.user_name || t("storyOwner")} width={40} height={40} className="h-full w-full rounded-full object-cover" fallbackText={activeStory.user_name} fallbackClassName="flex h-full w-full items-center justify-center bg-white/20 text-sm font-bold text-white" /></span><span className="min-w-0 flex-1"><strong className="block truncate text-sm">{activeStory.user_name || t("storyOwner")}</strong><span className="text-[11px] text-white/75">{new Date(activeStory.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span></span></button>{isOwnStory && <button type="button" onClick={() => setRepliesOpen((open) => !open)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-black/25 px-3 text-xs font-semibold backdrop-blur"><MessageCircle size={14} />{activeStory.reply_count}</button>}{isOwnStory && <button type="button" onClick={() => { closeViewer(); void openStoryEditor(activeStory); }} aria-label={t("editStory")} className="grid h-9 w-9 place-items-center rounded-full bg-black/25 text-white backdrop-blur"><Pencil size={15} /></button>}{isOwnStory && <button type="button" onClick={() => setDeleteTarget(activeStory)} aria-label={t("deleteStory")} className="grid h-9 w-9 place-items-center rounded-full bg-black/25 text-white backdrop-blur"><Trash2 size={15} /></button>}<button type="button" onClick={closeViewer} aria-label={tc("close")} className="grid h-9 w-9 place-items-center rounded-full bg-black/25 text-white backdrop-blur"><X size={18} /></button></div>
          </div>
          <button type="button" aria-label={t("previousStory")} onClick={() => moveStory(-1)} className="absolute bottom-24 left-0 top-20 z-10 w-[28%]" />
          <button type="button" aria-label={t("nextStory")} onClick={() => moveStory(1)} className="absolute bottom-24 right-0 top-20 z-10 w-[28%]" />
          <div className="pointer-events-none relative z-20 mt-auto max-h-[48dvh] overflow-y-auto overscroll-contain px-5 pb-[max(4.5rem,calc(env(safe-area-inset-bottom,0px)+4.5rem))] sm:max-h-[55dvh] sm:pb-5">
            {activeStory.caption && <p className="mb-4 max-h-28 overflow-y-auto whitespace-pre-wrap text-center text-base font-semibold leading-relaxed drop-shadow-lg">{activeStory.caption}</p>}
            {repliesOpen && isOwnStory ? <div className="pointer-events-auto mb-3 max-h-52 overflow-y-auto rounded-2xl bg-black/55 p-3 backdrop-blur">
              <h3 className="mb-2 text-xs font-bold">{t("storyReplies")}</h3>
              {repliesLoading ? <p className="text-xs text-white/70">{t("loading")}</p> : receivedReplies.length ? <div className="space-y-2">{receivedReplies.map((reply) => <div key={reply.id} className="rounded-xl bg-white/10 px-3 py-2"><div className="flex items-center justify-between gap-2"><p className="text-[10px] font-bold text-white/70">{reply.sender_name}</p>{reply.matchId && <button type="button" onClick={() => { closeViewer(); router.push(`/chat?match=${encodeURIComponent(reply.matchId!)}`); }} className="shrink-0 text-[10px] font-bold text-white/80 underline underline-offset-2">{t("openChat")}</button>}</div><p className="mt-0.5 text-sm">{reply.message_text}</p></div>)}</div> : <p className="text-xs text-white/70">{t("noReplies")}</p>}
            </div> : !isOwnStory && <div className="pointer-events-auto">
              <div className="mb-2 flex justify-center gap-2">{["❤️", "✨", "👏", "😂"].map((emoji) => <button key={emoji} type="button" disabled={sendingReply} onClick={() => void sendReply(emoji, "emoji")} className="grid h-10 w-10 place-items-center rounded-full bg-black/30 text-lg backdrop-blur transition hover:scale-110 disabled:opacity-50">{emoji}</button>)}</div>
              <form onSubmit={(event) => { event.preventDefault(); void sendReply(replyDraft); }} className="flex min-h-12 items-center gap-2 rounded-full border border-white/35 bg-black/35 pl-4 pr-1.5 backdrop-blur"><input value={replyDraft} onChange={(event) => setReplyDraft(event.target.value)} maxLength={300} placeholder={t("replyPlaceholder")} className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/70" /><button type="submit" disabled={!replyDraft.trim() || sendingReply} aria-label={t("sendReply")} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-primary disabled:opacity-50">{sendingReply ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={15} />}</button></form>
            </div>}
            {replyNotice && <div className="mt-2 text-center"><p role="status" className="text-xs font-semibold text-white drop-shadow">{replyNotice}</p>{replyMatchId && <button type="button" onClick={() => { closeViewer(); router.push(`/chat?match=${encodeURIComponent(replyMatchId)}`); }} className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-primary"><MessageCircle size={13} />{t("openChat")}</button>}</div>}
            {isOwnStory && <p className="mt-2 flex items-center justify-center gap-1 text-[11px] text-white/75"><Eye size={13} />{t("viewCount", { count: activeStory.view_count })}</p>}
          </div>
          <button type="button" onClick={() => moveStory(-1)} aria-label={t("previousStory")} className="absolute left-3 top-1/2 z-30 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/35 sm:grid"><ArrowLeft size={17} /></button>
          <button type="button" onClick={() => moveStory(1)} aria-label={t("nextStory")} className="absolute right-3 top-1/2 z-30 hidden h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-black/35 sm:grid"><ArrowRight size={17} /></button>
        </div>
      </div>}

      {closeFriendsOpen && <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 p-4" role="presentation" onClick={() => { if (!closeFriendsSaving) setCloseFriendsOpen(false); }}><section role="dialog" aria-modal="true" aria-labelledby="moment-close-friends-title" className="flex max-h-[min(680px,90dvh)] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-2xl" onClick={(event) => event.stopPropagation()}><header className="flex items-start justify-between gap-3 border-b border-gray-100 p-5"><div><h2 id="moment-close-friends-title" className="text-base font-bold text-primary">{t("closeFriendsTitle")}</h2><p className="mt-1 text-xs leading-relaxed text-primary-muted">{t("closeFriendsHelp")}</p></div><button type="button" onClick={() => setCloseFriendsOpen(false)} disabled={closeFriendsSaving} aria-label={tc("close")} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gray-100 text-gray-600"><X size={17} /></button></header><div className="min-h-0 flex-1 overflow-y-auto p-4">{closeFriendsLoading ? <div className="flex items-center justify-center gap-2 py-10 text-sm text-primary-muted"><LoaderCircle size={17} className="animate-spin" />{tc("loading")}</div> : closeFriendsError ? <div className="py-8 text-center"><p role="alert" className="text-sm text-rose-700">{t("closeFriendsError")}</p><button type="button" onClick={() => void openCloseFriends()} className="mt-3 min-h-10 rounded-full border px-4 text-sm font-semibold">{t("closeFriendsRetry")}</button></div> : closeFriendCandidates.length ? <div className="space-y-2">{closeFriendCandidates.map((friend) => { const selected = closeFriendUids.includes(friend.uid); return <label key={friend.uid} className="flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border border-gray-100 px-3 py-2 hover:bg-rose-50/50"><span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-rose-100 text-sm font-bold text-rose-700">{friend.fullName.trim().slice(0, 1).toLocaleUpperCase() || "?"}</span><span className="min-w-0 flex-1 truncate text-sm font-semibold text-primary">{friend.fullName || t("storyOwner")}</span><input type="checkbox" checked={selected} disabled={!selected && closeFriendUids.length >= 100} onChange={() => setCloseFriendUids((previous) => selected ? previous.filter((uid) => uid !== friend.uid) : previous.length < 100 ? [...previous, friend.uid] : previous)} className="h-5 w-5 accent-rose-600" aria-label={`${friend.fullName}: ${selected ? t("closeFriendRemove") : t("closeFriendAdd")}`} /></label>; })}</div> : <p className="rounded-2xl bg-gray-50 px-4 py-8 text-center text-sm text-primary-muted">{t("closeFriendsEmpty")}</p>}</div><footer className="flex items-center justify-between gap-3 border-t border-gray-100 p-4"><span className="text-xs font-medium text-primary-muted">{t("closeFriendsCount", { count: closeFriendUids.length })}</span><div className="flex gap-2"><button type="button" onClick={() => setCloseFriendsOpen(false)} disabled={closeFriendsSaving} className="min-h-10 rounded-full bg-gray-100 px-4 text-sm font-semibold text-gray-700">{tc("cancel")}</button><button type="button" onClick={() => void saveCloseFriends()} disabled={closeFriendsLoading || closeFriendsSaving || closeFriendsError} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-white disabled:opacity-50">{closeFriendsSaving && <LoaderCircle size={15} className="animate-spin" />}{closeFriendsSaving ? t("closeFriendsSaving") : t("closeFriendsSave")}</button></div></footer></section></div>}
      {deleteTarget && <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 p-4" role="presentation" onClick={() => setDeleteTarget(null)}><section role="dialog" aria-modal="true" aria-labelledby="moment-delete-title" className="w-full max-w-sm rounded-3xl bg-white p-5 text-center shadow-2xl" onClick={(event) => event.stopPropagation()}><span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-rose-50 text-rose-600"><Trash2 size={21} /></span><h2 id="moment-delete-title" className="mt-3 text-base font-bold text-primary">{t("deleteConfirmTitle")}</h2><p className="mt-1 text-sm text-primary-muted">{t("deleteConfirmBody")}</p><div className="mt-5 flex gap-2"><button type="button" onClick={() => setDeleteTarget(null)} className="min-h-10 flex-1 rounded-full bg-gray-100 text-sm font-semibold text-gray-700">{tc("cancel")}</button><button type="button" onClick={() => void removeStory()} disabled={deleting} className="min-h-10 flex-1 rounded-full bg-rose-600 text-sm font-bold text-white disabled:opacity-50">{deleting ? t("deleting") : tc("delete")}</button></div></section></div>}
    </main>
  );
}
