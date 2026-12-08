// Meetzo Telegram chat-bot conversation engine (server-only).
//
// There is deliberately NO Mini App and NO web UI here: every interaction —
// onboarding, profile suggestions, likes, matches, notifications, settings —
// happens inside Telegram chat. The bot reuses the same Worker API as the web
// app, so Telegram, web and app are one account with one data store.
//
// Privacy model:
// - A stranger NEVER sees your Telegram username (worker hides it from
//   non-owners). Only on mutual match does the bot reveal t.me links — and
//   only if both sides opted in (telegramVisible).
// - Bot chat itself is NOT end-to-end encrypted. Matches connect directly on
//   Telegram (t.me link). See /privacy.

import { randomInt, createHmac, createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { SUBSCRIPTION_PLANS, CONSUMABLE_PACKS } from "../shared/billingPlans.js";
import { languageOptions } from "./profileOptions.js";
import { isKnownCountry, matchCountryName, reverseGeocodeCountry } from "./telegramAccount.js";
import { bridgeSendMessage, bridgeFetchHistory, bridgeMarkRead } from "./telegramChatBridge.js";
import { countries } from "./countries.js";
import { saveOtp, getOtp, incrementOtpAttempts, deleteOtp } from "./otpStore.js";
import {
  sendMessage,
  sendPhoto,
  sendMediaGroup,
  answerCallback,
  removeInlineKeyboard,
  downloadTelegramPhoto,
  copyChatMessage,
  forwardChatMessage,
  setDeliveredReaction,
  editInlineKeyboard,
  inlineKeyboard,
  replyKeyboard,
  removeKeyboard,
  telegramDisplayName,
  BTN_SKIP,
  BTN_DONE,
  type TelegramUpdate,
  type TelegramUser,
} from "./telegramBot.js";
import {
  getBotState,
  setBotState,
  ensureIdToken,
  getLinkedProfile,
  unlinkStaleTelegram,
  disconnectTelegram,
  queueChatMessage,
  getPendingMessages,
  markMessagesDelivered,
  uploadPhotoBytes,
  getMatchContact,
  contactLink,
  apiGet,
  apiPost,
  apiDelete,
  isProfileComplete,
  type BotState,
  type BotProfile,
  type OnboardingDraft,
  type BotFilters,
  type TelegramContact,
} from "./telegramAccount.js";

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online").replace(/\/+$/, "");
const API_URL = () => (process.env.NEXT_PUBLIC_API_URL || "https://api.meetzo.online").replace(/\/+$/, "");
const INTERNAL_SECRET = () => process.env.INTERNAL_SECRET || "";

function otpSecret(): string {
  const s = process.env.OTP_SECRET || process.env.RAZORPAY_KEY_SECRET || "";
  if (!s) throw new Error("OTP service is not configured");
  return s;
}

function hashCode(code: string): string {
  return createHmac("sha256", otpSecret()).update(code).digest("hex");
}

/** Constant-time comparison for HMAC hex digests (the web path uses the same
 *  approach via safeEqual; a plain !== leaks matching prefixes). */
function safeEqualHash(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a), "utf8");
  const bufB = Buffer.from(String(b), "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

// Sign-up passwords are held only until the email OTP is verified; encrypt
// them for the bot state so plaintext never lands in D1.
function stateKey(): Buffer {
  return createHash("sha256").update(`telegram-reg:${otpSecret()}`).digest();
}

function encryptStateSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", stateKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv.toString("base64"), cipher.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}

function decryptStateSecret(payload: string): string {
  const [ivB64, tagB64, dataB64] = (payload || "").split(".");
  if (!ivB64 || !tagB64 || !dataB64) throw new Error("Missing registration password");
  const decipher = createDecipheriv("aes-256-gcm", stateKey(), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]).toString("utf8");
}

function firstMissingStep(p: BotProfile): string | null {
  if (!p.fullName) return "ob_name";
  if (!p.age || p.age < 18) return "ob_age";
  if (!p.gender) return "ob_gender";
  if (!p.ageMin || !p.ageMax) return "ob_agerange";
  if (!p.city && !p.location) return "ob_city";
  if (!isKnownCountry(p.location)) return "ob_country";
  if (!p.photos || p.photos.length === 0) return "ob_photos";
  if (!p.languages || p.languages.length === 0) return "ob_language";
  return null;
}

function clearAutoFilledName(draft: OnboardingDraft, p: BotProfile): OnboardingDraft {
  // Web auto-creates a row with the Gmail display name on first Firebase
  // login. That is NOT a user-typed name — drop it so the user always types
  // their own name when nothing else was filled yet.
  if (draft.fullName && !p.age && !p.gender && !p.photos?.length) {
    return { ...draft, fullName: undefined };
  }
  return draft;
}

function draftFromProfile(p: BotProfile): OnboardingDraft {
  return {
    fullName: p.fullName || undefined,
    age: p.age ?? undefined,
    gender: p.gender ?? undefined,
    lookingFor: p.lookingFor || "everyone",
    ageMin: p.ageMin ?? undefined,
    ageMax: p.ageMax ?? undefined,
    city: p.city || p.location || undefined,
    location: p.location || undefined,
    latitude: p.latitude,
    longitude: p.longitude,
    photos: p.photos ? [...p.photos] : [],
    bio: p.bio || undefined,
    interests: p.interests ? [...p.interests] : [],
    favorites: p.favorites ? [...p.favorites] : [],
    languages: p.languages ? [...p.languages] : [],
    occupation: p.occupation || undefined,
    education: p.education || undefined,
    telegramVisible: p.telegramVisible ?? true,
  };
}

const GENDER_LABELS: Record<string, string> = { woman: "Woman", man: "Man", non_binary: "Non-binary", prefer_not_to_say: "—" };
const LOOKING_LABELS: Record<string, string> = { woman: "Women", man: "Men", everyone: "Everyone" };

function profileCaption(p: BotProfile, distanceKm?: number | null): string {
  const lines = [`${p.fullName || "Someone"}${p.age ? `, ${p.age}` : ""}`];
  const genderLine = [p.gender ? GENDER_LABELS[p.gender] || p.gender : "", p.lookingFor ? `looking for ${LOOKING_LABELS[p.lookingFor] || p.lookingFor}` : ""].filter(Boolean).join(" • ");
  if (genderLine) lines.push(`⚧ ${genderLine}`);
  const place = [p.city || p.location, distanceKm != null ? `${distanceKm} km away` : ""].filter(Boolean).join(" • ");
  if (place) lines.push(` ${place}`);
  if (p.bio) lines.push(`\n${p.bio}`);
  if (p.occupation || p.education) lines.push(`💼 ${[p.occupation, p.education].filter(Boolean).join(" • ")}`);
  if (p.verified === "verified") lines.push("✅ Verified profile");
  if (p.interests && p.interests.length > 0) lines.push(`\n ${p.interests.slice(0, 8).join(", ")}`);
  return lines.join("\n");
}

function lifestyleLine(p: BotProfile): string {
  const parts: string[] = [];
  if (p.height) parts.push(`${p.height} cm`);
  if (p.smoking && p.smoking !== "prefer_not_to_say") parts.push(`smokes: ${p.smoking.replace(/_/g, " ")}`);
  if (p.drinking && p.drinking !== "prefer_not_to_say") parts.push(`drinks: ${p.drinking}`);
  if (p.exercise) parts.push(`exercise: ${p.exercise}`);
  if (p.diet && p.diet !== "omnivore") parts.push(`diet: ${p.diet}`);
  if (p.kids && p.kids !== "not_sure") parts.push(`kids: ${p.kids.replace(/_/g, " ")}`);
  if (p.politics && p.politics !== "not_political") parts.push(`politics: ${p.politics}`);
  if (p.religion && p.religion !== "prefer_not_to_say") parts.push(p.religion);
  if (p.ethnicity && p.ethnicity !== "prefer_not_to_say") parts.push(p.ethnicity.replace(/_/g, " "));
  if (p.zodiac) parts.push(p.zodiac);
  return parts.length ? `🌿 ${parts.join(" • ")}` : "";
}

function fullProfileCaption(p: BotProfile, distanceKm?: number | null): string {
  const lines = [profileCaption(p, distanceKm)];
  if (p.languages?.length) lines.push(`\n🗣 ${p.languages.join(", ")}`);
  if (p.favorites?.length) lines.push(` ${p.favorites.slice(0, 8).join(", ")}`);
  const lifestyle = lifestyleLine(p);
  if (lifestyle) lines.push(`\n${lifestyle}`);
  return lines.join("\n");
}

async function touchProfileSeen(state: BotState): Promise<void> {
  await apiPost(state, "/api/profile", { lastSeenAt: new Date().toISOString() });
}

// Human-readable presence from bot activity + profile heartbeat.
// "Online" strictly means active in the bot within 2 minutes — Telegram
// bots cannot see keystrokes, so there is no fake "typing…" indicator.
export function formatAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.max(1, Math.floor(diff / 60_000))}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(ts).toLocaleDateString();
}

export function presenceLine(botSeen?: number, profileSeen?: string | null): string {
  const now = Date.now();
  if (botSeen && now - botSeen < 120_000) return "🟢 online now (bot)";
  const profTs = profileSeen ? new Date(profileSeen).getTime() || 0 : 0;
  if (profTs && now - profTs < 300_000) return "🟢 active recently (web/app)";
  const candidates = [botSeen || 0, profTs].filter(Boolean);
  if (!candidates.length) return "🌙 last seen unknown";
  return `🕒 active ${formatAgo(Math.max(...candidates))}`;
}

async function partnerPresence(
  caller: BotState,
  partnerUid: string,
): Promise<{ line: string; chattingNow: boolean; chatId?: number; telegramId?: string }> {
  const [contact, prof] = await Promise.all([
    getMatchContact(partnerUid).catch(() => null),
    apiGet<BotProfile>(caller, `/api/profile?uid=${encodeURIComponent(partnerUid)}`).catch(() => null),
  ]);
  let botSeen: number | undefined;
  let chatId: number | undefined;
  if (contact?.telegramId) {
    const partnerState = await getBotState(contact.telegramId).catch(() => null);
    botSeen = partnerState?.lastBotSeen;
    // A chat that logged out must not receive live relays or show as
    // "chatting now" — treat it like the bot was never opened (queue instead).
    chatId = partnerState?.loggedOut ? undefined : partnerState?.chatId;
  }
  return {
    line: presenceLine(botSeen, prof?.lastSeenAt),
    chattingNow: Boolean(chatId),
    chatId,
    telegramId: contact?.telegramId,
  };
}

function suggestionKeyboard(targetUid: string) {
  return inlineKeyboard([
    [
      { text: "❤️ Like", callback_data: `like:${targetUid}` },
      { text: "⭐ Super", callback_data: `super:${targetUid}` },
    ],
    [
      { text: "👎 Pass", callback_data: `pass:${targetUid}` },
      { text: "➡ Next", callback_data: "next" },
    ],
    [{ text: "👀 View full profile", callback_data: `view:${targetUid}` }],
    [{ text: "💌 Send compliment", callback_data: `compliment:${targetUid}` }],
    [{ text: "🚩 Report / block", callback_data: `safety:${targetUid}` }],
  ]);
}

const MAIN_MENU = [
  "💘 /browse — someone new",
  "💌 /likes — who liked you",
  "🎉 /matches — your matches",
  "💬 /chat — chat with matches here",
  "👀 /views — profile visitors",
  "💬 /compliments — compliments",
  "🔗 /referral — referral stats",
  "👤 /profile — your profile",
  "✏️ /edit — change details",
  "🎛 /filters — tune suggestions",
  "🌟 /daily — daily picks",
  "👑 /premium — plan, quotas, upgrade",
  "📍 /location — set location via map",
  "🔑 /login — link web account",
  "🛡️ /appeal — banned? request review",
  "💡 /feedback — send feedback",
  "❓ /help — all commands",
].join("\n");

