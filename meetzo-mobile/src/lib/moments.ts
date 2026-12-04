import { cropStoryPhoto, type StoryFrame } from "@/lib/storyFrame";
import { getApiUrl } from "@/lib/api";
import { getValidAccessToken, refreshAccessToken } from "@/lib/session";
import { apiFetch } from "@/lib/database";

export type StoryVideoEdits = { start: number; end: number; muted: boolean; look: "original" | "warm" | "mono"; frame?: StoryFrame };

export type MomentVisibility = "matches" | "public" | "country" | "global" | "close_friends";

export interface MomentCloseFriendCandidate {
  uid: string;
  fullName: string;
  photos: string | null;
}

export interface MomentTextOverlay {
  text: string;
  x: number;
  y: number;
  color: string;
  font?: string;
  animation?: string;
}

export interface MomentSticker {
  stickerId: string;
  x: number;
  y: number;
  scale: number;
  rotation: number;
}

export interface MomentStory {
  id: string;
  uid: string;
  media_url: string;
  media_type: "image" | "video";
  thumbnail_url: string | null;
  duration_seconds: number | null;
  caption: string;
  text_overlays: MomentTextOverlay[];
  stickers: MomentSticker[];
  visibility: MomentVisibility;
  view_count: number;
  reply_count: number;
  created_at: string;
  expires_at: string;
  user_name: string;
  user_photos: string | string[] | null;
  viewed: boolean;
}

export interface MomentReplyResult {
  matchId: string | null;
}

export interface MomentReceivedReply {
  id: string;
  sender_uid: string;
  sender_name: string;
  sender_photos: string | string[] | null;
  sender_age: number | null;
  sender_location: string;
  sender_verified: boolean;
  message_text: string;
  message_type: "text" | "emoji";
  created_at: string;
  matchId: string | null;
}

export interface MomentStoryViewer {
  viewer_uid: string;
  viewer_name: string;
  viewer_photos: string | string[] | null;
  viewer_age: number | null;
  viewer_location: string;
  viewer_verified: boolean;
  viewed_at: string;
}

export class MomentsApiError extends Error {
  constructor(public readonly status?: number, public readonly detail?: string) {
    super(detail || "Moment request failed");
    this.name = "MomentsApiError";
  }
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function numberValue(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function parseArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normalizeTextOverlays(value: unknown): MomentTextOverlay[] {
  return parseArray(value).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const text = stringValue(row.text).trim();
    if (!text || text.length > 160) return [];
    return [{
      text,
      x: Math.min(100, Math.max(0, numberValue(row.x))),
      y: Math.min(100, Math.max(0, numberValue(row.y))),
      color: /^#[\da-f]{6}$/i.test(stringValue(row.color)) ? stringValue(row.color) : "#ffffff",
      font: stringValue(row.font) || "sans",
      animation: stringValue(row.animation) || "none",
    }];
  }).slice(0, 5);
}

function normalizeStickers(value: unknown): MomentSticker[] {
  return parseArray(value).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const stickerId = stringValue(row.stickerId);
    if (!stickerId || stickerId.length > 24) return [];
    const scale = typeof row.scale === "number" ? row.scale : Number(row.scale);
    const rotation = typeof row.rotation === "number" ? row.rotation : Number(row.rotation);
    return [{
      stickerId,
      x: Math.min(100, Math.max(0, numberValue(row.x))),
      y: Math.min(100, Math.max(0, numberValue(row.y))),
      scale: Number.isFinite(scale) ? Math.min(3, Math.max(0.5, scale)) : 1,
      rotation: Number.isFinite(rotation) ? Math.min(180, Math.max(-180, rotation)) : 0,
    }];
  }).slice(0, 8);
}

