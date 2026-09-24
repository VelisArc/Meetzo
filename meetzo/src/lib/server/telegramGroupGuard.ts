// Server-only spam shield for the Telegram Group Manager.
// Pure detection helpers + flood tracking. Dating-independent.

import type { GroupSettings } from "@/lib/server/telegramGroupStore";

export interface GroupMessageLike {
  message_id: number;
  text?: string;
  caption?: string;
  entities?: { type: string; url?: string }[];
  caption_entities?: { type: string; url?: string }[];
  forward_origin?: unknown;
  forward_from?: unknown;
  forward_from_chat?: unknown;
  document?: { file_name?: string; mime_type?: string };
  sticker?: { emoji?: string; set_name?: string };
  animation?: unknown;
  voice?: unknown;
  video_note?: unknown;
}

const SHORTENERS = new Set([
  "bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "ouo.io", "adf.ly",
  "shorturl.at", "rb.gy", "cutt.ly", "rebrand.ly", "tiny.cc", "short.io",
  "bl.ink", "soo.gd", "v.gd", "clck.ru", "t.ly",
]);

const SCAM_PATTERNS: RegExp[] = [
  /doubl(e|ing).*?(money|profit|investment|btc|eth|usdt)/i,
  /crypto.*?(2x|double|10x).*profit/i,
  /send.*?(0\.\d+|eth|btc|usdt).*?(receive|back|double)/i,
  /free.*giveaway.*send/i,
  /click.*link.*earn.*(daily|\$|₹)/i,
  /work from home.*\d+.*(profit|daily)/i,
  /limited.*offer.*dm.*(now|fast)/i,
  /winner.*selected.*(fee|send|claim.*pay)/i,
];

const EXECUTABLE_EXT = [".apk", ".exe", ".bat", ".cmd", ".scr", ".msi", ".dmg", ".jar", ".com", ".pif"];

export function extractUrls(msg: GroupMessageLike): string[] {
  const urls: string[] = [];
  for (const list of [msg.entities || [], msg.caption_entities || []]) {
    for (const e of list) {
      if (e.type === "url" || e.type === "text_link") {
        if (typeof e.url === "string" && e.url) urls.push(e.url);
      }
    }
  }
  // Fallback: raw URLs in text when entities are missing.
  const raw = `${msg.text || ""}\n${msg.caption || ""}`;
  const found = raw.match(/https?:\/\/[^\s<>()]+/gi);
  if (found) urls.push(...found.slice(0, 10));
  return [...new Set(urls)].slice(0, 10);
}

export function domainOf(url: string): string | null {
  try {
    const withProto = /^[a-z]+:\/\//i.test(url) ? url : `https://${url}`;
    return new URL(withProto).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function isAllowedDomain(host: string, allowlist: string[]): boolean {
  const h = host.toLowerCase();
  return allowlist.some((a) => {
    const rule = a.trim().toLowerCase().replace(/^www\./, "");
    if (!rule) return false;
    return h === rule || h.endsWith(`.${rule}`);
  });
}

export function isForwarded(msg: GroupMessageLike): boolean {
  return Boolean(msg.forward_origin || msg.forward_from || msg.forward_from_chat);
}

export function hasExecutable(msg: GroupMessageLike): boolean {
  const name = (msg.document?.file_name || "").toLowerCase();
  return EXECUTABLE_EXT.some((ext) => name.endsWith(ext));
}

export interface SpamVerdict {
  spam: boolean;
  reason: string;
  kind: "link" | "shortener" | "forward" | "file" | "words" | "scam" | "sticker" | "gif" | "voice" | "clean";
  detail: string;
}

export function checkSpam(msg: GroupMessageLike, settings: GroupSettings): SpamVerdict {
  const clean: SpamVerdict = { spam: false, reason: "", kind: "clean", detail: "" };
  if (!settings.enabled) return clean;

  const text = `${msg.text || ""}\n${msg.caption || ""}`.slice(0, 4000);

  if (settings.forwardsBlocked && isForwarded(msg)) {
    return { spam: true, reason: "Forwarded messages are not allowed here.", kind: "forward", detail: "forward" };
  }

  if (settings.filesBlocked && hasExecutable(msg)) {
    return { spam: true, reason: "Executable files are blocked for safety.", kind: "file", detail: msg.document?.file_name || "file" };
  }

  if (settings.stickersBlocked && msg.sticker) {
    return { spam: true, reason: "Stickers are not allowed in this group.", kind: "sticker", detail: msg.sticker.set_name || msg.sticker.emoji || "sticker" };
  }

  if (settings.gifsBlocked && msg.animation) {
    return { spam: true, reason: "GIFs are not allowed in this group.", kind: "gif", detail: "animation" };
  }

  if (settings.voiceBlocked && (msg.voice || msg.video_note)) {
    return { spam: true, reason: "Voice/video notes are not allowed in this group.", kind: "voice", detail: "voice" };
  }

  const urls = extractUrls(msg);
  if (settings.links === "strict" && urls.length > 0) {
    for (const u of urls) {
      const host = domainOf(u);
      if (!host) continue;
      if (settings.shortenersBlocked && SHORTENERS.has(host)) {
        return { spam: true, reason: "Shortened links are not allowed (they hide the real destination).", kind: "shortener", detail: host };
      }
      if (!isAllowedDomain(host, settings.allowlist)) {
        return { spam: true, reason: `Links are restricted here. Allowed: ${(settings.allowlist.slice(0, 5).join(", ") || "none")}.`, kind: "link", detail: host };
      }
    }
  }

  for (const pattern of SCAM_PATTERNS) {
    if (pattern.test(text)) {
      return { spam: true, reason: "Message matches a known scam pattern.", kind: "scam", detail: pattern.source.slice(0, 60) };
    }
  }

  const lower = text.toLowerCase();
  for (const word of settings.words) {
    const w = word.trim().toLowerCase();
    if (w && lower.includes(w)) {
      return { spam: true, reason: "Message contains a blocked word.", kind: "words", detail: w };
    }
  }

  return clean;
}

export function checkFlood(hits: number[], now: number, max: number, windowSecs: number): { flood: boolean; kept: number[] } {
  const kept = [...hits, now].filter((t) => now - t < windowSecs * 1000).slice(-20);
  return { flood: kept.length > max, kept };
}