async function sendMainMenu(chatId: number): Promise<void> {
  await sendMessage(chatId, `What next?\n\n${MAIN_MENU}`);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export async function handleTelegramUpdate(update: TelegramUpdate): Promise<void> {
  try {
    const owner = update.message?.from || update.callback_query?.from;
    if (!owner) return;
    const ownerId = String(owner.id);
    const claimed = await getBotState(ownerId);
    // Telegram retries updates when a webhook response is slow. Persisting the
    // last processed update makes callbacks/messages idempotent across retries.
    if (typeof claimed.lastUpdateId === "number" && update.update_id <= claimed.lastUpdateId) return;
    claimed.lastUpdateId = update.update_id;
    claimed.tgId = ownerId;
    claimed.chatId = update.message?.chat?.id || update.callback_query?.message?.chat?.id;
    // Presence heartbeat: every interaction marks the user active in bot.
    claimed.lastBotSeen = Date.now();
    await setBotState(ownerId, claimed);
    // Throttled profile heartbeat (web "last seen" stays fresh too).
    if (claimed.uid && (!claimed.lastSeenTouch || Date.now() - claimed.lastSeenTouch > 120_000)) {
      claimed.lastSeenTouch = Date.now();
      await setBotState(ownerId, claimed);
      touchProfileSeen(claimed).catch(() => {});
    }
    if (update.callback_query) {
      await handleCallback(update.callback_query);
      return;
    }
    const msg = update.message;
    if (!msg || !msg.from) return;
    if (msg.chat?.type && msg.chat.type !== "private") {
      await sendMessage(msg.chat.id, "👋 Please chat with me privately: @MeetzoExclusiveBot");
      return;
    }
    await handleMessage(msg.chat.id, msg.from, msg.text?.trim() || "", msg);
  } catch (err) {
    console.error("Telegram engine error:", err);
    const chatId = update.message?.chat?.id || update.callback_query?.message?.chat?.id;
    if (chatId) {
      await sendMessage(chatId, "⚠️ Something went wrong while processing that. Your data is safe. Please try again or send /help.");
    }
  }
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

async function handleMessage(
  chatId: number,
  from: TelegramUser,
  text: string,
  msg: { message_id: number; photo?: { file_id: string }[]; location?: { latitude: number; longitude: number; horizontal_accuracy?: number } },
): Promise<void> {
  const telegramId = String(from.id);
  const state = await getBotState(telegramId);
  state.tgId = telegramId;
  state.chatId = chatId;

  // Photo messages are only meaningful during photo steps.
  if (msg.photo && msg.photo.length > 0) {
    await handleIncomingPhoto(chatId, from, state, msg.photo[msg.photo.length - 1].file_id);
    return;
  }
  if (msg.location) {
    await handleIncomingLocation(chatId, state, msg.location.latitude, msg.location.longitude, msg.location.horizontal_accuracy);
    return;
  }

  if (text.startsWith("/")) {
    const command = text.slice(1).split(/\s+/)[0].toLowerCase().split("@")[0];
    await handleCommand(chatId, from, state, command, text);
    return;
  }

  // In-match chat mode (only when no onboarding/edit step is active):
  // relay free text and photos to the match partner inside Telegram.
  if (state.step === "idle" && state.activeChatUid) {
    const photoId = msg.photo?.length ? msg.photo[msg.photo.length - 1].file_id : undefined;
    if (photoId || text) {
      await relayChatMessage(chatId, msg.message_id, from, state, text, photoId);
      return;
    }
  }

  // Quick-reply buttons arrive as plain text.
  if (text === BTN_SKIP) {
    await handleSkip(chatId, state);
    return;
  }
  if (text === BTN_DONE || text.toLowerCase() === "/done") {
    await handleDone(chatId, state);
    return;
  }

  switch (state.step) {
    case "ob_name":
      await stepName(chatId, state, text);
      return;
    case "ob_age":
      await stepAge(chatId, state, text);
      return;
    case "ob_agerange":
      await stepAgeRange(chatId, state, text);
      return;
    case "ob_city":
      await stepCity(chatId, state, text);
      return;
    case "ob_country":
      await stepCountry(chatId, state, text);
      return;
    case "ob_location":
      await stepLocationText(chatId, state);
      return;
    case "edit_location":
      await editLocationText(chatId, state);
      return;
    case "ob_bio":
      await stepBio(chatId, state, text);
      return;
    case "ob_interests":
      await stepInterests(chatId, state, text);
      return;
    case "ob_favorites":
      await stepFavorites(chatId, state, text);
      return;
    case "login_email":
      await loginEmail(chatId, state, text);
      return;
    case "login_code":
      await loginCode(chatId, from, state, text);
      return;
    case "reg_email":
      await regEmailStep(chatId, state, text);
      return;
    case "reg_password":
      await regPasswordStep(chatId, state, text);
      return;
    case "reg_code":
      await regCodeStep(chatId, from, state, text);
      return;
    case "edit_value":
      await editValue(chatId, state, text);
      return;
    case "edit_agerange": {
      const parts = text.replace(/[^0-9\- ]/g, "").split(/[- ]+/).filter(Boolean).map(Number);
      if (parts.length !== 2 || parts[0] < 18 || parts[1] > 120 || parts[0] > parts[1]) {
        await sendMessage(chatId, "Send a range like `25-40` (ages 18–120, min first).");
        return;
      }
      await saveProfileEdits(chatId, state, { ageMin: parts[0], ageMax: parts[1] });
      return;
    }
    case "report_reason":
      await reportReason(chatId, state, text);
      return;
    case "filter_age":
      await filterAge(chatId, state, text);
      return;
    case "filter_distance":
      await filterDistance(chatId, state, text);
      return;
    case "filter_location":
      await filterLocation(chatId, state, text);
      return;
    case "filter_education":
      await filterEducation(chatId, state, text);
      return;
    case "compliment_text":
      await sendComplimentText(chatId, state, text);
      return;
    case "appeal_reason":
      await appealReason(chatId, state, text);
      return;
    case "appeal_details":
      await appealDetails(chatId, state, text);
      return;
    case "feedback_text":
      await feedbackText(chatId, state, text);
      return;
    default:
      break;
  }

  // Idle chit-chat: point back to actions.
  if (!state.uid) {
    await sendMessage(chatId, "👋 Hi! I'm the Meetzo bot. Send /start to create your profile or link your account.");
  } else {
    const me = await loadMyProfile(state).catch(() => null);
    if (me && !isProfileComplete(me)) {
      await sendMessage(chatId, " Your profile isn't finished yet. Send /start to continue where you left off.");
    } else {
      await sendMainMenu(chatId);
    }
  }
  await setBotState(telegramId, state);
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

async function handleCommand(
  chatId: number,
  from: TelegramUser,
  state: BotState,
  command: string,
  _raw: string,
): Promise<void> {
  switch (command) {
    case "start":
      await cmdStart(chatId, from, state);
      return;
    case "browse":
      await cmdBrowse(chatId, state);
      return;
    case "matches":
      await cmdMatches(chatId, state);
      return;
    case "chat":
      await cmdChat(chatId, state);
      return;
    case "views":
      await cmdViews(chatId, state);
      return;
    case "compliments":
      await cmdCompliments(chatId, state);
      return;
    case "referral":
      await cmdReferral(chatId, state, _raw);
      return;
    case "likes":
      await cmdLikes(chatId, state);
      return;
    case "profile":
      await cmdProfile(chatId, state);
      return;
    case "edit":
      await cmdEdit(chatId, state);
      return;
    case "filters":
      await cmdFilters(chatId, state);
      return;
    case "daily":
      await cmdDaily(chatId, state);
      return;
    case "settings":
      await cmdSettings(chatId, state);
      return;
    case "blocked":
      await cmdBlocked(chatId, state);
      return;
    case "premium":
      await cmdPremium(chatId, state);
      return;
    case "location":
      await cmdLocation(chatId, state);
      return;
    case "login":
      await cmdLogin(chatId, state);
      return;
    case "appeal":
      await cmdAppeal(chatId, state);
      return;
    case "feedback":
      await cmdFeedback(chatId, state);
      return;
    case "logout": {
      const tid = String(from.id);
      state.uid = undefined;
      state.idToken = undefined;
      state.tokenExp = undefined;
      state.step = "idle";
      state.draft = undefined;
      state.loggedOut = true;
      await setBotState(tid, state);
      // Also clear profiles.telegram_id here. The match + chat notification
      // workers resolve their target chat from that column, so a state-only
      // logout would keep paging this chat. Best-effort: state.loggedOut
      // already gates notifications on its own.
      try {
        await disconnectTelegram(tid);
      } catch { /* best-effort */ }
      await sendMessage(chatId, "👋 Logged out on this chat. Your profile is safe — send /start anytime to come back.", removeKeyboard());
      return;
    }
    case "cancel": {
      const tid = String(from.id);
      state.step = "idle";
      state.draft = state.uid ? undefined : state.draft;
      state.editField = undefined;
      await setBotState(tid, state);
      await sendMessage(chatId, "Cancelled ✅", removeKeyboard());
      await sendMainMenu(chatId);
      return;
    }
    case "back":
      await goBackStep(chatId, state);
      return;
    case "exit":
      state.activeChatUid = undefined;
      state.activeMatchId = undefined;
      await setBotState(String(from.id), state);
      await sendMessage(chatId, "👋 Left the chat. Send /chat to talk to a match again.");
      return;
    case "privacy":
      await sendMessage(
        chatId,
        "🔒 *Privacy notes*\n\n• Your Telegram username is hidden from strangers. It is shared only on *mutual match*, and only if you allow it (/edit → contact visibility).\n• Chat with THIS bot is not end-to-end encrypted. Messages you send here also appear in your shared web/app conversation (one chat everywhere).\n• Your location GPS coordinates are used only for distance; only your city is shown.\n• Report abuse anytime: reply here and our team reviews it.",
      );
      return;
    case "delete":
      await cmdDelete(chatId, state);
      return;
    case "help":
      await sendMessage(
        chatId,
        ` *Meetzo commands*\n\n${MAIN_MENU}\n\n🛟 /cancel — stop what you're doing\n↩ /back — previous onboarding step\n🚪 /exit — leave match chat\n🔒 /privacy — how your data is handled\n🚪 /logout — unlink this chat (profile stays safe)`,
      );
      return;
    default:
      await sendMessage(chatId, `Unknown command /${command}. Try /help 🙂`);
      return;
  }
}

// ---------------------------------------------------------------------------
// /start — new, returning, or incomplete accounts
// ---------------------------------------------------------------------------

async function cmdStart(chatId: number, from: TelegramUser, state: BotState): Promise<void> {
  const telegramId = String(from.id);
  if (state.loggedOut || !state.uid) {
    await setBotState(telegramId, state);
    await sendMessage(chatId, "👋 Choose an account for this chat. Your previous account will not be reopened automatically.", inlineKeyboard([
      [{ text: "✨ Create new profile", callback_data: "new_account" }],
      [{ text: "🔑 Log in (web/app account)", callback_data: "login_account" }],
    ]));
    return;
  }
  const linked = await getLinkedProfile(telegramId);
  if (linked?.uid) {
    state.uid = linked.uid;
    try {
      const me = await apiGet<BotProfile>(state, "/api/profile");
      // Keep the stored username fresh (usernames can change).
      if (from.username && me.telegramUsername !== from.username) {
        await apiPost(state, "/api/profile", { telegramUsername: from.username }).catch(() => {});
      }
      const missing = firstMissingStep(me);
      if (!missing) {
        state.step = "idle";
        state.draft = undefined;
        await setBotState(telegramId, state);
        await sendMessage(
          chatId,
          `👋 Welcome back, ${me.fullName}! Your profile is live.\n\n${MAIN_MENU}`,
          removeKeyboard(),
        );
        await deliverPendingMessages(chatId, state);
        return;
      }
      state.draft = clearAutoFilledName(draftFromProfile(me), me);
      await setBotState(telegramId, state);
      await sendMessage(chatId, `👋 Welcome back! Let's finish your profile ⬇`, removeKeyboard());
      await enterStep(chatId, state, firstMissingStep({ ...me, fullName: state.draft?.fullName || "" }) || missing);
      return;
    } catch (err) {
      console.error("Telegram start load failed:", err);
    }
  }

  state.step = "idle";
  await setBotState(telegramId, state);
  await sendMessage(
    chatId,
    `👋 *Welcome to Meetzo!*\n\nI'm a 100% chat-based dating bot — no app screens, no swiping decks. I suggest profiles right here, you tap  or 👎, and on a mutual match I connect you both directly on Telegram.\n\n🔒 18+ only. Your username stays hidden until you both match.\n\nHow do you want to begin?`,
    inlineKeyboard([
      [{ text: "✨ Create new profile", callback_data: "new_account" }],
      [{ text: "🔑 Log in (web account)", callback_data: "login_account" }],
    ]),
  );
}

// ---------------------------------------------------------------------------
// Onboarding steps
// ---------------------------------------------------------------------------

async function enterStep(chatId: number, state: BotState, step: string): Promise<void> {
  const telegramId = stateTelegramId(state);
  state.step = step;
  const draft = state.draft || {};
  switch (step) {
    case "ob_name":
      await setBotState(telegramId, state);
      await sendMessage(chatId, " *Step 1/10 — Your name*\n\nWhat should people call you?", removeKeyboard());
      return;
    case "ob_age":
      await setBotState(telegramId, state);
      await sendMessage(chatId, "🎂 *Step 2/10 — Your age*\n\nType your age (18+ only).");
      return;
    case "ob_gender":
      await setBotState(telegramId, state);
      await sendMessage(
        chatId,
        "👤 *Step 3/10 — Your gender*",
        inlineKeyboard([
          [
            { text: "Woman", callback_data: "obpick_gender_woman" },
            { text: "Man", callback_data: "obpick_gender_man" },
          ],
          [
            { text: "Non-binary", callback_data: "obpick_gender_non_binary" },
            { text: "⬅ Back", callback_data: "ob_back" },
          ],
        ]),
      );
      return;
    case "ob_looking":
      await setBotState(telegramId, state);
      await sendMessage(
        chatId,
        "💘 *Step 4/10 — Interested in*",
        inlineKeyboard([
          [
            { text: "Women", callback_data: "obpick_looking_woman" },
            { text: "Men", callback_data: "obpick_looking_man" },
          ],
          [
            { text: "Everyone", callback_data: "obpick_looking_everyone" },
            { text: "⬅ Back", callback_data: "ob_back" },
          ],
        ]),
      );
      return;
    case "ob_agerange": {
      const dmin = state.draft?.ageMin || 18;
      const dmax = state.draft?.ageMax || 50;
      await setBotState(telegramId, state);
      await sendMessage(
        chatId,
        `👥 *Step 5/11 — Partner age range (required)*\n\nWhat age range should your matches be? Send like \`25-40\` (current: ${dmin}-${dmax}).`,
      );
      return;
    }
    case "ob_city":
      await setBotState(telegramId, state);
      await sendMessage(
        chatId,
        `*Step 6/11 — Your city*\n\nWhich city do you live in?${draft.city ? ` (now: ${draft.city})` : ""}\nType city and country — e.g. Mumbai, India.`,
      );
      return;
    case "ob_location":
      await setBotState(telegramId, state);
      await sendMessage(
        chatId,
        " *Step 7/11 — Location (required)*\n\nTap the button below, then *move the map pin to your exact place* and send it. Telegram opens its map — drag the pin to your location → *Send Selected Location*.\n\nLive GPS also works (needs ≤1 km accuracy). Coordinates are used ONLY for distance — only your city is ever shown.",
        replyKeyboard([[{ text: " Share my location", request_location: true }]]),
      );
      return;
    case "ob_country":
      await setBotState(telegramId, state);
      await sendMessage(
        chatId,
        ` *Step 8/12 — Country (required)*\n\nPick from the full A–Z list (${countries.length} countries) or type it exactly.\n\n${draft.location && isKnownCountry(draft.location) ? `(now: ${draft.location})` : ""}`,
        countryPageKeyboard(0, "obcountry"),
      );
      return;
    case "ob_photos":
      await setBotState(telegramId, state);
      await sendMessage(
        chatId,
        `📸 *Step 9/12 — Your photos* (${draft.photos?.length || 0} added)\n\nSend at least 1 clear photo of you. Send more if you like, then tap ✅ Done.`,
        replyKeyboard([[{ text: BTN_DONE }]]),
      );
      return;
    case "ob_bio":
      await setBotState(telegramId, state);
      await sendMessage(chatId, " *Step 10/12 — Bio (optional)*\n\nA line or two about you. Or tap Skip ", replyKeyboard([[{ text: BTN_SKIP }]]));
      return;
    case "ob_interests":
      await setBotState(telegramId, state);
      await sendMessage(
        chatId,
        " *Step 11/12 — Interests (optional)*\n\nType a few comma-separated interests — e.g. `music, gym, travel`. Or tap Skip ",
        replyKeyboard([[{ text: BTN_SKIP }]]),
      );
      return;
    case "ob_favorites":
      await setBotState(telegramId, state);
      await sendMessage(
        chatId,
        " *Favorites (optional)*\n\nType a few favorites — e.g. `coffee, dogs, beaches`. Or tap Skip ",
        replyKeyboard([[{ text: BTN_SKIP }]]),
      );
      return;
    case "ob_language":
      await setBotState(telegramId, state);
      await sendMessage(
        chatId,
        "🗣 *Step 12/12 — Languages (required)*\n\nTap all languages you speak, then Done. At least 1 is required.",
        languageKeyboard(draft.languages || [], "oblang"),
      );
      return;
    case "ob_visible":
      await setBotState(telegramId, state);
      await sendMessage(
        chatId,
        " *Last thing — contact visibility*\n\nOn a mutual match, may I share your Telegram link (t.me/...) so you two can talk directly?",
        inlineKeyboard([
          [
            { text: "✅ Yes, share it", callback_data: "obpick_visible_yes" },
            { text: "🙈 Keep hidden", callback_data: "obpick_visible_no" },
          ],
          [{ text: "⬅ Back", callback_data: "ob_back" }],
        ]),
      );
      return;
    case "ob_confirm": {
      await setBotState(telegramId, state);
      const d = state.draft || {};
      const summary = [
        "🎉 *Almost done! Here's your profile:*",
        "",
        `👤 ${d.fullName || "—"}${d.age ? `, ${d.age}` : ""}`,
        `⚧ ${d.gender || "—"} • looking for ${d.lookingFor || "everyone"}${d.ageMin && d.ageMax ? ` (${d.ageMin}-${d.ageMax})` : ""}`,
        ` ${d.city || "—"}${d.location ? `, ${d.location}` : ""}`,
        d.occupation ? `💼 ${d.occupation}` : "",
        d.education ? `🎓 ${d.education}` : "",
        d.bio ? ` ${d.bio}` : "",
        d.interests?.length ? ` ${d.interests.join(", ")}` : "",
        d.favorites?.length ? ` ${d.favorites.join(", ")}` : "",
        d.languages?.length ? `🗣 ${d.languages.join(", ")}` : "",
        `📸 ${d.photos?.length || 0} photo(s)`,
        ` 🔗 🔗 Telegram link on match: ${d.telegramVisible === false ? "hidden" : "shared"}`,
      ]
        .filter(Boolean)
        .join("\n");
      if (d.photos?.length) {
        await sendMediaGroup(chatId, d.photos, summary);
      } else {
        await sendMessage(chatId, summary);
      }
      await sendMessage(
        chatId,
        "Create it?",
        inlineKeyboard([
          [{ text: "✅ Create my profile", callback_data: "ob_create" }],
          [{ text: "🔄 Start over", callback_data: "ob_restart" }],
        ]),
      );
      return;
    }
    default:
      state.step = "idle";
      await setBotState(telegramId, state);
      await sendMainMenu(chatId);
      return;
  }
}

function stateTelegramId(state: BotState): string {
  if (state.tgId) return state.tgId;
  // Fallback for bot-native accounts whose state predates tgId.
  if (state.uid?.startsWith("telegram_")) return state.uid.replace("telegram_", "");
  return "";
}

const STEP_ORDER = ["ob_name", "ob_age", "ob_gender", "ob_looking", "ob_agerange", "ob_city", "ob_location", "ob_country", "ob_photos", "ob_bio", "ob_interests", "ob_favorites", "ob_language", "ob_visible", "ob_confirm"];



const LANG_LABELS: Record<string, string> = {
  chinese: "Chinese",
  filipino: "Filipino",
  persian: "Persian",
  swahili: "Swahili",
};

// Full web parity: the exact languageOptions set from the shared profile
// types, so bot and web can never drift apart.
const LANGUAGES: { code: string; label: string }[] = languageOptions.map((code) => ({
  code,
  label: LANG_LABELS[code] || code.charAt(0).toUpperCase() + code.slice(1),
}));

function languageKeyboard(selected: string[], prefix: "oblang" | "editlang") {
  const rows: { text: string; callback_data: string }[][] = [];
  for (let i = 0; i < LANGUAGES.length; i += 3) {
    rows.push(
      LANGUAGES.slice(i, i + 3).map((l) => ({
        text: `${selected.includes(l.code) ? "✅ " : ""}${l.label}`,
        callback_data: `${prefix}_${l.code}`,
      })),
    );
  }
  rows.push([{ text: "✅ Done", callback_data: `${prefix}_done` }]);
  return inlineKeyboard(rows);
}

const COUNTRY_PAGE_SIZE = 24;

function countryPageCount(): number {
  return Math.max(1, Math.ceil(countries.length / COUNTRY_PAGE_SIZE));
}

function countryPageKeyboard(page: number, prefix: "obcountry" | "editcountry" = "obcountry") {
  const total = countryPageCount();
  const safe = Math.min(Math.max(0, page), total - 1);
  const slice = countries.slice(safe * COUNTRY_PAGE_SIZE, safe * COUNTRY_PAGE_SIZE + COUNTRY_PAGE_SIZE);
  const rows: { text: string; callback_data: string }[][] = [];
  for (let i = 0; i < slice.length; i += 2) {
    rows.push(slice.slice(i, i + 2).map((c) => ({ text: c, callback_data: `${prefix}_${c}` })));
  }
  const nav: { text: string; callback_data: string }[] = [];
  if (safe > 0) nav.push({ text: "⬅ Prev", callback_data: `${prefix}_p_${safe - 1}` });
  if (safe < total - 1) nav.push({ text: `More ➡ (${safe + 2}/${total})`, callback_data: `${prefix}_p_${safe + 1}` });
  if (nav.length) rows.push(nav);
  return inlineKeyboard(rows);
}

async function advance(chatId: number, state: BotState, fromStep: string): Promise<void> {
  const next = STEP_ORDER[STEP_ORDER.indexOf(fromStep) + 1] || "ob_confirm";
  await enterStep(chatId, state, next);
}

async function goBackStep(chatId: number, state: BotState): Promise<void> {
  const idx = STEP_ORDER.indexOf(state.step);
  if (idx <= 0) {
    await sendMessage(chatId, "You're already at the first step 🙂 — or /cancel to exit.");
    return;
  }
  const prev = STEP_ORDER[idx - 1];
  await sendMessage(chatId, "↩ Going back — your later answers are kept until you re-answer them.", removeKeyboard());
  await enterStep(chatId, state, prev);
}

// ---------------------------------------------------------------------------
// In-Telegram match chat relay (no web needed)
// ---------------------------------------------------------------------------

const CHAT_RATE_LIMIT = 20;
const CHAT_RATE_WINDOW_MS = 60_000;
const CHAT_MAX_CHARS = 2000;

async function relayChatMessage(
  chatId: number,
  messageId: number,
  from: TelegramUser,
  state: BotState,
  text: string,
  photoFileId?: string,
): Promise<void> {
  const telegramId = String(from.id);
  const partnerUid = state.activeChatUid || "";
  const matchId = state.activeMatchId || "";
  // Verify the match still exists (blocks/unmatch delete the row).
  let matches: { id: string; partner: string }[];
  try {
    matches = await apiGet<{ id: string; partner: string }[]>(state, "/api/matches");
  } catch (err) {
    console.error("Telegram relay match check failed:", telegramId, err);
    await sendMessage(chatId, "Couldn't verify the match (connection issue). Please try again in a moment.");
    return;
  }
  const match = matches.find((m) => m.partner === partnerUid && (!matchId || m.id === matchId));
  if (!match) {
    state.activeChatUid = undefined;
    state.activeMatchId = undefined;
    await setBotState(telegramId, state);
    await sendMessage(chatId, "This match has ended (unmatched or blocked). Send /matches to see the rest.");
    return;
  }
  // Basic anti-spam: sliding window per sender.
  const now = Date.now();
  const recent = (state.chatSentAt || []).filter((t) => now - t < CHAT_RATE_WINDOW_MS);
  if (recent.length >= CHAT_RATE_LIMIT) {
    await sendMessage(chatId, " Slow down a little — you're sending messages too fast. Try again in a minute.");
    return;
  }
  state.chatSentAt = [...recent, now];
  await setBotState(telegramId, state);

  // Bridge FIRST into the shared conversation (the exact store web/app
  // read): the message instantly appears in web/app chat, with match,
  // block, and quota rules enforced by the chat edge itself.
  let bridgeContent = text.slice(0, 2000);
  if (photoFileId && !text) {
    try {
      const file = await downloadTelegramPhoto(photoFileId);
      if (!file) throw new Error("Couldn't read that photo — try another one.");
      const url = await uploadPhotoBytes(state, file.bytes, file.ext);
      bridgeContent = JSON.stringify({ type: "image", url });
    } catch (err) {
      await sendMessage(chatId, err instanceof Error ? err.message : "Photo upload failed — try again.");
      return;
    }
  }
  try {
    await bridgeSendMessage(state, match.id, partnerUid, bridgeContent);
  } catch (err) {
    console.error("Telegram bridge to shared chat failed:", telegramId, partnerUid, err);
    await sendMessage(chatId, `Couldn't send that to the shared chat: ${err instanceof Error ? err.message : "try again"}.`);
    return;
  }

  const presence = await partnerPresence(state, partnerUid);
  if (!presence.telegramId || !presence.chatId) {
    // Partner never opened the bot: queue the message, auto-deliver on
    // open. Stays 100% inside Telegram — no web needed.
    const me = await apiGet<BotProfile>(state, "/api/profile").catch(() => null);
    try {
      await queueChatMessage({
        matchId: match.id,
        senderUid: state.uid || "",
        senderName: me?.fullName || telegramDisplayName(from),
        recipientUid: partnerUid,
        senderChatId: chatId,
        messageId,
        text: text.slice(0, 2000),
        hasPhoto: Boolean(photoFileId),
      });
      await sendMessage(chatId, "📩 They're not on the bot yet — saved! It delivers automatically the moment they open it. No web needed.");
    } catch (err) {
      await sendMessage(chatId, `Couldn't queue that: ${err instanceof Error ? err.message : "try again"}.`);
    }
    return;
  }
  const me = await apiGet<BotProfile>(state, "/api/profile").catch(() => null);
  const senderName = me?.fullName || telegramDisplayName(from);
  const notice = "⚠ Bot relay — not end-to-end encrypted. Be kind, no spam.";
  try {
    if (text) {
      const deliveredId = await sendMessage(presence.chatId, `💬 *${senderName}:*\n${text.slice(0, CHAT_MAX_CHARS)}`);
      if (!deliveredId) throw new Error("delivery failed");
    }
    if (photoFileId) {
      // copyMessage relays the photo without a "forwarded from" header.
      const ok = await copyChatMessage(presence.chatId, chatId, messageId, `💬 ${senderName}`);
      if (!ok) await sendMessage(presence.chatId, `💬 *${senderName}* sent a photo (couldn't be relayed).`);
    }
  } catch (err) {
    console.error("Telegram relay delivery failed:", telegramId, partnerUid, err);
    await sendMessage(chatId, "Couldn't deliver that (they may have blocked the bot). Try their t.me link from /matches.");
    return;
  }
  // ✓✓ receipt on the sender's own message.
  await setDeliveredReaction(chatId, messageId);
  // Seamless replies: open the reverse chat for the partner automatically.
  const partnerState = await getBotState(presence.telegramId as string);
  if (partnerState.activeChatUid !== state.uid) {
    partnerState.activeChatUid = state.uid;
    partnerState.activeMatchId = match.id;
    partnerState.tgId = presence.telegramId;
    await setBotState(presence.telegramId as string, partnerState);
    await sendMessage(presence.chatId as number, `💬 *${senderName}* started chatting with you here. Just type to reply, /exit to leave.\n${notice}`);
  }
}

// Flush queued offline messages waiting for this user. Verifies each match
// still exists, delivers text + photos, then opens the latest chat.
async function deliverPendingMessages(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) return;
  const pending = await getPendingMessages(state.uid);
  if (!pending.length) return;
  // A failed match lookup must not be read as "no matches": the old
  // `.catch(() => [])` turned every transient API error into "this sender is no
  // longer a match", and `markMessagesDelivered(stale)` then discarded the whole
  // backlog undelivered. Bail out instead and retry on the next bot activity.
  let matches: { id: string; partner: string }[];
  try {
    matches = await apiGet<{ id: string; partner: string }[]>(state, "/api/matches");
  } catch (err) {
    console.error("Telegram pending delivery skipped (match list unavailable):", err);
    return;
  }
  const livePartners = new Set(matches.map((m) => m.partner));
  const deliverable = pending.filter((m) => livePartners.has(m.senderUid));
  const stale = pending.filter((m) => !livePartners.has(m.senderUid)).map((m) => m.id);
  if (stale.length) await markMessagesDelivered(stale);
  if (!deliverable.length) return;
  await sendMessage(chatId, `📩 *${deliverable.length} message(s) arrived while you were away:*`);
  const done: number[] = [];
  let latest: (typeof deliverable)[number] | null = null;
  for (const m of deliverable.slice(0, 20)) {
    try {
      if (m.text) {
        await sendMessage(chatId, `💬 *${m.senderName || "Someone"}:*\n${m.text.slice(0, 2000)}`);
      }
      if (m.hasPhoto && m.senderChatId && m.messageId) {
        const ok = await forwardChatMessage(chatId, m.senderChatId, m.messageId);
        if (!ok && !m.text) await sendMessage(chatId, `💬 *${m.senderName || "Someone"}* sent a photo (couldn't be relayed).`);
      }
      done.push(m.id);
      latest = m;
    } catch (err) {
      console.error("Telegram pending delivery failed:", m.id, err);
    }
  }
  await markMessagesDelivered(done);
  if (latest) {
    const match = matches.find((m) => m.partner === latest.senderUid);
    state.activeChatUid = latest.senderUid;
    state.activeMatchId = match?.id;
    await setBotState(state.tgId || "", state);
    await sendMessage(chatId, `💬 Replying to *${latest.senderName || "them"}* — just type. /exit leaves.`);
  }
}

function renderBridgeContent(content: string): string {
  try {
    const parsed = JSON.parse(content) as { type?: string; url?: string; duration?: number };
    if (parsed?.type === "image") return "📷 Photo";
    if (parsed?.type === "audio") return `🎤 Voice note${typeof parsed.duration === "number" ? ` (${parsed.duration}s)` : ""}`;
  } catch {
    /* plain text */
  }
  return content.slice(0, 500);
}

function formatChatTime(iso: string): string {
  const t = new Date(iso).getTime();
  if (!t) return "";
  const d = new Date(t);
  const now = new Date();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === now.toDateString() ? time : `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${time}`;
}

// Catch-up from the SAME store web/app read: last messages, then mark the
// partner's messages read (mirrors web auto-receipts).
async function sendCatchUp(chatId: number, state: BotState, matchId: string, partnerUid: string, partnerName: string): Promise<void> {
  try {
    const history = await bridgeFetchHistory(state, matchId, 10);
    if (!history.length) return;
    const lines = history.map((m) => {
      const who = m.senderUid === state.uid ? "You" : partnerName;
      const text = renderBridgeContent(m.content);
      return `${m.senderUid === state.uid ? "➡" : "⬅"} *${who}* (${formatChatTime(m.timestamp)}):\n${text}`;
    });
    await sendMessage(chatId, `📜 *Recent conversation:*\n\n${lines.join("\n\n")}`);
    const unreadIds = history.filter((m) => m.senderUid === partnerUid && !m.read).map((m) => m.id);
    await bridgeMarkRead(state, matchId, partnerUid, unreadIds);
  } catch (err) {
    console.error("Telegram history catch-up failed:", err);
  }
}

async function cmdChat(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  await deliverPendingMessages(chatId, state);
  try {
    const matches = await apiGet<{ id: string; partner: string }[]>(state, "/api/matches");
    if (!matches.length) {
      await sendMessage(chatId, "🎉 No matches yet — /browse and tap  on people you like!");
      return;
    }
    const waiting = await getPendingMessages(state.uid);
    const waitingBySender = new Map<string, number>();
    for (const w of waiting) waitingBySender.set(w.senderUid, (waitingBySender.get(w.senderUid) || 0) + 1);
    await sendMessage(chatId, `💬 *Chat with a match here in Telegram* (${matches.length}):`);
    for (const m of matches.slice(0, 10)) {
      const p = await apiGet<BotProfile>(state, `/api/profile?uid=${encodeURIComponent(m.partner)}`).catch(() => null);
      const contact = await getMatchContact(m.partner);
      const name = p?.fullName || contact.displayName || "Someone";
      const presence = await partnerPresence(state, m.partner);
      const directLink = contactLink(contact);
      const reachable = Boolean(presence.chatId);
      const waitingCount = waitingBySender.get(m.partner) || 0;
      // Chat-here ALWAYS offered: offline partners get queued messages that
      // deliver the moment they open the bot. No web needed, ever.
      const buttons: { text: string; callback_data?: string; url?: string }[] = [
        { text: "💬 Chat here", callback_data: `chat:${m.id}` },
      ];
      if (directLink) buttons.push({ text: "✈ Telegram DM", url: directLink });
        buttons.push({ text: " Web chat", url: `${SITE_URL}/en/chat?match=${encodeURIComponent(m.id)}` });
      const rows = [];
      for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
      await sendMessage(
        chatId,
        `💘 *${name}*${p?.age ? `, ${p.age}` : ""}\n${presence.line}${presence.chattingNow ? " · 💬 chat open" : ""}${waitingCount ? `\n📩 ${waitingCount} waiting for them` : ""}${reachable ? "" : "\n📵 Offline — your messages queue up here"}`,
        inlineKeyboard(rows),
      );
    }
  } catch (err) {
    await sendMessage(chatId, `Couldn't load matches: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

async function stepName(chatId: number, state: BotState, text: string): Promise<void> {
  const name = text.slice(0, 60).trim();
  if (name.length < 2) {
    await sendMessage(chatId, "Please send a real name (2+ characters). 🙂");
    return;
  }
  state.draft = { ...(state.draft || {}), fullName: name };
  await advance(chatId, state, "ob_name");
}

async function stepAge(chatId: number, state: BotState, text: string): Promise<void> {
  const age = parseInt(text.replace(/[^0-9]/g, ""), 10);
  if (!Number.isFinite(age) || age < 18 || age > 120) {
    if (Number.isFinite(age) && age < 18) {
      state.step = "idle";
      await setBotState(stateTelegramId(state), state);
      await sendMessage(chatId, "🔞 Meetzo is strictly 18+. You can't create a profile yet.", removeKeyboard());
      return;
    }
    await sendMessage(chatId, "Please type a valid age between 18 and 120. 🙂");
    return;
  }
  state.draft = { ...(state.draft || {}), age };
  await advance(chatId, state, "ob_age");
}

async function stepCity(chatId: number, state: BotState, text: string): Promise<void> {
  const cleaned = text.trim().slice(0, 120);
  if (cleaned.length < 2) {
    await sendMessage(chatId, "Please type your city and country, e.g. Mumbai, India. 🙂");
    return;
  }
  const parts = cleaned.split(",").map((s) => s.trim()).filter(Boolean);
  const city = (parts[0] || cleaned).slice(0, 80);
  state.draft = { ...(state.draft || {}), city };
  await advance(chatId, state, "ob_city");
}

async function stepCountry(chatId: number, state: BotState, text: string): Promise<void> {
  const country = matchCountryName(text);
  if (!country) {
    await sendMessage(chatId, "I couldn't match that to a country. Tap a button above or type it exactly — e.g. India, United States.");
    return;
  }
  await resolveCountrySelection(chatId, state, country, false);
}

// Shared by onboarding, edit, and button flows: a typed/picked country is
// cross-checked against the GPS/map pin (same BigDataCloud provider as web).
// Mismatch pauses for an explicit choice instead of silently saving wrong data.
async function resolveCountrySelection(chatId: number, state: BotState, country: string, isEdit: boolean): Promise<void> {
  let lat: number | null | undefined;
  let lon: number | null | undefined;
  if (!isEdit) {
    lat = state.draft?.latitude;
    lon = state.draft?.longitude;
  } else {
    const me = await loadMyProfile(state).catch(() => null);
    lat = me?.latitude;
    lon = me?.longitude;
  }
  let geo: string | null = null;
  if (lat != null && lon != null) {
    const raw = await reverseGeocodeCountry(lat, lon);
    if (raw) geo = matchCountryName(raw);
  }
  if (geo && geo !== country) {
    state.pendingCountry = country;
    await setBotState(stateTelegramId(state), state);
    await sendMessage(
      chatId,
      `⚠ Your map pin is in *${geo}*, but you chose *${country}*. Which one is correct?`,
      inlineKeyboard([
        [{ text: `Use ${geo} (pin)`, callback_data: "country_use" }],
        [{ text: `Keep ${country}`, callback_data: "country_keep" }],
      ]),
    );
    return;
  }
  state.pendingCountry = undefined;
  if (!isEdit) {
    state.draft = { ...(state.draft || {}), location: country };
    await sendMessage(chatId, ` Country set to *${country}* ✅`, removeKeyboard());
    await advance(chatId, state, "ob_country");
  } else {
    await saveProfileEdits(chatId, state, { location: country });
  }
}

async function stepAgeRange(chatId: number, state: BotState, text: string): Promise<void> {
  const parts = text.replace(/[^0-9\- ]/g, "").split(/[- ]+/).filter(Boolean).map(Number);
  if (parts.length !== 2 || parts[0] < 18 || parts[1] > 120 || parts[0] > parts[1]) {
    await sendMessage(chatId, "Send a range like `25-40` (ages 18–120, min first).");
    return;
  }
  state.draft = { ...(state.draft || {}), ageMin: parts[0], ageMax: parts[1] };
  await advance(chatId, state, "ob_agerange");
}

async function stepBio(chatId: number, state: BotState, text: string): Promise<void> {
  state.draft = { ...(state.draft || {}), bio: text.slice(0, 500) };
  await advance(chatId, state, "ob_bio");
}

async function stepInterests(chatId: number, state: BotState, text: string): Promise<void> {
  const interests = text
    .split(",")
    .map((s) => s.trim().toLowerCase().slice(0, 40))
    .filter(Boolean)
    .slice(0, 12);
  state.draft = { ...(state.draft || {}), interests };
  await advance(chatId, state, "ob_interests");
}

async function stepFavorites(chatId: number, state: BotState, text: string): Promise<void> {
  const favorites = text
    .split(",")
    .map((s) => s.trim().toLowerCase().slice(0, 40))
    .filter(Boolean)
    .slice(0, 12);
  state.draft = { ...(state.draft || {}), favorites };
  await advance(chatId, state, "ob_favorites");
}

async function handleSkip(chatId: number, state: BotState): Promise<void> {
  switch (state.step) {
    case "edit_location":
      state.step = "idle";
      state.editField = undefined;
      state.draft = undefined;
      await setBotState(stateTelegramId(state), state);
      await sendMessage(chatId, "Kept your existing location ✅", removeKeyboard());
      return;
    case "ob_location":
      await sendMessage(
        chatId,
        ` Location is required to create your profile.\n\n${MAP_PIN_GUIDE}`,
        replyKeyboard([[{ text: " Share my location", request_location: true }]]),
      );
      return;
    case "ob_bio":
      state.draft = { ...(state.draft || {}), bio: "" };
      await advance(chatId, state, "ob_bio");
      return;
    case "ob_interests":
      state.draft = { ...(state.draft || {}), interests: [] };
      await advance(chatId, state, "ob_interests");
      return;
    case "appeal_details":
      await appealDetails(chatId, state, BTN_SKIP);
      return;
    case "ob_favorites":
      state.draft = { ...(state.draft || {}), favorites: [] };
      await advance(chatId, state, "ob_favorites");
      return;
    default:
      await sendMessage(chatId, "Nothing to skip here 🙂 — try /cancel to stop.");
      return;
  }
}

async function handleDone(chatId: number, state: BotState): Promise<void> {
  if (state.step === "ob_photos" || state.step === "edit_photos") {
    const photos = state.draft?.photos || [];
    if (photos.length === 0) {
      await sendMessage(chatId, "Please send at least 1 photo first 📸");
      return;
    }
    if (state.step === "edit_photos") {
      await saveProfileEdits(chatId, state, { photos });
      return;
    }
    await sendMessage(chatId, `Got ${photos.length} photo(s) ✅`, removeKeyboard());
    await advance(chatId, state, "ob_photos");
    return;
  }
  await sendMessage(chatId, "Nothing to finish here 🙂");
}

async function handleIncomingPhoto(chatId: number, from: TelegramUser, state: BotState, fileId: string): Promise<void> {
  const telegramId = String(from.id);
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first so I know whose profile these photos belong to 🙂");
    return;
  }
  if (state.step !== "ob_photos" && state.step !== "edit_photos") {
    await sendMessage(chatId, "Nice photo! 📸 To update your profile photos, use /edit → Photos.");
    return;
  }
  const photos = state.draft?.photos || [];
  if (photos.length >= 6) {
    await sendMessage(chatId, "That's 6 already — the max! Tap ✅ Done to continue.");
    return;
  }
  await sendMessage(chatId, " Uploading your photo…");
  try {
    const file = await downloadTelegramPhoto(fileId);
    if (!file) throw new Error("Couldn't read that photo — try another one.");
    const url = await uploadPhotoBytes(state, file.bytes, file.ext);
    state.draft = { ...(state.draft || {}), photos: [...photos, url] };
    await setBotState(telegramId, state);
    await sendMessage(chatId, `Photo ${photos.length + 1} saved ✅ Send another, or tap ✅ Done.`);
  } catch (err) {
    await sendMessage(chatId, err instanceof Error ? err.message : "Photo upload failed — try again.");
  }
}

async function handleIncomingLocation(chatId: number, state: BotState, lat: number, lon: number, accuracy?: number): Promise<void> {
  if (!state.uid) return;
  if (state.step !== "ob_location" && state.step !== "edit_location") {
    await sendMessage(chatId, "📍 Location noted! To update it on your profile, use /edit → Location.");
    return;
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    await sendMessage(chatId, "That location looks invalid — try sharing again, or /skip.");
    return;
  }
  // Map-pin selected points arrive WITHOUT accuracy (user moved the pin
  // themselves). Hold for explicit confirm so a wrong pin never silently
  // becomes the profile location. Live GPS shares carry accuracy and must
  // be within 1 km.
  if (accuracy === undefined || accuracy === null) {
    state.pendingLat = lat;
    state.pendingLon = lon;
    await setBotState(stateTelegramId(state), state);
    await sendMessage(
      chatId,
      ` *Confirm this point?*\n\nLat ${lat.toFixed(4)}, Lon ${lon.toFixed(4)}\n(Make sure the pin was on YOUR exact place.)`,
      inlineKeyboard([
        [{ text: "✅ Use this point", callback_data: "loc_use_point" }],
        [{ text: " Re-share with live GPS", callback_data: "loc_reshare" }],
      ]),
    );
    return;
  }
  if (!Number.isFinite(accuracy) || (accuracy as number) <= 0 || (accuracy as number) > 1000) {
    await sendMessage(chatId, " Live GPS accuracy is worse than 1 km. Turn on precise/high-accuracy location and share again — or open the map, move the pin to your exact place, and send that point instead.");
    return;
  }
  state.draft = { ...(state.draft || {}), latitude: lat, longitude: lon };
  if (state.step === "edit_location") {
    await saveProfileEdits(chatId, state, { latitude: lat, longitude: lon });
    return;
  }
  await sendMessage(chatId, " GPS location saved ✅ (accuracy within 1 km) — only your city will be shown to others.", removeKeyboard());
  await advance(chatId, state, "ob_location");
}

const MAP_PIN_GUIDE = "Tap the  button below — Telegram opens its map. *Drag the pin to your exact place*, then tap *Send Selected Location*. That point is saved as your location.";

async function stepLocationText(chatId: number, _state: BotState): Promise<void> {
  await sendMessage(chatId, `Typed locations are not accepted — I need an exact map point.\n\n${MAP_PIN_GUIDE}`);
}

async function editLocationText(chatId: number, _state: BotState): Promise<void> {
  await sendMessage(chatId, `Typed locations are not accepted — I need an exact map point.\n\n${MAP_PIN_GUIDE}`);
}

async function cmdLocation(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  const me = await loadMyProfile(state).catch(() => null);
  state.step = "edit_location";
  await setBotState(stateTelegramId(state), state);
  await sendMessage(
    chatId,
    ` *Your location*\n\nCity: ${me?.city || "—"}\nGPS: ${me?.latitude != null && me?.longitude != null ? "verified ✅" : "not set"}\n\n${MAP_PIN_GUIDE}`,
    replyKeyboard([[{ text: " Share my location", request_location: true }]]),
  );
}

async function saveOnboardingProfile(chatId: number, from: TelegramUser, state: BotState): Promise<void> {
  const telegramId = String(from.id);
  const d = state.draft || {};
  const missing: string[] = [];
  if (!d.fullName) missing.push("name");
  if (!d.age) missing.push("age");
  if (!d.gender) missing.push("gender");
  if (!d.lookingFor) missing.push("interested-in");
  if (!d.city) missing.push("city");
  if (!d.location || !isKnownCountry(d.location)) missing.push("country");
  if (!d.photos?.length) missing.push("photo");
  if (d.ageMin == null || d.ageMax == null) missing.push("partner-age-range");
  if (!d.languages?.length) missing.push("language");
  if (missing.length) {
    await sendMessage(chatId, `Still missing: *${missing.join(", ")}*. Send /start to fill ${missing[0]}. Your other answers are kept ✅`);
    return;
  }
  const payload = {
    fullName: d.fullName,
    age: d.age,
    gender: d.gender,
    lookingFor: d.lookingFor || "everyone",
    ageMin: d.ageMin ?? 18,
    ageMax: d.ageMax ?? 50,
    city: d.city,
    location: d.location && isKnownCountry(d.location) ? d.location : d.city,
    latitude: d.latitude ?? null,
    longitude: d.longitude ?? null,
    bio: d.bio || "",
    occupation: d.occupation || "",
    education: d.education || "",
    interests: d.interests || [],
    favorites: d.favorites || [],
    languages: d.languages && d.languages.length ? d.languages : ["english"],
    photos: d.photos,
    telegramId,
    telegramUsername: from.username || null,
    telegramVisible: d.telegramVisible === false ? 0 : 1,
  };
  const saveOnce = () => apiPost(state, "/api/profile", payload);
  try {
    try {
      await saveOnce();
    } catch (err) {
      if (state.uid && /already linked/i.test(err instanceof Error ? err.message : "")) {
        await unlinkStaleTelegram(telegramId, state.uid);
        await saveOnce();
      } else {
        throw err;
      }
    }
    // Update display name via backend API
    try {
      await apiPost(state, "/api/profile", { fullName: d.fullName }).catch(() => {});
    } catch {}
    state.step = "idle";
    state.draft = undefined;
    await setBotState(telegramId, state);
    await sendMessage(chatId, `🎉 *Your profile is LIVE, ${d.fullName}!*\n\nPeople can now discover you. Let me suggest someone ⬇`, removeKeyboard());
    await cmdBrowse(chatId, state);
  } catch (err) {
    await sendMessage(chatId, `Couldn't save: ${err instanceof Error ? err.message : "try again"}. Your answers are kept — tap ✅ Create my profile to retry.`);
  }
}

// ---------------------------------------------------------------------------
// /login — link an existing web/app account via email OTP (same account!)
// ---------------------------------------------------------------------------

async function cmdLogin(chatId: number, state: BotState): Promise<void> {
  state.step = "login_email";
  state.loginEmail = undefined;
  await setBotState(stateTelegramId(state), state);
  const who = state.uid ? " You're currently linked — sending a new email will *switch* this chat to that account." : "";
  await sendMessage(chatId, `🔑 *Link your Meetzo account*${who}\n\nSend the email address you use on the Meetzo website/app. I'll send a 6-digit code there.`, removeKeyboard());
}

async function loginEmail(chatId: number, state: BotState, text: string): Promise<void> {
  const email = text.trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) {
    await sendMessage(chatId, "That doesn't look like an email — try again, or /cancel.");
    return;
  }
  const now = Date.now();
  if (state.loginResendAt && now - state.loginResendAt < 60_000 && state.loginEmail === email) {
    await sendMessage(chatId, "I just sent a code — wait a minute before asking again 🙂");
    return;
  }
  try {
    const code = String(randomInt(100000, 1000000));
    await saveOtp(email, hashCode(code), new Date(now + 10 * 60 * 1000).toISOString());
    const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
    if (RESEND_API_KEY) {
      const emailResponse = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: process.env.OTP_FROM_EMAIL || "Meetzo <no-reply@meetzo.online>",
          to: [email],
          subject: "Your Meetzo Telegram link code",
          html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px"><h2>Your Meetzo link code</h2><p>Enter this in Telegram to link your account. Expires in 10 minutes.</p><div style="font-size:32px;font-weight:700;letter-spacing:8px;background:#f5f5f5;border-radius:12px;padding:16px;text-align:center">${code}</div></div>`,
        }),
      });
      if (!emailResponse.ok) throw new Error("Email delivery failed — please try again later.");
    } else {
      throw new Error("Email sending is not configured right now — try /start to create a new profile instead.");
    }
    state.loginEmail = email;
    state.loginResendAt = now;
    state.step = "login_code";
    await setBotState(stateTelegramId(state), state);
    await sendMessage(chatId, `📧 Code sent to ${email}! Type the 6 digits here (10 min expiry).`);
  } catch (err) {
    await sendMessage(chatId, err instanceof Error ? err.message : "Couldn't send the code — try again.");
  }
}