function normalizeStory(value: unknown): MomentStory | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = stringValue(row.id);
  const uid = stringValue(row.uid);
  const mediaUrl = stringValue(row.media_url);
  if (!id || !uid || !mediaUrl) return null;

  const rawPhotos = row.user_photos;
  const userPhotos = Array.isArray(rawPhotos)
    ? rawPhotos.filter((photo): photo is string => typeof photo === "string")
    : typeof rawPhotos === "string"
      ? rawPhotos
      : null;

  return {
    id,
    uid,
    media_url: mediaUrl,
    media_type: row.media_type === "video" ? "video" : "image",
    thumbnail_url: stringValue(row.thumbnail_url) || null,
    duration_seconds: row.duration_seconds == null ? null : numberValue(row.duration_seconds),
    caption: stringValue(row.caption),
    text_overlays: normalizeTextOverlays(row.textOverlays ?? row.text_overlays_json),
    stickers: normalizeStickers(row.stickers ?? row.stickers_json),
    visibility: row.visibility === "global" ? "global" : row.visibility === "country" || row.visibility === "public" ? "country" : row.visibility === "close_friends" ? "close_friends" : "matches",
    view_count: numberValue(row.view_count),
    reply_count: numberValue(row.reply_count),
    created_at: stringValue(row.created_at),
    expires_at: stringValue(row.expires_at),
    user_name: stringValue(row.user_name),
    user_photos: userPhotos,
    viewed: row.viewed === true || row.viewed === 1,
  };
}

export async function getMomentCloseFriends(signal?: AbortSignal): Promise<{
  candidates: MomentCloseFriendCandidate[];
  friendUids: string[];
  maxFriends: number;
}> {
  const response = await request("/api/stories/close-friends", { signal });
  const data: unknown = await response.json().catch(() => null);
  if (!data || typeof data !== "object") throw new MomentsApiError(response.status);
  const value = data as { candidates?: unknown; friendUids?: unknown; maxFriends?: unknown };
  const candidates = Array.isArray(value.candidates) ? value.candidates.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.uid !== "string" || !row.uid) return [];
    return [{ uid: row.uid, fullName: stringValue(row.fullName), photos: typeof row.photos === "string" ? row.photos : null }];
  }) : [];
  const friendUids = Array.isArray(value.friendUids) ? value.friendUids.filter((uid): uid is string => typeof uid === "string") : [];
  return { candidates, friendUids, maxFriends: numberValue(value.maxFriends) || 100 };
}

export async function saveMomentCloseFriends(friendUids: string[]): Promise<string[]> {
  const response = await request("/api/stories/close-friends", {
    method: "PUT",
    body: JSON.stringify({ friendUids }),
  });
  const data: unknown = await response.json().catch(() => null);
  if (!data || typeof data !== "object" || !Array.isArray((data as { friendUids?: unknown }).friendUids)) {
    throw new MomentsApiError(response.status);
  }
  return (data as { friendUids: unknown[] }).friendUids.filter((uid): uid is string => typeof uid === "string");
}

/** Profile photos have existed as both a JSON string and a native array. */
export function parseMomentPhotos(value: MomentStory["user_photos"]): string[] {
  if (Array.isArray(value)) return value.filter((photo) => Boolean(photo.trim()));
  if (!value) return [];
  const trimmed = value.trim();
  if (!trimmed) return [];
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed.filter((photo): photo is string => typeof photo === "string" && Boolean(photo.trim()));
    }
    if (typeof parsed === "string" && parsed.trim()) return [parsed];
  } catch {
    // Older profiles occasionally stored one plain URL instead of a JSON array.
  }
  return /^https?:\/\//i.test(trimmed) || trimmed.startsWith("data:image/") || trimmed.startsWith("blob:")
    ? [trimmed]
    : [];
}

async function request(path: string, init: RequestInit = {}, timeoutMs = 25_000): Promise<Response> {
  try {
    const response = await apiFetch(path, init, 5, timeoutMs);
    if (!response.ok) {
      const payload = await response.json().catch(() => null);
      throw new MomentsApiError(response.status, stringValue(payload?.error).slice(0, 240));
    }
    return response;
  } catch (error) {
    if (error instanceof MomentsApiError) throw error;
    throw new MomentsApiError();
  }
}

