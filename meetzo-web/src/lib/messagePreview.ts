/**
 * Shared formatting for conversation-list message previews.
 *
 * Structured message types (photos, voice notes, call records) are stored as
 * JSON payloads in the database. Rendering that raw text directly leaks
 * internals into the UI (e.g. `{"type":"call_record","callType":"audio"...`),
 * so every preview surface must go through `formatMessagePreview`.
 */

export interface MessageImagePayload {
  type: "image";
  url: string;
  caption?: string;
}

export interface MessageAudioPayload {
  type: "audio";
  url: string;
  duration: number;
}

export interface MessageCallRecordPayload {
  type: "call_record";
  callType: "video" | "audio";
  duration: number; // seconds
  status: "completed" | "missed" | "declined";
}

export type MessagePayload =
  | MessageImagePayload
  | MessageAudioPayload
  | MessageCallRecordPayload
  | { type: string }

function isEncryptedEnvelope(raw: string): boolean {
  if (raw.charCodeAt(0) !== 123 /* { */) return false;
  try {
    const parsed = JSON.parse(raw) as { e2ee?: unknown; c?: unknown };
    return parsed?.e2ee === 1 && typeof parsed.c === "string";
  } catch {
    return false;
  }
}

function parsePayload(raw: string): MessagePayload | null {
  // Only treat text that decodes to a JSON *object* with a string `type` as a
  // structured payload. Plain text messages never reach the switch below.
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && typeof parsed.type === "string") {
      return parsed as MessagePayload;
    }
  } catch { /* plain text message */ }
  return null;
}

export function formatCallDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${mm}:${String(ss).padStart(2, "0")}`;
}

/**
 * Human-friendly preview for a conversation's last message.
 * Plain-text messages are returned unchanged; structured payloads get a
 * label. Never returns raw JSON.
 */
export function formatMessagePreview(raw?: string | null): string {
  if (!raw) return "";
  if (raw === "🔒 Encrypted message" || raw === "Encrypted message") return "Earlier message";
  // Legacy ciphertext can remain only until a participant recovers and
  // migrates it. Never surface implementation details in a chat list.
  if (isEncryptedEnvelope(raw)) return "Earlier message";
  const payload = parsePayload(raw);
  if (!payload) return raw;

  switch (payload.type) {
    case "image": {
      const caption = (payload as MessageImagePayload).caption?.trim();
      return caption ? `📷 ${caption}` : "📷 Photo";
    }
    case "audio":
      return `🎤 Voice message · ${formatCallDuration((payload as MessageAudioPayload).duration)}`;
    case "call_record": {
      const p = payload as MessageCallRecordPayload;
      const kind = p.callType === "video" ? "Video call" : "Voice call";
      if (p.status === "missed") return `📵 Missed ${kind.toLowerCase()}`;
      if (p.status === "declined") return `📵 Declined ${kind.toLowerCase()}`;
      return typeof p.duration === "number" && p.duration > 0
        ? `📞 ${kind} · ${formatCallDuration(p.duration)}`
        : `📞 ${kind}`;
    }
    default:
      return raw;
  }
}