async function loginCode(chatId: number, from: TelegramUser, state: BotState, text: string): Promise<void> {
  const telegramId = String(from.id);
  const email = state.loginEmail || "";
  const code = text.trim();
  if (!/^\d{6}$/.test(code)) {
    await sendMessage(chatId, "Type the 6-digit code (numbers only).");
    return;
  }
  const otp = await getOtp(email);
  if (!otp) {
    await sendMessage(chatId, "No code found for that email — send /login to request a fresh one.");
    state.step = "idle";
    await setBotState(telegramId, state);
    return;
  }
  if (new Date(otp.expires_at).getTime() < Date.now()) {
    await deleteOtp(email);
    await sendMessage(chatId, "Code expired — send /login for a new one.");
    state.step = "idle";
    await setBotState(telegramId, state);
    return;
  }
  if (otp.attempts >= 5) {
    await deleteOtp(email);
    await sendMessage(chatId, "Too many wrong tries — send /login for a new code.");
    state.step = "idle";
    await setBotState(telegramId, state);
    return;
  }
  if (!safeEqualHash(hashCode(code), otp.code_hash)) {
    await incrementOtpAttempts(email).catch(() => {});
    await sendMessage(chatId, " Wrong code — try again.");
    return;
  }
  await deleteOtp(email).catch(() => {});

  // Check if email exists via backend API
    const checkRes = await fetch(`${API_URL()}/api/internal/user/by-email?email=${encodeURIComponent(email)}`, {
      headers: { "x-internal-secret": INTERNAL_SECRET() },
    });
    if (!checkRes.ok) {
      state.step = "idle";
      await setBotState(telegramId, state);
      await sendMessage(chatId, "Could not verify email. Please try again.");
      return;
    }
    const checkData = await checkRes.json() as { uid?: string } | null;
    if (!checkData?.uid) {
      state.step = "idle";
      await setBotState(telegramId, state);
      await sendMessage(chatId, "No Meetzo account uses that email yet. Send /start → ✨ Create new profile instead 🙂");
      return;
    }
    state.uid = checkData.uid;
    state.loggedOut = false;
    const idToken = await ensureIdToken(state, true);
    void idToken;
    // Stamp the Telegram link onto the SAME profile → one account everywhere.
    // If a stale row still holds this Telegram id, move the link (ownership
    // was just proven via email OTP) and retry once.
    const stampLink = () =>
      apiPost(state, "/api/profile", {
        telegramId,
        telegramUsername: from.username || null,
        telegramVisible: 1,
      });
    try {
      await stampLink();
    } catch (stampErr) {
      if (/already linked/i.test(stampErr instanceof Error ? stampErr.message : "")) {
        await unlinkStaleTelegram(telegramId, checkData.uid);
        await stampLink();
      } else {
        throw stampErr;
      }
    }
    try { const me = await apiGet<BotProfile>(state, "/api/profile").catch(() => null);
    state.step = "idle";
    state.loginEmail = undefined;
    if (me && isProfileComplete(me)) {
      await setBotState(telegramId, state);
      await sendMessage(chatId, `🔗 *Linked!* Welcome back, ${me.fullName} — this chat now uses your SAME account as web & app.\n\n${MAIN_MENU}`, removeKeyboard());
      await deliverPendingMessages(chatId, state);
      return;
    }
    state.draft = me
      ? clearAutoFilledName(draftFromProfile(me), me)
      : draftFromProfile({ uid: checkData.uid, fullName: "", age: null, gender: null, lookingFor: "everyone", ageMin: 18, ageMax: 60, bio: "", location: "", city: "", latitude: null, longitude: null, interests: [], languages: [], photos: [] } as BotProfile);
    await setBotState(telegramId, state);
    await sendMessage(chatId, "🔗 *Linked!* Now let's finish your profile ⬇", removeKeyboard());
    const missing = me ? firstMissingStep(me) : "ob_name";
    await enterStep(chatId, state, missing || "ob_confirm");
  } catch (err) {
    await sendMessage(chatId, `Link failed: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

// ---------------------------------------------------------------------------
// Registration: Gmail -> password -> OTP -> profile details
// ---------------------------------------------------------------------------

async function sendEmailCode(email: string, subject: string, heading: string): Promise<void> {
  const code = String(randomInt(100000, 1000000));
  await saveOtp(email, hashCode(code), new Date(Date.now() + 10 * 60 * 1000).toISOString());
  const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
  if (!RESEND_API_KEY) throw new Error("Email sending is not configured right now.");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.OTP_FROM_EMAIL || "Meetzo <no-reply@meetzo.online>",
      to: [email],
      subject,
      html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px"><h2>${heading}</h2><p>Enter this in Telegram to continue. Expires in 10 minutes.</p><div style="font-size:32px;font-weight:700;letter-spacing:8px;background:#f5f5f5;border-radius:12px;padding:16px;text-align:center">${code}</div></div>`,
    }),
  });
  if (!res.ok) throw new Error("Email delivery failed — please try again later.");
}

