// Server-only Telegram Bot API client for the Meetzo chat bot.
// Everything the bot does happens inside Telegram chat — there is no
// Mini App and no web UI involved. Never import from client components.

const BOT_TOKEN = () => {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not configured");
  return token;
};

// Telegram allows ~1 message/second per chat. A tiny per-instance throttle
// keeps bursts (welcome + captcha prompt + rules) from tripping 429s at
// scale. In-memory: each serverless instance spaces its own sends.
const SEND_GAP_MS = 1100;
const lastSendAt = new Map<string, number>();

async function throttleChat(chatId: number | string): Promise<void> {
  const key = String(chatId);
  const prev = lastSendAt.get(key) || 0;
  const wait = prev + SEND_GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, Math.min(wait, 2000)));
  lastSendAt.set(key, Date.now());
  if (lastSendAt.size > 2000) lastSendAt.clear();
}

interface BotApiErrorBody {
  ok?: boolean;
  description?: string;
  parameters?: { retry_after?: number };
}

async function botApi<T>(method: string, payload: Record<string, unknown>): Promise<T> {
  const doFetch = () =>
    fetch(`https://api.telegram.org/bot${BOT_TOKEN()}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  let res = await doFetch();
  let data = (await res.json().catch(() => null)) as (BotApiErrorBody & { result?: T }) | null;
  // One bounded retry on rate limits: wait for Telegram's retry_after (≤3s
  // in the webhook path — anything longer is re-driven by Telegram itself).
  if (res.status === 429) {
    const wait = Math.min(Number(data?.parameters?.retry_after || 0), 3);
    if (wait > 0) {
      await new Promise((r) => setTimeout(r, wait * 1000));
      res = await doFetch();
      data = (await res.json().catch(() => null)) as (BotApiErrorBody & { result?: T }) | null;
    }
  }
  if (!res.ok || !data?.ok) {
    throw new Error(`Telegram ${method} failed: ${data?.description || res.status}`);
  }
  return data.result as T;
}

// ---------------------------------------------------------------------------
// Update types (only the subset the bot handles)
// ---------------------------------------------------------------------------

export interface TelegramPhotoSize {
  file_id: string;
  file_unique_id: string;
  width: number;
  height: number;
  file_size?: number;
}

export interface TelegramLocation {
  latitude: number;
  longitude: number;
  horizontal_accuracy?: number;
}

export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export interface TelegramEntity {
  type: string;
  url?: string;
  user?: TelegramUser;
}

export interface TelegramMessage {
  message_id: number;
  chat: { id: number; type?: string; title?: string };
  from?: TelegramUser & { is_bot?: boolean };
  sender_chat?: { id: number; title?: string };
  text?: string;
  caption?: string;
  photo?: TelegramPhotoSize[];
  location?: TelegramLocation;
  document?: { file_name?: string; mime_type?: string };
  sticker?: { emoji?: string; set_name?: string; is_animated?: boolean };
  animation?: { file_name?: string; mime_type?: string };
  voice?: { duration?: number };
  video_note?: { duration?: number };
  entities?: TelegramEntity[];
  caption_entities?: TelegramEntity[];
  reply_to_message?: TelegramMessage;
  new_chat_members?: (TelegramUser & { is_bot?: boolean })[];
  left_chat_member?: TelegramUser & { is_bot?: boolean };
  forward_origin?: unknown;
  forward_from?: unknown;
  forward_from_chat?: unknown;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
}

export interface TelegramChatMemberUpdate {
  chat: { id: number; type?: string; title?: string };
  from: TelegramUser;
  old_chat_member?: { status?: string; user?: TelegramUser & { is_bot?: boolean } };
  new_chat_member?: { status?: string; user?: TelegramUser & { is_bot?: boolean } };
}

export interface TelegramJoinRequest {
  chat: { id: number; type?: string; title?: string };
  from: TelegramUser;
  user_chat_id: number;
  date?: number;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
  my_chat_member?: TelegramChatMemberUpdate;
  chat_member?: TelegramChatMemberUpdate;
  chat_join_request?: TelegramJoinRequest;
}

// ---------------------------------------------------------------------------
// Keyboards
// ---------------------------------------------------------------------------

export interface InlineButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export function inlineKeyboard(rows: InlineButton[][]): Record<string, unknown> {
  return { inline_keyboard: rows };
}

export interface ReplyButton {
  text: string;
  request_location?: boolean;
}

export function replyKeyboard(
  rows: ReplyButton[][],
  opts: { oneTime?: boolean } = {},
): Record<string, unknown> {
  return {
    keyboard: rows.map((row) => row.map((b) => ({ text: b.text, request_location: b.request_location || undefined }))),
    resize_keyboard: true,
    one_time_keyboard: opts.oneTime !== false,
  };
}

export function removeKeyboard(): Record<string, unknown> {
  return { remove_keyboard: true };
}

export const BTN_SKIP = "Skip ⏭";
export const BTN_DONE = "✅ Done";
export const BTN_CANCEL = "/cancel";

// ---------------------------------------------------------------------------
// Send helpers (best-effort: log and continue, never throw into the webhook)
// ---------------------------------------------------------------------------

export async function sendMessage(
  chatId: number | string,
  text: string,
  replyMarkup?: Record<string, unknown>,
): Promise<number | null> {
  try {
    await throttleChat(chatId);
    const msg = await botApi<{ message_id: number }>("sendMessage", {
      chat_id: chatId,
      text: text.slice(0, 4000),
      reply_markup: replyMarkup,
    });
    return msg.message_id;
  } catch (err) {
    console.error("Telegram sendMessage failed:", err);
    return null;
  }
}

export async function sendPhoto(
  chatId: number,
  photoUrl: string,
  caption: string,
  replyMarkup?: Record<string, unknown>,
): Promise<number | null> {
  try {
    await throttleChat(chatId);
    const msg = await botApi<{ message_id: number }>("sendPhoto", {
      chat_id: chatId,
      photo: photoUrl,
      caption: caption.slice(0, 1024),
      reply_markup: replyMarkup,
    });
    return msg.message_id;
  } catch (err) {
    // Photo URL may be unreachable for Telegram's servers — fall back to text.
    console.error("Telegram sendPhoto failed, falling back to text:", err);
    return sendMessage(chatId, `${caption}\n\n📷 ${photoUrl}`, replyMarkup);
  }
}

export async function sendMediaGroup(chatId: number, photoUrls: string[], caption: string): Promise<void> {
  const media = photoUrls.slice(0, 10).map((url, i) => ({
    type: "photo",
    media: url,
    ...(i === 0 ? { caption: caption.slice(0, 1024) } : {}),
  }));
  try {
    await throttleChat(chatId);
    await botApi("sendMediaGroup", { chat_id: chatId, media });
  } catch (err) {
    console.error("Telegram sendMediaGroup failed:", err);
    await sendMessage(chatId, caption);
  }
}

export async function copyChatMessage(toChatId: number, fromChatId: number, messageId: number, caption?: string): Promise<boolean> {
  try {
    await throttleChat(toChatId);
    await botApi("copyMessage", {
      chat_id: toChatId,
      from_chat_id: fromChatId,
      message_id: messageId,
      ...(caption ? { caption: caption.slice(0, 1024) } : {}),
    });
    return true;
  } catch (err) {
    console.error("Telegram copyMessage failed:", err);
    return false;
  }
}

export async function setDeliveredReaction(chatId: number, messageId: number): Promise<void> {
  // Best-effort ✓✓ receipt on the sender's message. Silent on failure —
  // the sender still gets explicit text on real errors.
  try {
    await botApi("setMessageReaction", {
      chat_id: chatId,
      message_id: messageId,
      reaction: [{ type: "emoji", emoji: "👍" }],
    });
  } catch {
    /* reactions unavailable in this chat */
  }
}

export async function forwardChatMessage(toChatId: number, fromChatId: number, messageId: number): Promise<boolean> {
  try {
    await throttleChat(toChatId);
    await botApi("forwardMessage", { chat_id: toChatId, from_chat_id: fromChatId, message_id: messageId });
    return true;
  } catch (err) {
    console.error("Telegram forwardMessage failed:", err);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Group management helpers (bot must be group admin for these)
// ---------------------------------------------------------------------------

export async function getChatMemberStatus(chatId: number | string, userId: number): Promise<string | null> {
  try {
    const m = await botApi<{ status?: string }>("getChatMember", { chat_id: chatId, user_id: userId });
    return m.status || null;
  } catch {
    return null;
  }
}

// Distinguishes "Telegram said not-admin" from "the API call failed".
// Admin caching must never treat an outage as a confirmed negative.
export async function getChatMemberStatusDetailed(
  chatId: number | string,
  userId: number,
): Promise<{ ok: boolean; status: string | null }> {
  try {
    const m = await botApi<{ status?: string }>("getChatMember", { chat_id: chatId, user_id: userId });
    return { ok: true, status: m.status || null };
  } catch {
    return { ok: false, status: null };
  }
}

export async function isGroupAdmin(chatId: number | string, userId: number): Promise<boolean> {
  const status = await getChatMemberStatus(chatId, userId);
  return status === "creator" || status === "administrator";
}

export async function getChatAdmins(chatId: number | string): Promise<{ id: number; username?: string; firstName: string }[]> {
  try {
    const list = await botApi<{ user: { id: number; username?: string; first_name?: string; is_bot?: boolean } }[]>("getChatAdministrators", { chat_id: chatId });
    return (list || []).filter((a) => !a.user.is_bot).map((a) => ({ id: a.user.id, username: a.user.username, firstName: a.user.first_name || "" }));
  } catch {
    return [];
  }
}

// Full roster for the cached admin table (includes status + bot flag).
export async function getChatAdminsDetailed(
  chatId: number | string,
): Promise<{ id: number; status: string; firstName: string; username: string; isBot: boolean }[]> {
  try {
    const list = await botApi<{ status?: string; user: { id: number; username?: string; first_name?: string; is_bot?: boolean } }[]>("getChatAdministrators", { chat_id: chatId });
    return (list || []).map((a) => ({
      id: a.user.id,
      status: a.status || "administrator",
      firstName: a.user.first_name || "",
      username: a.user.username || "",
      isBot: Boolean(a.user.is_bot),
    }));
  } catch {
    return [];
  }
}

export async function deleteChatMessage(chatId: number | string, messageId: number): Promise<boolean> {
  try {
    await botApi("deleteMessage", { chat_id: chatId, message_id: messageId });
    return true;
  } catch {
    return false;
  }
}

export async function restrictChatUser(chatId: number | string, userId: number, opts: { sendMessages?: boolean; until?: number } = {}): Promise<boolean> {
  try {
    await botApi("restrictChatMember", {
      chat_id: chatId,
      user_id: userId,
      permissions: {
        can_send_messages: opts.sendMessages !== false,
        can_send_media_messages: opts.sendMessages !== false,
        can_send_other_messages: opts.sendMessages !== false,
        can_add_web_page_previews: opts.sendMessages !== false,
      },
      ...(opts.until ? { until_date: opts.until } : {}),
    });
    return true;
  } catch {
    return false;
  }
}

export async function banChatUser(chatId: number | string, userId: number): Promise<boolean> {
  try {
    await botApi("banChatMember", { chat_id: chatId, user_id: userId });
    return true;
  } catch {
    return false;
  }
}

export async function approveChatJoinRequest(chatId: number | string, userId: number): Promise<boolean> {
  try {
    await botApi("approveChatJoinRequest", { chat_id: chatId, user_id: userId });
    return true;
  } catch {
    return false;
  }
}

export async function declineChatJoinRequest(chatId: number | string, userId: number): Promise<boolean> {
  try {
    await botApi("declineChatJoinRequest", { chat_id: chatId, user_id: userId });
    return true;
  } catch {
    return false;
  }
}

export async function unbanChatUser(chatId: number | string, userId: number): Promise<boolean> {
  try {
    await botApi("unbanChatMember", { chat_id: chatId, user_id: userId, only_if_banned: true });
    return true;
  } catch {
    return false;
  }
}

export async function pinChatMessage(chatId: number | string, messageId: number): Promise<boolean> {
  try {
    await botApi("pinChatMessage", { chat_id: chatId, message_id: messageId });
    return true;
  } catch {
    return false;
  }
}

export async function setChatSlowMode(chatId: number | string, seconds: number): Promise<boolean> {
  try {
    await botApi("setChatSlowModeDelay", { chat_id: chatId, slow_mode_delay: Math.max(0, Math.min(3600, seconds)) });
    return true;
  } catch {
    return false;
  }
}

export interface ChatPermissions {
  can_send_messages?: boolean;
  can_send_media_messages?: boolean;
  can_send_other_messages?: boolean;
  can_add_web_page_previews?: boolean;
}

export async function setChatPermissions(chatId: number | string, permissions: ChatPermissions): Promise<boolean> {
  try {
    await botApi("setChatPermissions", { chat_id: chatId, permissions });
    return true;
  } catch {
    return false;
  }
}

export async function getChatMemberCount(chatId: number | string): Promise<number | null> {
  try {
    const n = await botApi<number>("getChatMemberCount", { chat_id: chatId });
    return typeof n === "number" ? n : null;
  } catch {
    return null;
  }
}

export async function answerCallback(id: string, text?: string): Promise<void> {
  try {
    await botApi("answerCallbackQuery", { callback_query_id: id, ...(text ? { text: text.slice(0, 200) } : {}) });
  } catch (err) {
    console.error("Telegram answerCallbackQuery failed:", err);
  }
}

export async function editInlineKeyboard(chatId: number, messageId: number, replyMarkup: Record<string, unknown>): Promise<boolean> {
  try {
    await botApi("editMessageReplyMarkup", { chat_id: chatId, message_id: messageId, reply_markup: replyMarkup });
    return true;
  } catch {
    return false;
  }
}

export async function removeInlineKeyboard(chatId: number, messageId: number): Promise<void> {
  try {
    await botApi("editMessageReplyMarkup", { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } });
  } catch {
    // Message may be too old or already edited — harmless.
  }
}

// ---------------------------------------------------------------------------
// Files (incoming user photos)
// ---------------------------------------------------------------------------

export async function downloadTelegramPhoto(fileId: string): Promise<{ bytes: ArrayBuffer; ext: string } | null> {
  try {
    const file = await botApi<{ file_path?: string }>("getFile", { file_id: fileId });
    if (!file?.file_path) return null;
    const ext = (file.file_path.split(".").pop() || "jpg").replace(/[^a-z0-9]/gi, "").toLowerCase() || "jpg";
    const res = await fetch(`https://api.telegram.org/file/bot${BOT_TOKEN()}/${file.file_path}`);
    if (!res.ok) return null;
    const bytes = await res.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength > 15_000_000) return null;
    return { bytes, ext };
  } catch (err) {
    console.error("Telegram photo download failed:", err);
    return null;
  }
}

export function telegramUid(telegramId: number): string {
  return `telegram_${telegramId}`;
}

export function telegramDisplayName(user: TelegramUser): string {
  return [user.first_name, user.last_name].filter(Boolean).join(" ").trim() || `Telegram user ${user.id}`;
}