export async function getMomentStories(signal?: AbortSignal): Promise<MomentStory[]> {
  const response = await request("/api/stories", { signal });
  const data: unknown = await response.json().catch(() => null);
  if (!data || typeof data !== "object" || !Array.isArray((data as { stories?: unknown }).stories)) {
    throw new MomentsApiError(response.status);
  }
  return (data as { stories: unknown[] }).stories
    .map(normalizeStory)
    .filter((story): story is MomentStory => story !== null);
}

export async function getMomentStoryMediaBlob(storyId: string, signal?: AbortSignal): Promise<Blob> {
  const response = await request(`/api/stories/${encodeURIComponent(storyId)}/media`, { signal });
  const blob = await response.blob();
  if (blob.size === 0) throw new MomentsApiError(response.status);
  return blob;
}

export async function createMomentStory(input: {
  mediaUrl: string;
  mediaType: "image" | "video";
  durationSeconds?: number | null;
  thumbnailUrl?: string | null;
  caption: string;
  visibility: MomentVisibility;
  textOverlays?: MomentTextOverlay[];
  stickers?: MomentSticker[];
}): Promise<void> {
  await request("/api/stories", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

async function uploadStoryMedia(file: File, mimeType: string, onProgress?: (percent: number) => void, query = ""): Promise<string> {
  const send = (token: string | null) => new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.floor(event.loaded * 100 / event.total));
      }
    };
    xhr.upload.onload = () => onProgress?.(100);
    xhr.open("POST", getApiUrl("/api/story-media" + query));
    xhr.withCredentials = true;
    xhr.timeout = 240_000;
    xhr.responseType = "json";
    xhr.setRequestHeader("Content-Type", mimeType);
    if (token) xhr.setRequestHeader("Authorization", "Bearer " + token);
    const fail = () => {
      const msg = stringValue(xhr.response?.error)
        || (xhr.status === 413 ? "File exceeds upload limit (413)." : xhr.status ? `Upload failed (${xhr.status})` : "Network upload error");
      reject(new MomentsApiError(xhr.status || undefined, msg.slice(0, 240)));
    };
    xhr.onerror = fail;
    xhr.onabort = fail;
    xhr.ontimeout = fail;
    xhr.onload = () => {
      const url = stringValue(xhr.response?.url);
      if (xhr.status >= 200 && xhr.status < 300 && url) resolve(url);
      else fail();
    };
    xhr.send(file);
  });
  try {
    return await send(await getValidAccessToken());
  } catch (error) {
    // An explicit authentication rejection cannot have stored the upload.
    if (!(error instanceof MomentsApiError) || error.status !== 401) throw error;
    const token = await refreshAccessToken();
    if (!token) throw error;
    onProgress?.(0);
    return send(token);
  }
}

export async function uploadMomentVideo(file: File, onProgress?: (percent: number) => void, edits?: StoryVideoEdits): Promise<string> {
  const rawMime = file.type.toLowerCase().split(";")[0];
  const mimeType = ["video/mp4", "video/quicktime", "video/webm", "video/3gpp"].includes(rawMime)
    ? rawMime
    : /\.mov$/i.test(file.name)
      ? "video/quicktime"
      : /\.webm$/i.test(file.name)
        ? "video/webm"
        : /\.3gp$/i.test(file.name)
          ? "video/3gpp"
          : "video/mp4";
  const query = edits ? "?" + new URLSearchParams({ start: String(edits.start), end: String(edits.end), muted: String(edits.muted), look: edits.look, ...(edits.frame ? { crop: JSON.stringify(edits.frame) } : {}) }) : "";
  return uploadStoryMedia(file, mimeType, onProgress, query);
}

export async function uploadMomentStoryPhoto(file: File, onProgress?: (percent: number) => void, frame?: StoryFrame): Promise<string> {
  file = await cropStoryPhoto(file, frame || { top: 0, right: 0, bottom: 0, left: 0, rotation: 0, size: 0 });
  let mimeType = file.type.toLowerCase().split(";")[0];
  if (mimeType === "image/jpg") mimeType = "image/jpeg";
  if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(mimeType)) throw new MomentsApiError(415);
  return uploadStoryMedia(file, mimeType, onProgress);
}