async function regEmailStep(chatId: number, state: BotState, text: string): Promise<void> {
  const telegramId = stateTelegramId(state);
  const email = text.trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) {
    await sendMessage(chatId, "That doesn't look like an email — try again, or /cancel.");
    return;
  }
  // Check if email exists via backend API
  try {
    const checkRes2 = await fetch(`${API_URL()}/api/internal/user/by-email?email=${encodeURIComponent(email)}`, {
      headers: { "x-internal-secret": INTERNAL_SECRET() },
    });
    if (!checkRes2.ok) {
      await sendMessage(chatId, `Couldn't check that email: try again.`);
      return;
    }
    const checkData2 = await checkRes2.json() as { uid?: string } | null;
    if (checkData2?.uid) {
      state.step = "idle";
      await setBotState(telegramId, state);
      await sendMessage(chatId, "An account with this email already exists 🙂 — send /login to link it here instead of creating a new one.");
      return;
    }
    state.regEmail = email;
    state.step = "reg_password";
    await setBotState(telegramId, state);
    await sendMessage(chatId, "🔒 Now choose a *password* (min 8 characters, at least one letter and one number). You'll use this email + password to log in on web/app too.", removeKeyboard());
  } catch (err) {
    await sendMessage(chatId, `Couldn't check that email: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

async function regPasswordStep(chatId: number, state: BotState, text: string): Promise<void> {
  const telegramId = stateTelegramId(state);
  const email = state.regEmail || "";
  if (!email) {
    state.step = "reg_email";
    await setBotState(telegramId, state);
    await sendMessage(chatId, "Let's start over — send your Gmail address.");
    return;
  }
  // Mirror the server's validatePasswordStrength (min 8, letter + digit) so a
  // password the bot accepts is also accepted by /api/auth/email/verify.
  if (text.length < 8 || text.length > 128 || !/[A-Za-z]/.test(text) || !/[0-9]/.test(text)) {
    await sendMessage(chatId, "Password must be 8–128 characters with at least one letter and one number. Try again, or /cancel.");
    return;
  }
  try {
    // SECURITY: verify ownership of the email BEFORE creating the Firebase
    // account. Creating it first lets anyone squat a victim's address with
    // their own password and pre-hijack the account.
    await sendEmailCode(email, "Your Meetzo verification code", "Your Meetzo verification code");
    state.regPasswordEnc = encryptStateSecret(text);
    state.regResendAt = Date.now();
    state.step = "reg_code";
    await setBotState(telegramId, state);
    await sendMessage(chatId, `📧 Code sent to ${email}! Type the 6 digits here (10 min expiry).`);
  } catch (err) {
    await sendMessage(chatId, `Couldn't send the code: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

async function regCodeStep(chatId: number, from: TelegramUser, state: BotState, text: string): Promise<void> {
  const telegramId = String(from.id);
  const email = state.regEmail || "";
  const code = text.trim();
  if (!/^\d{6}$/.test(code)) {
    await sendMessage(chatId, "Type the 6-digit code (numbers only).");
    return;
  }
  const otp = await getOtp(email);
  if (!otp) {
    await sendMessage(chatId, "No code found — tap ✨ Create new profile from /start to restart.");
    state.step = "idle";
    await setBotState(telegramId, state);
    return;
  }
  if (new Date(otp.expires_at).getTime() < Date.now()) {
    await deleteOtp(email).catch(() => {});
    await sendMessage(chatId, "Code expired — tap ✨ Create new profile from /start for a new one.");
    state.step = "idle";
    await setBotState(telegramId, state);
    return;
  }
  if (otp.attempts >= 5) {
    await deleteOtp(email).catch(() => {});
    await sendMessage(chatId, "Too many wrong tries — tap ✨ Create new profile from /start for a new code.");
    state.step = "idle";
    await setBotState(telegramId, state);
    return;
  }
  if (!safeEqualHash(hashCode(code), otp.code_hash)) {
    await incrementOtpAttempts(email).catch(() => {});
    await sendMessage(chatId, " Wrong code — try again.");
    return;
  }
  // Do NOT delete the OTP here: /api/auth/email/verify consumes it itself
  // (single-use via consumeOtp). Deleting first made the final step of every
  // Telegram sign-up fail with "No verification code requested".
  try {
    // Create user via backend API (email/password)
    const createRes = await fetch(`${API_URL()}/api/auth/email/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ 
        email, 
        code,
        password: decryptStateSecret(state.regPasswordEnc || ""),
        fullName: telegramDisplayName(from) || ""
      }),
    });
    if (!createRes.ok) {
      const errData = await createRes.json().catch(() => ({})) as { error?: string };
      if (errData.error?.includes("already exists")) {
        state.step = "idle";
        state.regEmail = undefined;
        state.regPasswordEnc = undefined;
        await setBotState(telegramId, state);
        await sendMessage(chatId, "An account with this email already exists 🙂 — send /login to link it instead.");
        return;
      }
      throw new Error(errData.error || "Failed to create account");
    }
    const createData = await createRes.json() as { user?: { uid?: string } };
    const uid = createData.user?.uid;
    if (!uid) throw new Error("Could not create your account");
    state.uid = uid;
    state.loggedOut = false;
    await ensureIdToken(state, true);
    state.regEmail = undefined;
    state.regPasswordEnc = undefined;
    state.draft = { lookingFor: "everyone", languages: ["english"], photos: [], interests: [], telegramVisible: true };
    await setBotState(telegramId, state);
    await sendMessage(chatId, "✅ *Email verified!* Now let's build your profile. Made a mistake? Send /back anytime.", removeKeyboard());
    await enterStep(chatId, state, "ob_name");
  } catch (err) {
    await sendMessage(chatId, `Verification failed: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

// ---------------------------------------------------------------------------
// Browse — bot SUGGESTS profiles (no swipe deck)
// ---------------------------------------------------------------------------

async function loadMyProfile(state: BotState): Promise<BotProfile> {
  return apiGet<BotProfile>(state, "/api/profile");
}

// Mandatory match rules (same for browse + daily): gender preference, age
// range, shared language, and same country. Worker ranking (boost, then
// distance) is preserved — this only filters, never reorders.
function passesMandatoryFilters(me: BotProfile, p: BotProfile): boolean {
  if (me.lookingFor && me.lookingFor !== "everyone" && p.gender && p.gender !== me.lookingFor) return false;
  if (me.ageMin != null && p.age != null && p.age < me.ageMin) return false;
  if (me.ageMax != null && p.age != null && p.age > me.ageMax) return false;
  if (me.languages?.length && !(p.languages || []).some((l) => (me.languages || []).includes(l))) return false;
  if (isKnownCountry(me.location)) {
    const want = matchCountryName(me.location);
    const got = matchCountryName(p.location || "") || matchCountryName(p.city || "");
    if (got && got !== want) return false;
  }
  return true;
}

async function cmdBrowse(chatId: number, state: BotState): Promise<void> {
  const telegramId = stateTelegramId(state) || "";
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  let me: BotProfile;
  try {
    me = await loadMyProfile(state);
  } catch {
    await sendMessage(chatId, "Couldn't load your profile — send /start to reconnect.");
    return;
  }
  if (!isProfileComplete(me)) {
    await sendMessage(chatId, " Finish your profile first — send /start to continue.");
    return;
  }
  try {
    const params = new URLSearchParams({ limit: "10" });
    const filters = state.filters || {};
    const gender = filters.gender && filters.gender !== "everyone" ? filters.gender : me.lookingFor;
    if (gender && gender !== "everyone") params.set("gender", gender);
    if (filters.minAge || me.ageMin) params.set("minAge", String(filters.minAge || me.ageMin));
    if (filters.maxAge || me.ageMax) params.set("maxAge", String(filters.maxAge || me.ageMax));
    if (filters.maxDistanceKm) params.set("maxDistanceKm", String(filters.maxDistanceKm));
    if (filters.country) params.set("country", filters.country);
    else if (isKnownCountry(me.location)) params.set("country", me.location);
    if (filters.education) params.set("education", filters.education);
    if (filters.verifiedOnly) params.set("verifiedOnly", "true");
    const fetched = await apiGet<BotProfile[]>(state, `/api/discover?${params.toString()}`);
    const list = fetched.filter((p) => passesMandatoryFilters(me, p));
    const next = list.find((p) => p.uid !== state.lastSuggestionUid) || list[0];
    if (!next) {
      await sendMessage(chatId, "😴 Nobody matching your age, country and language right now — new people join daily, check back later.");
      return;
    }
    // "Someone likes you" hint (cheap, from the same backend the web uses).
    const likes = await apiGet<{ fromUid: string }[]>(state, "/api/likes").catch(() => []);
    if (likes.length > 0) {
      await sendMessage(chatId, `💌 Psst… *${likes.length} ${likes.length === 1 ? "person likes" : "people like"} you!* Send /likes to see.`);
    }
    state.lastSuggestionUid = next.uid;
    await setBotState(telegramId, state);
    await sendSuggestion(chatId, next);
  } catch (err) {
    await sendMessage(chatId, `Couldn't fetch suggestions: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

function filterSummary(filters: BotFilters | undefined): string {
  const f = filters || {};
  return [
    `Gender: ${f.gender || "profile preference"}`,
    `Age: ${f.minAge || 18}–${f.maxAge || 60}`,
    `Distance: ${f.maxDistanceKm ? `${f.maxDistanceKm} km` : "any"}`,
    `Verified only: ${f.verifiedOnly ? "yes" : "no"}`,
    f.country ? `Country/city: ${f.country}` : "",
    f.education ? `Education: ${f.education}` : "",
  ].filter(Boolean).join("\n");
}

async function cmdFilters(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  const filterMe = await loadMyProfile(state).catch(() => null);
  const filterNote = isPremiumProfile(filterMe) ? "" : "\n\n👑 Free plan: nearby up to 200 km. Worldwide + country search need Premium.";
  await sendMessage(
    chatId,
    `🎛 *Suggestion filters*\n\n${filterSummary(state.filters)}${filterNote}\n\nChoose a setting:`,
    inlineKeyboard([
      [
        { text: "Gender", callback_data: "filter_gender" },
        { text: "Age", callback_data: "filter_age" },
      ],
      [
        { text: "Distance", callback_data: "filter_distance" },
        { text: "Location", callback_data: "filter_location" },
      ],
      [
        { text: "Verified", callback_data: "filter_verified" },
        { text: "Education", callback_data: "filter_education" },
      ],
      [{ text: "♻ Reset filters", callback_data: "filter_reset" }],
    ]),
  );
}

async function cmdDaily(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  try {
    const daily = await apiGet<{ picks?: BotProfile[] } | BotProfile[]>(state, "/api/discover/daily-picks");
    const raw = Array.isArray(daily) ? daily : (daily.picks || []);
    // The endpoint doesn't know your preferences — apply the same mandatory
    // rules as browse so a daily pick can never mismatch.
    const me = await loadMyProfile(state).catch(() => null);
    const list = me ? raw.filter((p) => passesMandatoryFilters(me, p)) : raw;
    const p = list[0];
    if (!p) {
      await sendMessage(chatId, "🌟 No daily pick is available yet. Try /browse later.");
      return;
    }
    await sendMessage(chatId, "🌟 *Your daily pick*", removeKeyboard());
    await sendSuggestion(chatId, p);
  } catch (err) {
    await sendMessage(chatId, `Daily picks are temporarily unavailable: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

async function cmdSettings(chatId: number, _state: BotState): Promise<void> {
  await sendMessage(chatId, "⚙️ *Settings*\n\nUse /edit for profile and contact visibility. Use /filters for discovery preferences. Use /privacy for data controls.", inlineKeyboard([
    [{ text: " Edit profile", callback_data: "edit_menu" }],
    [{ text: "🎛 Edit filters", callback_data: "filters_menu" }],
    [{ text: "🔒 Privacy", callback_data: "privacy_menu" }],
  ]));
}

async function cmdBlocked(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  try {
    const blocked = await apiGet<{ uid: string; fullName?: string }[]>(state, "/api/blocked");
    if (!blocked.length) {
      await sendMessage(chatId, "🚫 You have no blocked profiles.");
      return;
    }
    await sendMessage(chatId, `🚫 *Blocked profiles (${blocked.length})*`);
    for (const item of blocked) {
      await sendMessage(chatId, item.fullName || "Profile", inlineKeyboard([[{ text: "Unblock", callback_data: `unblock:${item.uid}` }]]));
    }
  } catch (err) {
    await sendMessage(chatId, `Couldn't load blocked profiles: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

async function cmdDelete(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  await sendMessage(chatId, "⚠ This permanently deletes your profile, matches, messages and photos. This cannot be undone.", inlineKeyboard([
    [{ text: "Delete permanently", callback_data: "delete_confirm" }],
    [{ text: "Cancel", callback_data: "delete_cancel" }],
  ]));
}

async function sendSuggestion(chatId: number, p: BotProfile): Promise<void> {
  const caption = profileCaption(p, (p as BotProfile & { distanceKm?: number | null }).distanceKm ?? null);
  const kb = suggestionKeyboard(p.uid);
  if (p.photos?.length) {
    await sendPhoto(chatId, p.photos[0], caption, kb);
  } else {
    await sendMessage(chatId, caption, kb);
  }
}

async function doSwipe(
  chatId: number,
  messageId: number | undefined,
  from: TelegramUser,
  state: BotState,
  targetUid: string,
  action: "like" | "pass" | "super_like",
): Promise<void> {
  const telegramId = String(from.id);
  if (messageId) await removeInlineKeyboard(chatId, messageId);
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  try {
    const res = await apiPost<{ matched?: boolean; likesRemaining?: number }>(state, "/api/swipe", {
      targetUid,
      action,
    });
    if (action === "pass") {
      await cmdBrowse(chatId, state);
      return;
    }
    if (res.matched) {
      await celebrateMatch(chatId, state, targetUid, action === "super_like");
      return;
    }
    const label = action === "super_like" ? "⭐ Super Like sent!" : "❤️ Liked!";
    const left = res.likesRemaining;
    await sendMessage(chatId, `${label}${typeof left === "number" ? ` (${left} likes left today)` : ""} I'll tell you here the moment it's mutual 🤞`);
    await cmdBrowse(chatId, state);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "try again";
    await sendMessage(chatId, `Couldn't record that: ${msg}`);
    await setBotState(telegramId, state);
  }
}

async function celebrateMatch(chatId: number, state: BotState, partnerUid: string, isSuper: boolean): Promise<void> {
  // Confirm the match row exists, then reveal contacts (opt-in only).
  const [me, partner, myContact, partnerContact] = await Promise.all([
    apiGet<BotProfile>(state, "/api/profile").catch(() => null),
    apiGet<BotProfile>(state, `/api/profile?uid=${encodeURIComponent(partnerUid)}`).catch(() => null),
    getMatchContact(state.uid || ""),
    getMatchContact(partnerUid),
  ]);
  const partnerName = partner?.fullName || partnerContact.displayName || "Someone";
  const linkForMe = contactLink(partnerContact);

  const myLine = linkForMe
    ? `💬 Say hi directly: ${linkForMe}`
    : `💬 ${partnerName} hasn't shared a Telegram link — say hi on the Meetzo web app.`;

  const textA = `${isSuper ? "💘" : "🎉"} *It's a match${isSuper ? " (Super Like!)" : ""}!*\n\nYou and *${partnerName}* liked each other.\n\n${partner ? profileCaption(partner) + "\n\n" : ""}${myLine}\n\n⚠ Bot chat isn't end-to-end encrypted — your direct Telegram chat is between you two.`;
  const chatButtons = inlineKeyboard([
    [{ text: "💬 Chat here in Telegram", callback_data: `chat:${[state.uid || "", partnerUid].sort().join("_")}` }],
  ]);
  if (partner?.photos?.length) {
    await sendPhoto(chatId, partner.photos[0], textA, chatButtons);
  } else {
    await sendMessage(chatId, textA, chatButtons);
  }

  // Notify the other side inside THEIR Telegram chat, if they use the bot
  // and haven't logged out of it.
  if (partnerContact.found && partnerContact.telegramId) {
    const bState = await getBotState(partnerContact.telegramId);
    if (bState.chatId && !bState.loggedOut) {
      const linkForB = contactLink(myContact);
      const textB =
        `${isSuper ? "💘" : "🎉"} *It's a match${isSuper ? " (Super Like!)" : ""}!*\n\n*${me?.fullName || "Someone"}* liked you back.\n\n` +
        (linkForB ? `💬 Say hi directly: ${linkForB}` : `💬 They haven't shared a Telegram link — say hi on the Meetzo web app.`);
      if (me?.photos?.length) {
        await sendPhoto(bState.chatId, me.photos[0], textB);
      } else {
        await sendMessage(bState.chatId, textB);
      }
    }
  }
  await sendMessage(chatId, "Want more? /browse for the next suggestion 💘");
}

// ---------------------------------------------------------------------------
// /likes /matches /profile /edit
// ---------------------------------------------------------------------------

async function cmdLikes(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  try {
    const likes = await apiGet<{ fromUid: string; isSuperLike?: boolean }[]>(state, "/api/likes");
    if (!likes.length) {
      await sendMessage(chatId, "💌 No secret admirers yet. /browse to meet new people!");
      return;
    }
    await sendMessage(chatId, `💌 *${likes.length} ${likes.length === 1 ? "person likes" : "people like"} you:*`);
    for (const like of likes.slice(0, 5)) {
      const p = await apiGet<BotProfile>(state, `/api/profile?uid=${encodeURIComponent(like.fromUid)}`).catch(() => null);
      if (!p) continue;
      const caption = `${like.isSuperLike ? " " : ""}${profileCaption(p, (p as BotProfile & { distanceKm?: number | null }).distanceKm ?? null)}`;
      const kb = inlineKeyboard([
        [
          { text: "❤️ Like back", callback_data: `like:${p.uid}` },
          { text: "👎 Pass", callback_data: `pass:${p.uid}` },
        ],
      ]);
      if (p.photos?.length) {
        await sendPhoto(chatId, p.photos[0], caption, kb);
      } else {
        await sendMessage(chatId, caption, kb);
      }
    }
  } catch (err) {
    await sendMessage(chatId, `Couldn't load admirers: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

async function cmdMatches(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  try {
    const matches = await apiGet<{ id: string; partner: string; unreadBy?: string[] }[]>(state, "/api/matches");
    if (!matches.length) {
      await sendMessage(chatId, "🎉 No matches yet — /browse and tap  on people you like!");
      return;
    }
    await sendMessage(chatId, `🎉 *Your matches (${matches.length}):*`);
    for (const m of matches.slice(0, 10)) {
      try {
        const p = await apiGet<BotProfile>(state, `/api/profile?uid=${encodeURIComponent(m.partner)}`).catch(() => null);
        const contact: TelegramContact = await getMatchContact(m.partner).catch(() => ({ found: false }));
        const link = contactLink(contact);
        const name = p?.fullName || contact.displayName || "Someone";
        const unread = (m.unreadBy || []).includes(state.uid || "") ? "  new" : "";
        const line = `💘 *${name}*${p?.age ? `, ${p.age}` : ""}${p?.city ? ` — ${p.city}` : ""}${unread}\n${link ? `💬 Chat: ${link}` : "💬 Chat on the Meetzo web app"}`;
        await sendMessage(
          chatId,
          line,
          inlineKeyboard([
            [{ text: "💬 Chat here", callback_data: `chat:${m.id}` }],
            [{ text: " Web chat", url: `${SITE_URL}/en/chat?match=${encodeURIComponent(m.id)}` }],
            [{ text: "🚫 Unmatch", callback_data: `unmatch:${m.id}` }],
          ]),
        );
      } catch (cardErr) {
        console.error("Telegram match card failed:", m.id, cardErr);
      }
    }
  } catch (err) {
    await sendMessage(chatId, `Couldn't load matches: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

async function cmdViews(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  try {
    const views = await apiGet<{ viewerUid: string; viewedAt: string }[]>(state, "/api/profile-views");
    if (!views.length) {
      await sendMessage(chatId, "👀 Nobody has viewed your profile yet. /browse to meet people!");
      return;
    }
    await sendMessage(
      chatId,
      `👀 *Profile visitors (${views.length})*`,
      inlineKeyboard([[{ text: "🧹 Clear views", callback_data: "views_clear" }]]),
    );
    for (const view of views.slice(0, 10)) {
      const p = await apiGet<BotProfile>(state, `/api/profile?uid=${encodeURIComponent(view.viewerUid)}`).catch(() => null);
      if (!p) continue;
      const existingMatch = (await apiGet<{ id: string; partner: string }[]>(state, "/api/matches").catch(() => []))
        .find((match) => match.partner === p.uid);
      const keyboard = existingMatch
        ? inlineKeyboard([[{ text: "💬 Open match", callback_data: "matches_menu" }, { text: "🚫 Unmatch", callback_data: `unmatch:${existingMatch.id}` }]])
        : inlineKeyboard([[{ text: "❤️ Like", callback_data: `like:${p.uid}` }, { text: "👎 Pass", callback_data: `pass:${p.uid}` }]]);
      if (p.photos?.length) await sendPhoto(chatId, p.photos[0], profileCaption(p), keyboard);
      else await sendMessage(chatId, profileCaption(p), keyboard);
    }
  } catch (err) {
    await sendMessage(chatId, `Couldn't load profile views: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

async function cmdCompliments(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  try {
    const items = await apiGet<{ fromUid: string; toUid: string; text: string; sent: boolean }[]>(state, "/api/compliments");
    if (!items.length) {
      await sendMessage(chatId, "💬 No compliments yet. Send one from a profile's 💌 button.");
      return;
    }
    await sendMessage(chatId, `💬 *Recent compliments (${items.length})*`);
    for (const item of items.slice(0, 10)) {
      const uid = item.sent ? item.toUid : item.fromUid;
      const p = await apiGet<BotProfile>(state, `/api/profile?uid=${encodeURIComponent(uid)}`).catch(() => null);
      await sendMessage(chatId, `${item.sent ? "You →" : " You"} *${p?.fullName || "Someone"}*\n${item.text}`);
    }
  } catch (err) {
    await sendMessage(chatId, `Couldn't load compliments: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

async function cmdReferral(chatId: number, state: BotState, raw = ""): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  const code = raw.trim().split(/\s+/)[1]?.trim();
  if (code) {
    try {
      const result = await apiPost<{ bonusLikes?: number }>(state, "/api/referral/apply", { code });
      await sendMessage(chatId, ` Referral applied. You received ${result.bonusLikes || 5} bonus likes.`);
    } catch (err) {
      await sendMessage(chatId, `Referral could not be applied: ${err instanceof Error ? err.message : "try again"}.`);
    }
    return;
  }
  try {
    const me = await loadMyProfile(state);
    const stats = await apiGet<{ referralsCount: number; likesEarned: number }>(state, "/api/referral/stats");
    await sendMessage(chatId, ` *Referral program*\n\nYour code: ${me.referralCode || "not available"}\nReferrals: ${stats.referralsCount}\nBonus likes earned: ${stats.likesEarned}\n\nShare your code with a friend, then use /referral CODE to redeem one.`);
  } catch (err) {
    await sendMessage(chatId, `Couldn't load referral details: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

async function sendComplimentText(chatId: number, state: BotState, text: string): Promise<void> {
  const targetUid = state.editField || "";
  const compliment = text.trim().slice(0, 160);
  if (!targetUid || compliment.length < 2) {
    await sendMessage(chatId, "Please send a compliment with at least 2 characters, or /cancel.");
    return;
  }
  try {
    const result = await apiPost<{ matched?: boolean }>(state, "/api/compliment", { targetUid, text: compliment });
    state.step = "idle";
    state.editField = undefined;
    await setBotState(stateTelegramId(state), state);
    await sendMessage(chatId, result.matched ? "🎉 Your compliment created a match!" : "💌 Compliment sent!", removeKeyboard());
    if (result.matched) await celebrateMatch(chatId, state, targetUid, true);
  } catch (err) {
    await sendMessage(chatId, `Compliment failed: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

async function cmdAppeal(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  state.step = "appeal_reason";
  state.editField = undefined;
  await setBotState(stateTelegramId(state), state);
  await sendMessage(chatId, " *Appeal / support request*\n\nWhat's this about? (min 10 characters, e.g. why a ban should be reviewed)", removeKeyboard());
}

async function appealReason(chatId: number, state: BotState, text: string): Promise<void> {
  const reason = text.trim();
  if (reason.length < 10 || reason.length > 2000) {
    await sendMessage(chatId, "Reason must be 10–2000 characters. Try again, or /cancel.");
    return;
  }
  state.editField = reason;
  state.step = "appeal_details";
  await setBotState(stateTelegramId(state), state);
  await sendMessage(chatId, "Add any extra details (or /skip for none):");
}

async function appealDetails(chatId: number, state: BotState, text: string): Promise<void> {
  const reason = state.editField || "";
  const details = text === BTN_SKIP ? "" : text.trim().slice(0, 4000);
  try {
    await apiPost(state, "/api/appeal", { reason, details });
    state.step = "idle";
    state.editField = undefined;
    await setBotState(stateTelegramId(state), state);
    await sendMessage(chatId, "✅ Appeal submitted. Our team reviews these — usually within a few days.", removeKeyboard());
  } catch (err) {
    await sendMessage(chatId, `Appeal failed: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

async function cmdFeedback(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  state.step = "feedback_text";
  await setBotState(stateTelegramId(state), state);
  await sendMessage(chatId, "💡 *Feedback*\n\nTell us what's broken or what you'd love to see:", removeKeyboard());
}

async function feedbackText(chatId: number, state: BotState, text: string): Promise<void> {
  const message = text.trim().slice(0, 5000);
  if (message.length < 3) {
    await sendMessage(chatId, "Please write a little more 🙂, or /cancel.");
    return;
  }
  try {
    await apiPost(state, "/api/feedback", { subject: "Telegram bot feedback", message });
    state.step = "idle";
    await setBotState(stateTelegramId(state), state);
    await sendMessage(chatId, " Thanks! Your feedback was recorded.", removeKeyboard());
  } catch (err) {
    await sendMessage(chatId, `Couldn't send feedback: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

async function cmdPremium(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  const me = await loadMyProfile(state).catch(() => null);
  if (!me) {
    await sendMessage(chatId, "Couldn't load your account — send /start to reconnect.");
    return;
  }
  const active = isPremiumProfile(me);
  const expiry = me.premiumExpiresAt ? new Date(me.premiumExpiresAt).toLocaleDateString() : "—";
  const status = [
    "👑 *Premium*",
    "",
    `Plan: ${active ? `${me.planTier} (active ✅)` : "Free"}`,
    ...(active ? [`Renews/expires: ${expiry}`] : []),
    `Daily likes left: ${active ? "unlimited ∞" : (me.likesRemaining ?? "—")}`,
    `Super Likes: ${me.superLikesRemaining ?? "—"}`,
    `Compliments: ${me.complimentsRemaining ?? "—"}`,
    `Boost: ${me.boostActive ? "active 🔥" : "off"}`,
  ].join("\n");
  const subs = SUBSCRIPTION_PLANS.map((p) => `• *${p.label}* — ${p.price}${p.period} (${p.features.slice(0, 4).join(", ")})`).join("\n");
  const packs = CONSUMABLE_PACKS.map((p) => `• *${p.label}* — ${p.price} (${p.features.join(", ")})`).join("\n");
  await sendMessage(
    chatId,
    `${status}\n\n*Subscriptions*\n${subs}\n\n*One-time packs*\n${packs}\n\n💳 Payments happen securely on the Meetzo website (Razorpay) — your Telegram account gets the benefits instantly because it's the same account.`,
    inlineKeyboard([[{ text: "👑 Upgrade on web", url: `${SITE_URL}/en/premium` }]]),
  );
}

async function cmdProfile(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  const me = await loadMyProfile(state).catch(() => null);
  if (!me) {
    await sendMessage(chatId, "Couldn't load your profile — send /start to reconnect.");
    return;
  }
  if (!isProfileComplete(me)) {
    await sendMessage(chatId, " Your profile is incomplete — send /start to finish it.");
    return;
  }
  const caption = `👤 *Your profile*\n\n${profileCaption(me)}\n\n 🔗 🔗 Telegram link on match: ${me.telegramVisible === false ? "hidden 🙈" : "shared ✅"}\n\nChange anything with /edit`;
  if (me.photos.length > 1) {
    await sendMediaGroup(chatId, me.photos, caption);
  } else if (me.photos.length === 1) {
    await sendPhoto(chatId, me.photos[0], caption);
  } else {
    await sendMessage(chatId, caption);
  }
}

const EDIT_FIELDS: { id: string; label: string }[] = [
  { id: "fullName", label: " Name" },
  { id: "age", label: "🎂 Age" },
  { id: "agerange", label: "👥 Partner age" },
  { id: "gender", label: "👤 Gender" },
  { id: "lookingFor", label: "💘 Interested in" },
  { id: "city", label: " City" },
  { id: "country", label: " Country" },
  { id: "location", label: "📌 GPS location" },
  { id: "photos", label: "📸 Photos" },
  { id: "bio", label: " Bio" },
  { id: "interests", label: " Interests" },
  { id: "favorites", label: " Favorites" },
  { id: "lifestyle", label: "🌿 Lifestyle" },
  { id: "height", label: " Height" },
  { id: "incognito", label: "👻 Incognito" },
  { id: "languages", label: "🗣 Languages" },
  { id: "occupation", label: "💼 Occupation" },
  { id: "education", label: "🎓 Education" },
  { id: "telegramVisible", label: " Contact visibility" },
];

const LIFESTYLE_FIELDS: { key: string; label: string; options: { value: string; label: string }[] }[] = [
  { key: "smoking", label: "🚬 Smoking", options: [
    { value: "no", label: "No" }, { value: "yes_occasionally", label: "Occasionally" },
    { value: "yes_regularly", label: "Regularly" }, { value: "prefer_not_to_say", label: "Prefer not to say" },
  ] },
  { key: "drinking", label: " Drinking", options: [
    { value: "no", label: "No" }, { value: "socially", label: "Socially" },
    { value: "regularly", label: "Regularly" }, { value: "prefer_not_to_say", label: "Prefer not to say" },
  ] },
  { key: "exercise", label: " Exercise", options: [
    { value: "everyday", label: "Every day" }, { value: "often", label: "Often" },
    { value: "sometimes", label: "Sometimes" }, { value: "never", label: "Never" },
  ] },
  { key: "diet", label: "🥗 Diet", options: [
    { value: "vegan", label: "Vegan" }, { value: "vegetarian", label: "Vegetarian" },
    { value: "omnivore", label: "Omnivore" }, { value: "other", label: "Other" },
  ] },
  { key: "kids", label: "👶 Kids", options: [
    { value: "have_kids", label: "Have kids" }, { value: "want_kids", label: "Want kids" },
    { value: "dont_want_kids", label: "Don't want" }, { value: "not_sure", label: "Not sure" },
  ] },
  { key: "politics", label: "🗳 Politics", options: [
    { value: "liberal", label: "Liberal" }, { value: "moderate", label: "Moderate" },
    { value: "conservative", label: "Conservative" }, { value: "not_political", label: "Not political" },
  ] },
  { key: "religion", label: " Religion", options: [
    { value: "hinduism", label: "Hinduism" }, { value: "islam", label: "Islam" },
    { value: "christianity", label: "Christianity" }, { value: "sikhism", label: "Sikhism" },
    { value: "buddhism", label: "Buddhism" }, { value: "spiritual", label: "Spiritual" },
    { value: "atheist", label: "Atheist" }, { value: "other", label: "Other" },
    { value: "prefer_not_to_say", label: "Prefer not to say" },
  ] },
  { key: "ethnicity", label: " Ethnicity", options: [
    { value: "asian", label: "Asian" }, { value: "middle_eastern", label: "Middle Eastern" },
    { value: "white", label: "White" }, { value: "black", label: "Black" },
    { value: "multiracial", label: "Multiracial" }, { value: "other", label: "Other" },
    { value: "prefer_not_to_say", label: "Prefer not to say" },
  ] },
  { key: "zodiac", label: "♈ Zodiac", options: [
    { value: "aries", label: "Aries" }, { value: "taurus", label: "Taurus" },
    { value: "gemini", label: "Gemini" }, { value: "cancer", label: "Cancer" },
    { value: "leo", label: "Leo" }, { value: "virgo", label: "Virgo" },
    { value: "libra", label: "Libra" }, { value: "scorpio", label: "Scorpio" },
    { value: "sagittarius", label: "Sagittarius" }, { value: "capricorn", label: "Capricorn" },
    { value: "aquarius", label: "Aquarius" }, { value: "pisces", label: "Pisces" },
  ] },
];

async function sendLifestyleMenu(chatId: number): Promise<void> {
  const rows = [];
  for (let i = 0; i < LIFESTYLE_FIELDS.length; i += 2) {
    rows.push(LIFESTYLE_FIELDS.slice(i, i + 2).map((f) => ({ text: f.label, callback_data: `life_${f.key}` })));
  }
  await sendMessage(chatId, "🌿 *Lifestyle details*\n\nPick a section (each saves instantly):", inlineKeyboard(rows));
}

async function cmdEdit(chatId: number, state: BotState): Promise<void> {
  if (!state.uid) {
    await sendMessage(chatId, "Send /start first 🙂");
    return;
  }
  const rows = [];
  for (let i = 0; i < EDIT_FIELDS.length; i += 2) {
    rows.push(
      EDIT_FIELDS.slice(i, i + 2).map((f) => ({ text: f.label, callback_data: `edit_${f.id}` })),
    );
  }
  await sendMessage(chatId, " *What do you want to change?*", inlineKeyboard(rows));
}

async function startEditField(chatId: number, state: BotState, field: string): Promise<void> {
  const telegramId = stateTelegramId(state) || "";
  const me = await loadMyProfile(state).catch(() => null);
  state.draft = draftFromProfile(
    me || ({ uid: state.uid || "", fullName: "", age: null, gender: null, lookingFor: "everyone", ageMin: 18, ageMax: 60, bio: "", location: "", city: "", latitude: null, longitude: null, interests: [], languages: [], photos: [] } as BotProfile),
  );
  if (field === "photos") {
    state.step = "edit_photos";
    state.draft.photos = [];
    await setBotState(telegramId, state);
    await sendMessage(chatId, "📸 Send your new photos (replaces the old set). Tap ✅ Done when finished.", replyKeyboard([[{ text: BTN_DONE }]]));
    return;
  }
  if (field === "location") {
    state.step = "edit_location";
    await setBotState(telegramId, state);
    await sendMessage(
      chatId,
      `📌 *Update location*\n\n${MAP_PIN_GUIDE}`,
      replyKeyboard([[{ text: " Share my location", request_location: true }]]),
    );
    return;
  }
  if (field === "gender") {
    state.step = "edit_value";
    state.editField = field;
    await setBotState(telegramId, state);
    await sendMessage(
      chatId,
      "👤 Pick your gender:",
      inlineKeyboard([
        [
          { text: "Woman", callback_data: "editpick_gender_woman" },
          { text: "Man", callback_data: "editpick_gender_man" },
        ],
        [{ text: "Non-binary", callback_data: "editpick_gender_non_binary" }],
      ]),
    );
    return;
  }
  if (field === "lookingFor") {
    state.step = "edit_value";
    state.editField = field;
    await setBotState(telegramId, state);
    await sendMessage(
      chatId,
      "💘 Interested in:",
      inlineKeyboard([
        [
          { text: "Women", callback_data: "editpick_looking_woman" },
          { text: "Men", callback_data: "editpick_looking_man" },
        ],
        [{ text: "Everyone", callback_data: "editpick_looking_everyone" }],
      ]),
    );
    return;
  }
  if (field === "telegramVisible") {
    state.step = "edit_value";
    state.editField = field;
    await setBotState(telegramId, state);
    await sendMessage(
      chatId,
      " On a mutual match, share your Telegram link?",
      inlineKeyboard([
        [
          { text: "✅ Yes", callback_data: "editpick_visible_yes" },
          { text: "🙈 No", callback_data: "editpick_visible_no" },
        ],
      ]),
    );
    return;
  }
  if (field === "lifestyle") {
    await setBotState(telegramId, state);
    await sendLifestyleMenu(chatId);
    return;
  }
  if (field === "height") {
    state.step = "edit_value";
    state.editField = field;
    await setBotState(telegramId, state);
    await sendMessage(chatId, " Send your height in cm (e.g. 170), or /skip to clear it:", replyKeyboard([[{ text: BTN_SKIP }]]));
    return;
  }
  if (field === "incognito") {
    state.step = "edit_value";
    state.editField = field;
    await setBotState(telegramId, state);
    await sendMessage(
      chatId,
      "👻 *Incognito mode* (premium only — hides you from discovery)\n\nTurn it on?",
      inlineKeyboard([
        [
          { text: "Turn ON", callback_data: "editpick_incognito_on" },
          { text: "Turn OFF", callback_data: "editpick_incognito_off" },
        ],
      ]),
    );
    return;
  }
  if (field === "languages") {
    state.step = "edit_languages";
    state.editField = field;
    const current = state.draft?.languages || [];
    await setBotState(telegramId, state);
    await sendMessage(
      chatId,
      "🗣 Tap all languages you speak, then Done. At least 1 is required.",
      languageKeyboard(current, "editlang"),
    );
    return;
  }
  if (field === "agerange") {
    state.step = "edit_agerange";
    state.editField = field;
    await setBotState(telegramId, state);
    await sendMessage(chatId, "👥 Send the partner age range like `25-40` (18–120).");
    return;
  }
  if (field === "country") {
    state.step = "edit_value";
    state.editField = field;
    await setBotState(telegramId, state);
    await sendMessage(chatId, " Pick your country from the full A–Z list, or type it exactly:", countryPageKeyboard(0, "editcountry"));
    return;
  }
  const prompts: Record<string, string> = {
    fullName: " Send your new name:",
    age: "🎂 Send your new age (18–120):",
    city: " Send your new city:",
    bio: " Send your new bio (or /skip to clear it):",
    interests: " Send interests, comma-separated (or /skip to clear):",
    favorites: " Send favorites, comma-separated (or /skip to clear):",
    occupation: "💼 Send your occupation (or /skip to clear):",
    education: "🎓 Send your education (or /skip to clear):",
  };
  state.step = "edit_value";
  state.editField = field;
  await setBotState(telegramId, state);
  await sendMessage(chatId, prompts[field] || "Send the new value:", replyKeyboard([[{ text: BTN_SKIP }]]));
}

async function editValue(chatId: number, state: BotState, text: string): Promise<void> {
  const field = state.editField || "";
  const skip = text === BTN_SKIP;
  switch (field) {
    case "fullName": {
      if (skip || text.trim().length < 2) {
        await sendMessage(chatId, "Name needs 2+ characters 🙂");
        return;
      }
      await saveProfileEdits(chatId, state, { fullName: text.slice(0, 60).trim() });
      return;
    }
    case "age": {
      const age = parseInt(text.replace(/[^0-9]/g, ""), 10);
      if (!Number.isFinite(age) || age < 18 || age > 120) {
        await sendMessage(chatId, "Age must be 18–120 🙂");
        return;
      }
      await saveProfileEdits(chatId, state, { age });
      return;
    }
    case "city": {
      if (skip || text.trim().length < 2) {
        await sendMessage(chatId, "City needs 2+ characters 🙂");
        return;
      }
      const city = text.slice(0, 80).trim();
      await saveProfileEdits(chatId, state, { city });
      return;
    }
    case "country": {
      const country = matchCountryName(skip ? "" : text);
      if (!country) {
        await sendMessage(chatId, "Type a valid country exactly — e.g. India, United States — or tap a button above.");
        return;
      }
      await resolveCountrySelection(chatId, state, country, true);
      return;
    }
    case "bio":
      await saveProfileEdits(chatId, state, { bio: skip ? "" : text.slice(0, 500) });
      return;
    case "interests": {
      const interests = skip
        ? []
        : text.split(",").map((s) => s.trim().toLowerCase().slice(0, 40)).filter(Boolean).slice(0, 12);
      await saveProfileEdits(chatId, state, { interests });
      return;
    }
    case "height": {
      if (skip) {
        await saveProfileEdits(chatId, state, { height: null });
        return;
      }
      const height = parseInt(text.replace(/[^0-9]/g, ""), 10);
      if (!Number.isFinite(height) || height < 100 || height > 250) {
        await sendMessage(chatId, "Send height in cm between 100 and 250, or /skip to clear.");
        return;
      }
      await saveProfileEdits(chatId, state, { height });
      return;
    }
    case "favorites": {
      const favorites = skip
        ? []
        : text.split(",").map((s) => s.trim().toLowerCase().slice(0, 40)).filter(Boolean).slice(0, 12);
      await saveProfileEdits(chatId, state, { favorites });
      return;
    }
    case "occupation":
      await saveProfileEdits(chatId, state, { occupation: skip ? "" : text.slice(0, 100) });
      return;
    case "education":
      await saveProfileEdits(chatId, state, { education: skip ? "" : text.slice(0, 100) });
      return;
    default:
      await sendMessage(chatId, "Pick a field from /edit 🙂");
      return;
  }
}

async function saveProfileEdits(chatId: number, state: BotState, patch: Record<string, unknown>): Promise<void> {
  const telegramId = stateTelegramId(state) || "";
  try {
    await apiPost(state, "/api/profile", patch);
    state.step = "idle";
    state.editField = undefined;
    state.draft = undefined;
    await setBotState(telegramId, state);
    await sendMessage(chatId, "✅ Saved! Send /profile to see it.", removeKeyboard());
  } catch (err) {
    await sendMessage(chatId, `Couldn't save: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

async function reportReason(chatId: number, state: BotState, text: string): Promise<void> {
  const reportedUid = state.editField || "";
  const reason = text.trim().slice(0, 120);
  if (!reportedUid || reason.length < 3) {
    await sendMessage(chatId, "Please send a short reason (at least 3 characters), or /cancel.");
    return;
  }
  try {
    await apiPost(state, "/api/report", { reportedUid, reason, details: "Reported from Telegram bot" });
    await apiPost(state, "/api/block", { targetUid: reportedUid }).catch(() => {});
    state.step = "idle";
    state.editField = undefined;
    await setBotState(stateTelegramId(state), state);
    await sendMessage(chatId, "🚩 Report submitted and profile blocked. Thank you for helping keep Meetzo safe.");
  } catch (err) {
    await sendMessage(chatId, `Report failed safely: ${err instanceof Error ? err.message : "try again"}.`);
  }
}

async function saveFilters(chatId: number, state: BotState): Promise<void> {
  state.step = "idle";
  state.editField = undefined;
  await setBotState(stateTelegramId(state), state);
  await sendMessage(chatId, `✅ Filters saved.\n\n${filterSummary(state.filters)}\n\nSend /browse to use them.`, removeKeyboard());
}

async function filterAge(chatId: number, state: BotState, text: string): Promise<void> {
  const parts = text.replace(/[^0-9\- ]/g, "").split(/[- ]+/).filter(Boolean).map(Number);
  if (parts.length !== 2 || parts[0] < 18 || parts[1] > 120 || parts[0] > parts[1]) {
    await sendMessage(chatId, "Send a range like `25-40` (ages 18–120).");
    return;
  }
  state.filters = { ...(state.filters || {}), minAge: parts[0], maxAge: parts[1] };
  await saveFilters(chatId, state);
}

function isPremiumProfile(me: BotProfile | null): boolean {
  if (!me || me.planTier === "free" || me.premiumStatus !== "active") return false;
  // Mirror the API worker: an expired subscription is no longer premium even
  // when the stored status has not been swept yet.
  if (me.premiumExpiresAt) {
    const expires = new Date(me.premiumExpiresAt).getTime();
    if (!Number.isFinite(expires) || expires <= Date.now()) return false;
  }
  return true;
}

async function filterDistance(chatId: number, state: BotState, text: string): Promise<void> {
  const me = await loadMyProfile(state).catch(() => null);
  const premium = isPremiumProfile(me);
  if (text.trim().toLowerCase() === "any") {
    if (!premium) {
      await sendMessage(chatId, " Worldwide (any distance) needs Premium 👑 — free accounts search within 200 km. See /premium.", removeKeyboard());
      return;
    }
    state.filters = { ...(state.filters || {}), maxDistanceKm: undefined };
    await saveFilters(chatId, state);
    return;
  }
  const value = Number(text.replace(/[^0-9]/g, ""));
  if (!Number.isFinite(value) || value < 1 || value > 5000) {
    await sendMessage(chatId, "Send a distance in km between 1 and 5000, or type `any` (Premium).");
    return;
  }
  if (value > 200 && !premium) {
    await sendMessage(chatId, " Over 200 km needs Premium 👑 — saved as 200 km for now. See /premium to go worldwide.");
    state.filters = { ...(state.filters || {}), maxDistanceKm: 200 };
    await saveFilters(chatId, state);
    return;
  }
  state.filters = { ...(state.filters || {}), maxDistanceKm: value };
  await saveFilters(chatId, state);
}

async function filterLocation(chatId: number, state: BotState, text: string): Promise<void> {
  if (text.trim().toLowerCase() === "any") {
    state.filters = { ...(state.filters || {}), country: undefined };
    await saveFilters(chatId, state);
    return;
  }
  const me = await loadMyProfile(state).catch(() => null);
  if (!isPremiumProfile(me)) {
    await sendMessage(chatId, " Country-targeted search is a Premium 👑 feature (worldwide search). Free accounts search nearby. See /premium.", removeKeyboard());
    return;
  }
  const country = text.trim().slice(0, 80);
  if (!country) {
    await sendMessage(chatId, "Send a city or country name.");
    return;
  }
  state.filters = { ...(state.filters || {}), country };
  await saveFilters(chatId, state);
}

async function filterEducation(chatId: number, state: BotState, text: string): Promise<void> {
  const education = text.trim().toLowerCase() === "any" ? "" : text.trim().slice(0, 80);
  state.filters = { ...(state.filters || {}), education: education || undefined };
  await saveFilters(chatId, state);
}

// ---------------------------------------------------------------------------
// Callbacks (inline buttons)
// ---------------------------------------------------------------------------

async function handleCallback(query: {
  id: string;
  from: TelegramUser;
  message?: { message_id: number; chat?: { id: number } };
  data?: string;
}): Promise<void> {
  const chatId = query.message?.chat?.id;
  if (!chatId) {
    await answerCallback(query.id);
    return;
  }
  const data = query.data || "";
  const telegramId = String(query.from.id);
  const state = await getBotState(telegramId);
  state.tgId = telegramId;
  state.chatId = chatId;

  const done = async (text?: string) => answerCallback(query.id, text);

  if (data === "edit_menu") {
    await done();
    await cmdEdit(chatId, state);
    return;
  }
  if (data === "filters_menu") {
    await done();
    await cmdFilters(chatId, state);
    return;
  }
  if (data === "privacy_menu") {
    await done();
    await handleCommand(chatId, query.from, state, "privacy", "/privacy");
    return;
  }
  if (data === "matches_menu") {
    await done();
    await cmdMatches(chatId, state);
    return;
  }
  if (data === "ob_back") {
    await done();
    await goBackStep(chatId, state);
    return;
  }
  if (data.startsWith("oblang_") || data.startsWith("editlang_")) {
    await done();
    const isEdit = data.startsWith("editlang_");
    const code = data.replace(/^(ob|edit)lang_/, "");
    const draft = state.draft || {};
    const selected = new Set(draft.languages || []);
    if (code === "done") {
      if (!selected.size) {
        await sendMessage(chatId, "Pick at least 1 language first 🙂");
        return;
      }
      if (isEdit) {
        await saveProfileEdits(chatId, state, { languages: [...selected] });
      } else {
        state.draft = { ...draft, languages: [...selected] };
        await advance(chatId, state, "ob_language");
      }
      return;
    }
    const valid = (languageOptions as readonly string[]).includes(code);
    if (!valid) return;
    if (selected.has(code)) selected.delete(code);
    else selected.add(code);
    state.draft = { ...draft, languages: [...selected] };
    await setBotState(telegramId, state);
    // Edit the SAME message keyboard in place so rapid taps don't spam chat.
    const markup = languageKeyboard([...selected], isEdit ? "editlang" : "oblang");
    const edited = query.message ? await editInlineKeyboard(chatId, query.message.message_id, markup) : false;
    if (!edited) {
      await sendMessage(
        chatId,
        isEdit
          ? "🗣 Tap all languages you speak, then Done."
          : "🗣 *Step 12/12 — Languages (required)*\n\nTap all languages you speak, then Done.",
        markup,
      );
    }
    return;
  }
  if (data.startsWith("chat:")) {
    await done("Opening chat…");
    const matchId = data.slice("chat:".length);
    try {
      const matches = await apiGet<{ id: string; partner: string }[]>(state, "/api/matches");
      const match = matches.find((m) => m.id === matchId);
      if (!match) {
        await sendMessage(chatId, "That match no longer exists. Send /matches to refresh.");
        return;
      }
      const p = await apiGet<BotProfile>(state, `/api/profile?uid=${encodeURIComponent(match.partner)}`).catch(() => null);
      const presence = await partnerPresence(state, match.partner);
      state.activeChatUid = match.partner;
      state.activeMatchId = match.id;
      await setBotState(telegramId, state);
      await sendMessage(
        chatId,
        `💬 *Chatting with ${p?.fullName || "your match"}*\n${presence.line}${presence.chattingNow ? " · they have this chat open 💬" : ""}\n\nJust type — messages go straight to them here in Telegram AND appear in your shared web/app chat. Photos work too. A  means synced.\n\n⚠ Bot chat is NOT end-to-end encrypted.\n\n/exit leaves the chat.`,
        removeKeyboard(),
      );
      await sendCatchUp(chatId, state, match.id, match.partner, p?.fullName || "them");
    } catch (err) {
      await sendMessage(chatId, `Couldn't open chat: ${err instanceof Error ? err.message : "try again"}.`);
    }
    return;
  }
  if (data === "country_use" || data === "country_keep") {
    await done();
    const lat = state.step === "ob_country" ? state.draft?.latitude : (await loadMyProfile(state).catch(() => null))?.latitude;
    const lon = state.step === "ob_country" ? state.draft?.longitude : (await loadMyProfile(state).catch(() => null))?.longitude;
    let geo: string | null = null;
    if (lat != null && lon != null) {
      const raw = await reverseGeocodeCountry(lat, lon);
      if (raw) geo = matchCountryName(raw);
    }
    const chosen = data === "country_use" ? geo : state.pendingCountry;
    state.pendingCountry = undefined;
    if (!chosen) {
      await sendMessage(chatId, "Please pick your country again (tap a button or type it).");
      return;
    }
    if (state.step === "ob_country") {
      state.draft = { ...(state.draft || {}), location: chosen };
      await sendMessage(chatId, ` Country set to *${chosen}* ✅`, removeKeyboard());
      await advance(chatId, state, "ob_country");
    } else {
      await saveProfileEdits(chatId, state, { location: chosen });
    }
    return;
  }
  const countryPageMatch = /^(ob|edit)country_p_(\d+)$/.exec(data);
  if (countryPageMatch) {
    await done();
    const prefix = `${countryPageMatch[1]}country` as "obcountry" | "editcountry";
    const markup = countryPageKeyboard(Number(countryPageMatch[2]), prefix);
    const edited = query.message ? await editInlineKeyboard(chatId, query.message.message_id, markup) : false;
    if (!edited) {
      await sendMessage(chatId, " Pick your country from the full A–Z list, or type it:", markup);
    }
    return;
  }
  if (data.startsWith("obcountry_") || data.startsWith("editcountry_")) {
    await done();
    const isEdit = data.startsWith("editcountry_");
    const country = matchCountryName(data.replace(/^(ob|edit)country_/, ""));
    if (!country) {
      await sendMessage(chatId, "Type your country exactly — e.g. India, United States.");
      return;
    }
    await resolveCountrySelection(chatId, state, country, isEdit);
    return;
  }
  if (data === "filter_reset") {
    await done("Reset");
    state.filters = undefined;
    await setBotState(telegramId, state);
    await cmdFilters(chatId, state);
    return;
  }
  if (data === "loc_use_point") {
    await done("Saved");
    const lat = state.pendingLat;
    const lon = state.pendingLon;
    state.pendingLat = undefined;
    state.pendingLon = undefined;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      await sendMessage(chatId, "That point expired — please share the map location again.");
      return;
    }
    state.draft = { ...(state.draft || {}), latitude: lat as number, longitude: lon as number };
    if (state.step === "edit_location") {
      await saveProfileEdits(chatId, state, { latitude: lat, longitude: lon });
      return;
    }
    await sendMessage(chatId, " Map location saved ✅ — only your city will be shown to others.", removeKeyboard());
    await advance(chatId, state, "ob_location");
    return;
  }
  if (data === "loc_reshare") {
    await done();
    state.pendingLat = undefined;
    state.pendingLon = undefined;
    await setBotState(telegramId, state);
    await sendMessage(
      chatId,
      "Turn on precise/high-accuracy location, then tap the button. Or move the map pin and send that point.",
      replyKeyboard([[{ text: " Share my location", request_location: true }]]),
    );
    return;
  }
  if (data === "loc_gps" || data === "loc_manual" || data === "loc_skip") {
    await done();
    if (!state.uid) {
      await sendMessage(chatId, "Send /start first 🙂");
      return;
    }
    // Old choice buttons may still exist in chat history. Manual typing and
    // skip were removed — every location now comes from Telegram's map pin.
    await sendMessage(
      chatId,
      ` Location is set from the map.\n\n${MAP_PIN_GUIDE}`,
      replyKeyboard([[{ text: " Share my location", request_location: true }]]),
    );
    return;
  }
  if (data === "filter_gender") {
    await done();
    await sendMessage(chatId, "Choose a gender preference:", inlineKeyboard([
      [{ text: "Women", callback_data: "filterpick_gender_woman" }, { text: "Men", callback_data: "filterpick_gender_man" }],
      [{ text: "Everyone", callback_data: "filterpick_gender_everyone" }],
    ]));
    return;
  }
  if (data === "filter_verified") {
    await done();
    state.filters = { ...(state.filters || {}), verifiedOnly: !state.filters?.verifiedOnly };
    await saveFilters(chatId, state);
    return;
  }
  if (data === "filter_age" || data === "filter_distance" || data === "filter_location" || data === "filter_education") {
    await done();
    state.step = data.replace("filter_", "filter_");
    await setBotState(telegramId, state);
    const prompt: Record<string, string> = {
      filter_age: "Send an age range like `25-40`.",
      filter_distance: "Send max distance in km, e.g. `50`.",
      filter_location: "Send a city or country to search.",
      filter_education: "Send an education keyword, or `any` to clear.",
    };
    await sendMessage(chatId, prompt[state.step]);
    return;
  }
  if (data.startsWith("filterpick_gender_")) {
    await done();
    const value = data.replace("filterpick_gender_", "") as BotFilters["gender"];
    if (["woman", "man", "everyone"].includes(value || "")) {
      state.filters = { ...(state.filters || {}), gender: value };
      await saveFilters(chatId, state);
    }
    return;
  }
  if (data === "delete_cancel") {
    await done();
    await sendMessage(chatId, "Deletion cancelled ✅");
    return;
  }
  if (data === "delete_confirm") {
    await done("Deleting");
    try {
      await apiDelete(state, "/api/account");
      state.uid = undefined;
      state.idToken = undefined;
      state.tokenExp = undefined;
      state.step = "idle";
      state.draft = undefined;
      state.loggedOut = true;
      await setBotState(telegramId, state);
      await sendMessage(chatId, "Your Meetzo account and data were permanently deleted.", removeKeyboard());
    } catch (err) {
      await sendMessage(chatId, `Deletion failed safely: ${err instanceof Error ? err.message : "try again"}.`);
    }
    return;
  }
  if (data === "safety_cancel") {
    await done();
    await sendMessage(chatId, "Cancelled ✅");
    return;
  }
  if (data === "views_clear") {
    await done("Clearing");
    try {
      await apiDelete(state, "/api/profile-views");
      await sendMessage(chatId, "👀 Profile views cleared ✅");
    } catch (err) {
      await sendMessage(chatId, `Couldn't clear views: ${err instanceof Error ? err.message : "try again"}.`);
    }
    return;
  }
  if (data.startsWith("unblock:")) {
    await done("Unblocked");
    const target = data.slice("unblock:".length);
    try {
      await apiDelete(state, `/api/block?targetUid=${encodeURIComponent(target)}`);
      await sendMessage(chatId, "✅ Profile unblocked.");
    } catch (err) {
      await sendMessage(chatId, `Unblock failed: ${err instanceof Error ? err.message : "try again"}.`);
    }
    return;
  }

  // Account choice (no login yet).
  if (data === "new_account") {
    await done();
    state.step = "idle";
    await setBotState(telegramId, state);
    await sendMessage(
      chatId,
      "✨ *Create your account — here's everything I'll ask:*\n\n*Account (required)*\n1️⃣ Gmail address\n2️⃣ Password (min 6 chars)\n3️⃣ 6-digit email code\n\n*Profile (required)*\n- Name, Age (18+), Gender, Interested in, Partner age range\n- City, Map location, Country, At least 1 photo, Language\n\n*Optional — skippable anytime*\nBio, interests, favorites, occupation, education\n\nTakes ~2 minutes. Ready?",
      inlineKeyboard([
        [{ text: "Continue ➡️", callback_data: "reg_start" }],
        [{ text: "🚪 Exit", callback_data: "reg_exit" }],
      ]),
    );
    return;
  }
  if (data === "reg_start") {
    await done();
    state.step = "reg_email";
    state.regEmail = undefined;
    state.regPasswordEnc = undefined;
    await setBotState(telegramId, state);
    await sendMessage(
      chatId,
      "✨ *Step 1 — Gmail*\n\nSend your Gmail address. I'll verify it with a code next.",
      removeKeyboard(),
    );
    return;
  }
  if (data === "reg_exit") {
    await done();
    state.step = "idle";
    await setBotState(telegramId, state);
    await sendMessage(chatId, "No problem — your data wasn't saved. Send /start whenever you're ready 🙂", removeKeyboard());
    return;
  }
  if (data === "login_account") {
    await done();
    await cmdLogin(chatId, state);
    // cmdLogin doesn't persist (no telegram id handy there) — persist here.
    await setBotState(telegramId, state);
    return;
  }

  // Onboarding / edit pickers.
  if (data.startsWith("obpick_") || data.startsWith("editpick_")) {
    await done();
    const isEdit = data.startsWith("editpick_");
    const parts = data.replace("editpick_", "obpick_").split("_");
    const kind = parts[1];
    const value = parts.slice(2).join("_");
    if (kind === "gender" && ["woman", "man", "non_binary"].includes(value)) {
      if (isEdit) {
        await saveProfileEdits(chatId, state, { gender: value });
      } else {
        state.draft = { ...(state.draft || {}), gender: value };
        await advance(chatId, state, "ob_gender");
      }
      return;
    }
    if (kind === "looking" && ["woman", "man", "everyone"].includes(value)) {
      if (isEdit) {
        await saveProfileEdits(chatId, state, { lookingFor: value });
      } else {
        state.draft = { ...(state.draft || {}), lookingFor: value };
        await advance(chatId, state, "ob_looking");
      }
      return;
    }
    if (kind === "visible" && (value === "yes" || value === "no")) {
      const visible = value === "yes";
      if (isEdit) {
        await saveProfileEdits(chatId, state, { telegramVisible: visible ? 1 : 0 });
      } else {
        state.draft = { ...(state.draft || {}), telegramVisible: visible };
        await advance(chatId, state, "ob_visible");
      }
      return;
    }
    if (kind === "incognito" && (value === "on" || value === "off")) {
      if (isEdit) {
        if (value === "on") {
          const me = await loadMyProfile(state).catch(() => null);
          if (!isPremiumProfile(me)) {
            await sendMessage(chatId, "👻 Incognito needs Premium 👑 — free accounts stay visible. See /premium.", removeKeyboard());
            return;
          }
        }
        await saveProfileEdits(chatId, state, { incognito: value === "on" });
      } else {
        await sendMessage(chatId, "Incognito is edited from /edit 🙂");
      }
      return;
    }
    return;
  }
  if (data.startsWith("life_") && !data.startsWith("lifev_")) {
    await done();
    const field = data.slice("life_".length);
    const def = LIFESTYLE_FIELDS.find((f) => f.key === field);
    if (!def) return;
    const rows = [];
    for (let i = 0; i < def.options.length; i += 2) {
      rows.push(def.options.slice(i, i + 2).map((o) => ({ text: o.label, callback_data: `lifev_${field}_${o.value}` })));
    }
    rows.push([{ text: "⬅ Back to lifestyle", callback_data: "life_menu" }]);
    await sendMessage(chatId, `${def.label} — pick one:`, inlineKeyboard(rows));
    return;
  }
  if (data === "life_menu") {
    await done();
    await sendLifestyleMenu(chatId);
    return;
  }
  if (data.startsWith("lifev_")) {
    await done("Saved");
    const rest = data.slice("lifev_".length);
    const sep = rest.indexOf("_");
    if (sep <= 0) return;
    const field = rest.slice(0, sep);
    const value = rest.slice(sep + 1);
    const def = LIFESTYLE_FIELDS.find((f) => f.key === field);
    if (!def || !def.options.some((o) => o.value === value)) return;
    await saveProfileEdits(chatId, state, { [field]: value });
    return;
  }
  if (data.startsWith("edit_")) {
    await done();
    await startEditField(chatId, state, data.slice("edit_".length));
    return;
  }
  if (data === "ob_create") {
    await done("Creating…");
    await saveOnboardingProfile(chatId, query.from, state);
    return;
  }
  if (data === "ob_restart") {
    await done();
    state.draft = { lookingFor: "everyone", languages: ["english"], photos: [], interests: [], telegramVisible: true };
    await enterStep(chatId, state, "ob_name");
    return;
  }

  // Browsing actions require a linked account.
  if (!state.uid) {
    await done("Send /start first 🙂");
    return;
  }
  if (data === "next") {
    await done();
    if (query.message) await removeInlineKeyboard(chatId, query.message.message_id);
    await cmdBrowse(chatId, state);
    return;
  }
  const [action, target] = data.split(":");
  if ((action === "like" || action === "pass" || action === "super") && target) {
    await done(action === "like" ? "" : action === "super" ? "" : "👎");
    await doSwipe(chatId, query.message?.message_id, query.from, state, target, action === "super" ? "super_like" : action);
    return;
  }
  if (action === "view" && target) {
    await done();
    try {
      const p = await apiGet<BotProfile>(state, `/api/profile?uid=${encodeURIComponent(target)}`);
      await apiPost(state, "/api/profile-view", { targetUid: target }).catch(() => {});
      const matches = await apiGet<{ id: string; partner: string }[]>(state, "/api/matches").catch(() => []);
      const matched = matches.find((m) => m.partner === p.uid);
      const caption = ` *Full profile*\n\n${fullProfileCaption(p, p.distanceKm ?? null)}${matched ? "\n\n🎉 You are already matched. Use match controls below." : ""}`;
      const actions = matched
        ? inlineKeyboard([
            [{ text: "💬 Open matches", callback_data: "matches_menu" }],
            [{ text: "🚫 Unmatch", callback_data: `unmatch:${matched.id}` }],
          ])
        : suggestionKeyboard(p.uid);
      if (p.photos.length > 1) {
        await sendMediaGroup(chatId, p.photos, caption);
      } else if (p.photos.length === 1) {
        await sendPhoto(chatId, p.photos[0], caption, actions);
      } else {
        await sendMessage(chatId, caption, actions);
      }
    } catch {
      await sendMessage(chatId, "That profile is gone 🙂 — /browse for the next one.");
    }
    return;
  }
  if (action === "compliment" && target) {
    await done();
    state.step = "compliment_text";
    state.editField = target;
    await setBotState(telegramId, state);
    await sendMessage(chatId, "💌 Type a short compliment (max 160 characters), or /cancel.");
    return;
  }
  if (action === "unmatch" && target) {
    await done("Unmatched");
    try {
      await apiPost(state, `/api/match/${encodeURIComponent(target)}/unmatch`, {});
      await sendMessage(chatId, "🚫 Unmatched. They won't see you anymore.");
    } catch {
      await sendMessage(chatId, "Couldn't unmatch — try again.");
    }
    return;
  }
  if (action === "safety" && target) {
    await done();
    await sendMessage(chatId, "What should we do with this profile?", inlineKeyboard([
      [{ text: "🚫 Block", callback_data: `block:${target}` }],
      [{ text: "🚩 Report", callback_data: `report:${target}` }],
      [{ text: "Cancel", callback_data: "safety_cancel" }],
    ]));
    return;
  }
  if (action === "block" && target) {
    await done("Blocked");
    try {
      await apiPost(state, "/api/block", { targetUid: target });
      await sendMessage(chatId, "🚫 Profile blocked and removed from your suggestions.");
    } catch (err) {
      await sendMessage(chatId, `Block failed: ${err instanceof Error ? err.message : "try again"}.`);
    }
    return;
  }
  if (action === "report" && target) {
    await done();
    state.step = "report_reason";
    state.editField = target;
    await setBotState(telegramId, state);
    await sendMessage(chatId, "Send a short report reason (spam, fake profile, harassment, etc.).");
    return;
  }
  if (action === "edit" && target) {
    await done();
    await startEditField(chatId, state, target);
    return;
  }
  await done();
}