export async function updateMomentStory(storyId: string, input: {
  mediaUrl?: string;
  mediaType?: "image" | "video";
  durationSeconds?: number | null;
  thumbnailUrl?: string | null;
  caption: string;
  visibility: MomentVisibility;
  textOverlays: MomentTextOverlay[];
  stickers: MomentSticker[];
}): Promise<void> {
  await request(`/api/stories/${encodeURIComponent(storyId)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function markMomentStoryViewed(storyId: string): Promise<void> {
  await request(`/api/stories/${encodeURIComponent(storyId)}/view`, {
    method: "POST",
    body: "{}",
  });
}

export async function replyToMomentStory(
  storyId: string,
  messageText: string,
  messageType: "text" | "emoji",
): Promise<MomentReplyResult> {
  const response = await request(`/api/stories/${encodeURIComponent(storyId)}/reply`, {
    method: "POST",
    body: JSON.stringify({ messageText, messageType }),
  });
  const data: unknown = await response.json().catch(() => null);
  const reply = data && typeof data === "object" ? (data as { reply?: unknown }).reply : null;
  const matchId = reply && typeof reply === "object"
    ? stringValue((reply as { matchId?: unknown }).matchId) || null
    : null;
  return { matchId };
}

export async function getMomentStoryReplies(storyId: string, signal?: AbortSignal): Promise<MomentReceivedReply[]> {
  const response = await request(`/api/stories/${encodeURIComponent(storyId)}/replies`, { signal });
  const data: unknown = await response.json().catch(() => null);
  if (!data || typeof data !== "object" || !Array.isArray((data as { replies?: unknown }).replies)) {
    throw new MomentsApiError(response.status);
  }
  return (data as { replies: unknown[] }).replies.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const row = value as Record<string, unknown>;
    const id = stringValue(row.id);
    if (!id) return [];
    return [{
      id,
      sender_uid: stringValue(row.sender_uid),
      sender_name: stringValue(row.sender_name),
      sender_photos: (typeof row.sender_photos === "string" || Array.isArray(row.sender_photos)) ? row.sender_photos as string | string[] : null,
      sender_age: typeof row.sender_age === "number" && Number.isFinite(row.sender_age) ? row.sender_age : null,
      sender_location: stringValue(row.sender_city) || stringValue(row.sender_location),
      sender_verified: row.sender_verified === "verified" || row.sender_verified === true,
      message_text: stringValue(row.message_text),
      message_type: row.message_type === "emoji" ? "emoji" as const : "text" as const,
      created_at: stringValue(row.created_at),
      matchId: stringValue(row.match_id) || null,
    }];
  });
}

export async function getMomentStoryViews(storyId: string, signal?: AbortSignal): Promise<MomentStoryViewer[]> {
  const response = await request(`/api/stories/${encodeURIComponent(storyId)}/views`, { signal });
  const data: unknown = await response.json().catch(() => null);
  if (!data || typeof data !== "object" || !Array.isArray((data as { views?: unknown }).views)) {
    throw new MomentsApiError(response.status);
  }
  return (data as { views: unknown[] }).views.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const row = value as Record<string, unknown>;
    const viewerUid = stringValue(row.viewer_uid);
    if (!viewerUid) return [];
    return [{
      viewer_uid: viewerUid,
      viewer_name: stringValue(row.viewer_name),
      viewer_photos: (typeof row.viewer_photos === "string" || Array.isArray(row.viewer_photos)) ? row.viewer_photos as string | string[] : null,
      viewer_age: typeof row.viewer_age === "number" && Number.isFinite(row.viewer_age) ? row.viewer_age : null,
      viewer_location: stringValue(row.viewer_city) || stringValue(row.viewer_location),
      viewer_verified: row.viewer_verified === "verified" || row.viewer_verified === true,
      viewed_at: stringValue(row.viewed_at),
    }];
  });
}

export async function deleteMomentStory(storyId: string): Promise<void> {
  await request(`/api/stories/${encodeURIComponent(storyId)}`, { method: "DELETE" });
}
