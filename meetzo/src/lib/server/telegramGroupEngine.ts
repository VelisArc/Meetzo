// Server-only Telegram Group Manager engine (dating-independent).
// Works in ANY group where the bot is admin: spam shield, captcha gate,
// warn ladder, admin tools, reports, stats, filters, giveaways.
// Never import from client components.

import {
  sendMessage,
  answerCallback,
  deleteChatMessage,
  restrictChatUser,
  banChatUser,
  unbanChatUser,
  pinChatMessage,
  setChatSlowMode,
  setChatPermissions,
  isGroupAdmin,
  getChatAdmins,
  getChatAdminsDetailed,
  getChatMemberStatus,
  getChatMemberStatusDetailed,
  getChatMemberCount,
  approveChatJoinRequest,
  declineChatJoinRequest,
  inlineKeyboard,
  type TelegramUpdate,
  type TelegramUser,
  type TelegramJoinRequest,
  type TelegramChatMemberUpdate,
} from "@/lib/server/telegramBot";
import {
  getGroup,
  saveGroup,
  getWarns,
  addWarn,
  clearWarns,
  getFloodHits,
  setFloodHits,
  setCaptcha,
  clearCaptcha,
  logMod,
  getModLog,
  listMyGroups,
  syncGroupAdmins,
  getGroupAdmins,
  isCachedGroupAdmin,
  removeGroupAdmin,
  bumpGroupStats,
  getGroupStats,
  recordJoins,
  banUser,
  unbanUser,
  gbanUser,
  ungbanUser,
  isUserGbanned,
  listBans,
  listGbans,
  type GroupSettings,
  type GroupRecord,
} from "@/lib/server/telegramGroupStore";
import { checkSpam, checkFlood, type GroupMessageLike } from "@/lib/server/telegramGroupGuard";

// ---------------------------------------------------------------------------
// Admin roster cache — avoids a getChatMember API call on every message.
// Layer 1: in-memory (positives 5 min, negatives 60 s). Layer 2: D1 roster
// (10 min TTL). Layer 3: live Telegram check that teaches the roster back.
// API FAILURES are never cached as negatives — an outage must not turn an
// admin into "no longer admin" for minutes (the old 5-min negative cache).
// ---------------------------------------------------------------------------

const ADMIN_TRUE_TTL_MS = 5 * 60 * 1000;
const ADMIN_FALSE_TTL_MS = 60 * 1000;
const ROSTER_TTL_SECS = 10 * 60;
const adminMem = new Map<string, { admin: boolean; at: number }>();

function memAdmin(key: string): boolean | null {
  const hit = adminMem.get(key);
  if (!hit) return null;
  const ttl = hit.admin ? ADMIN_TRUE_TTL_MS : ADMIN_FALSE_TTL_MS;
  if (Date.now() - hit.at < ttl) return hit.admin;
  adminMem.delete(key);
  return null;
}

async function refreshRoster(chatId: string): Promise<boolean> {
  const list = await getChatAdminsDetailed(Number(chatId)).catch(() => []);
  if (!list.length) return false;
  const count = await syncGroupAdmins(
    chatId,
    list.map((a) => ({ id: a.id, status: a.status, firstName: a.firstName, username: a.username })),
    "replace",
  );
  return count > 0;
}

async function adminCheck(chatId: string, userId: number, msg?: { sender_chat?: { id?: number } }): Promise<boolean> {
  // Anonymous admins post "as the group" — sender_chat carries the chat id.
  if (msg?.sender_chat && String(msg.sender_chat.id) === chatId) return true;
  const key = `${chatId}:${userId}`;
  const mem = memAdmin(key);
  if (mem !== null) return mem;

  const cached = await isCachedGroupAdmin(chatId, String(userId)).catch(() => ({ admin: false, status: "", syncedAt: 0 }));
  const rosterFresh = cached.syncedAt > 0 && Date.now() / 1000 - cached.syncedAt < ROSTER_TTL_SECS;
  if (rosterFresh) {
    if (adminMem.size > 1000) adminMem.clear();
    adminMem.set(key, { admin: cached.admin, at: Date.now() });
    return cached.admin;
  }

  // Stale snapshot → refresh from Telegram (atomic replace), then re-read.
  if (await refreshRoster(chatId)) {
    const after = await isCachedGroupAdmin(chatId, String(userId)).catch(() => ({ admin: false, status: "", syncedAt: 0 }));
    if (adminMem.size > 1000) adminMem.clear();
    adminMem.set(key, { admin: after.admin, at: Date.now() });
    return after.admin;
  }

  // Roster unavailable (bot lost rights?) → ask Telegram directly. A failed
  // API call returns false but is NEVER cached — the next tap re-checks.
  const det = await getChatMemberStatusDetailed(Number(chatId), userId);
  if (!det.ok) {
    console.error("adminCheck: live status check failed", chatId, userId);
    return false;
  }
  const isAdmin = det.status === "creator" || det.status === "administrator";
  if (adminMem.size > 1000) adminMem.clear();
  adminMem.set(key, { admin: isAdmin, at: Date.now() });
  if (isAdmin) {
    // Teach the roster about this positive so other instances stop asking.
    void syncGroupAdmins(chatId, [{ id: userId, status: det.status || "administrator", firstName: "", username: "" }], "merge").catch(() => {});
  }
  return isAdmin;
}

async function isCreator(chatId: string, userId: number): Promise<boolean> {
  const cached = await isCachedGroupAdmin(chatId, String(userId)).catch(() => ({ admin: false, status: "", syncedAt: 0 }));
  if (cached.syncedAt && Date.now() / 1000 - cached.syncedAt < ROSTER_TTL_SECS) return cached.status === "creator";
  if (await refreshRoster(chatId)) {
    const after = await isCachedGroupAdmin(chatId, String(userId)).catch(() => ({ admin: false, status: "", syncedAt: 0 }));
    if (after.status) return after.status === "creator";
  }
  const det = await getChatMemberStatusDetailed(Number(chatId), userId);
  return det.ok && det.status === "creator";
}

function fillPlaceholders(template: string, user: TelegramUser, group: GroupRecord): string {
  return template
    .replace(/\{name\}/gi, displayName(user))
    .replace(/\{group\}/gi, group.title || "the group")
    .replace(/\{count\}/gi, String(group.memberCount ?? ""));
}

// ---------------------------------------------------------------------------
// Entry point (group + supergroup only)
// ---------------------------------------------------------------------------

export async function handleGroupUpdate(update: TelegramUpdate): Promise<void> {
  try {
    // Join requests (approval-mode groups) — decided from the cached roster
    // + ban lists, no admin involvement needed even at millions of joins.
    if (update.chat_join_request) {
      await handleJoinRequest(update.chat_join_request);
      return;
    }
    // Live admin changes: promotions/demotions apply to the cached roster
    // instantly (requires `chat_member` in the webhook's allowed_updates).
    if (update.chat_member) {
      await handleChatMemberUpdate(update.chat_member);
      return;
    }
    // Bot added / promoted / removed: introduce + verify rights on add.
    if (update.my_chat_member) {
      await handleMyChatMember(update.my_chat_member);
      return;
    }
    if (update.callback_query) {
      await handleGroupCallback(update.callback_query);
      return;
    }
    const msg = update.message;
    if (!msg) return;
    const chat = msg.chat as { id: number; type?: string; title?: string };
    if (!chat || (chat.type !== "group" && chat.type !== "supergroup")) return;
    const chatId = String(chat.id);

    const typed = msg as typeof msg & {
      new_chat_members?: TelegramUser[];
      left_chat_member?: TelegramUser;
      group_chat_created?: boolean;
    };

    if (typed.new_chat_members?.length) {
      await handleNewMembers(chatId, chat.title || "this group", typed.new_chat_members);
      return;
    }
    if (typed.left_chat_member) {
      await clearCaptcha(chatId, String(typed.left_chat_member.id));
      await bumpGroupStats(chatId, { leaves: 1 });
      return;
    }

    if (!msg.from || (msg.from as TelegramUser & { is_bot?: boolean }).is_bot) return;
    const from = msg.from as TelegramUser;
    const text = (msg.text || "").trim();

    const group = await getGroup(chatId, chat.title || "");
    const settings = group.settings;

    await bumpGroupStats(chatId, { messages: 1 });

    // Commands (slash) — handled with or without shield.
    if (text.startsWith("/")) {
      await bumpGroupStats(chatId, { commands: 1 });
      await handleGroupCommand(chatId, from, msg.message_id, text, msg, settings, group);
      return;
    }

    // Disabled groups: bot stays silent (spam shield + flood off).
    if (settings.enabled === false) return;

    // Admins bypass the spam shield (cached roster — no API call per message).
    const admin = await adminCheck(chatId, from.id, msg);
    if (admin) {
      await checkFilters(chatId, msg.message_id, text, settings);
      return;
    }

    // Federation ban list applies to every participating group.
    if (settings.federation) {
      const gb = await isUserGbanned(String(from.id)).catch(() => ({ banned: false, reason: "" }));
      if (gb.banned) {
        await deleteChatMessage(chat.id, msg.message_id);
        await banChatUser(chat.id, from.id);
        await logMod(chatId, "gban_enforce", String(from.id), "auto", gb.reason);
        await mirrorLog(chatId, settings, `⛔ Global ban enforced: ${displayName(from)}`);
        await bumpGroupStats(chatId, { bans: 1 });
        return;
      }
    }

    // Flood guard (non-admins).
    const now = Date.now();
    const hits = await getFloodHits(chatId, String(from.id));
    const { flood, kept } = checkFlood(hits, now, settings.floodMax, settings.floodSecs);
    await setFloodHits(chatId, String(from.id), kept);
    if (flood) {
      await deleteChatMessage(chat.id, msg.message_id);
      const until = Math.floor(now / 1000) + settings.floodMuteMin * 60;
      await restrictChatUser(chat.id, from.id, { sendMessages: false, until });
      await logMod(chatId, "flood_mute", String(from.id), "auto", `${kept.length} msgs/${settings.floodSecs}s`);
      await mirrorLog(chatId, settings, `🚨 Flood mute: ${displayName(from)} (${kept.length} msgs)`);
      await sendMessage(chat.id, `🚨 ${displayName(from)} muted for ${settings.floodMuteMin} min (flooding).`);
      await bumpGroupStats(chatId, { flood_mutes: 1 });
      return;
    }

    // Spam shield.
    const verdict = checkSpam(msg as GroupMessageLike, settings);
    if (verdict.spam) {
      await bumpGroupStats(chatId, { spam_blocked: 1 });
      await deleteChatMessage(chat.id, msg.message_id);
      const count = await addWarn(chatId, String(from.id), verdict.reason, "auto-filter").catch(() => 0);
      await bumpGroupStats(chatId, { warns: 1 });
      await logMod(chatId, "spam_delete", String(from.id), "auto-filter", `${verdict.kind}: ${verdict.detail}`);
      await mirrorLog(chatId, settings, `🧹 Spam deleted (${verdict.kind}) from ${displayName(from)} — warn ${count}`);
      if (count >= settings.warnBanAt) {
        const ok = await banChatUser(chat.id, from.id);
        await banUser(chatId, String(from.id), `${count} warns`, "auto-filter");
        await logMod(chatId, "auto_ban", String(from.id), "auto-filter", `${count} warns`);
        await mirrorLog(chatId, settings, `🔨 Auto-ban: ${displayName(from)} (${count} warns)`);
        await sendMessage(chat.id, ok ? `🔨 ${displayName(from)} banned (${count} warnings).` : `🔨 ${displayName(from)} hit ${count} warnings — I need ban rights to enforce.`);
      } else if (count >= settings.warnMuteAt) {
        const until = Math.floor(Date.now() / 1000) + 24 * 3600;
        await restrictChatUser(chat.id, from.id, { sendMessages: false, until });
        await logMod(chatId, "auto_mute", String(from.id), "auto-filter", `${count} warns`);
        await sendMessage(chat.id, `🔇 ${displayName(from)} muted for 24h (${count} warnings): ${verdict.reason}`);
      } else {
        await sendMessage(chat.id, `⚠️ ${displayName(from)} — ${verdict.reason} (warning ${count})`);
      }
      return;
    }

    await checkFilters(chatId, msg.message_id, text, settings);
  } catch (err) {
    console.error("Telegram group engine error:", err);
  }
}

function displayName(u: TelegramUser): string {
  return [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || `user ${u.id}`;
}

async function handleMyChatMember(member: {
  chat: { id: number; type?: string; title?: string };
  from?: { id: number };
  old_chat_member?: { status?: string };
  new_chat_member?: { status?: string };
}): Promise<void> {
  const chatId = String(member.chat.id);
  const wasIn = member.old_chat_member?.status === "member" || member.old_chat_member?.status === "administrator";
  const nowStatus = member.new_chat_member?.status || "";
  if (wasIn || (nowStatus !== "member" && nowStatus !== "administrator")) return;
  // Freshly added: create the group row, record who added it (claimable in
  // their bot DM), cache the admin roster, and prove the webhook path works.
  await getGroup(chatId, member.chat.title || "");
  try {
    await saveGroup(chatId, {}, member.chat.title || "", {
      ownerId: member.from?.id ? String(member.from.id) : "",
      gtype: member.chat.type || "",
    });
    await refreshRoster(chatId);
    const count = await getChatMemberCount(chatId);
    if (count) await saveGroup(chatId, {}, "", { memberCount: count });
  } catch { /* metadata is best-effort */ }
  if (member.from?.id) {
    const claimer = String(member.from.id);
    try {
      const { getBotState, setBotState } = await import("@/lib/server/telegramAccount");
      const st = await getBotState(claimer);
      const mine = [...(st.myGroups || [])];
      if (!mine.includes(chatId)) mine.push(chatId);
      st.myGroups = mine.slice(-20);
      await setBotState(claimer, st);
    } catch { /* claim is best-effort */ }
  }
  const admin = await isGroupAdmin(Number(chatId), await getBotId());
  await sendMessage(
    Number(chatId),
    `👋 *Meetzo Group Manager connected!*\n\n${admin ? "✅ I have admin rights — spam shield is watching." : "⚠️ *Make me admin* (Delete messages + Ban users) or I can only read commands, not delete spam."}\n\n⚙️ Setup happens *privately in my DM* (keeps filter rules hidden from spammers): open @MeetzoExclusiveBot → /groups → connect this group.`,
  );
  await logMod(chatId, "bot_added", "", member.from ? String(member.from.id) : "", nowStatus).catch(() => {});
}

let cachedBotId = 0;

async function getBotId(): Promise<number> {
  if (cachedBotId) return cachedBotId;
  try {
    const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN || ""}/getMe`);
    const data = (await res.json()) as { ok?: boolean; result?: { id?: number } };
    if (data.ok && data.result?.id) cachedBotId = data.result.id;
  } catch {
    /* diagnostics only */
  }
  return cachedBotId;
}

// ---------------------------------------------------------------------------
// New members: captcha gate
// ---------------------------------------------------------------------------

async function handleNewMembers(chatId: string, title: string, members: TelegramUser[]): Promise<void> {
  const group = await getGroup(chatId, title);
  const humans = members.filter((m) => !(m as TelegramUser & { is_bot?: boolean }).is_bot);
  if (!humans.length) return;

  await bumpGroupStats(chatId, { joins: humans.length });
  // Rolling join-rate window powers anti-raid (one round-trip for the batch).
  const recent = await recordJoins(chatId, humans.map((m) => String(m.id)), group.settings.raidSecs).catch(() => 0);

  // Federation ban enforcement on join.
  if (group.settings.federation) {
    for (const m of humans) {
      const gb = await isUserGbanned(String(m.id)).catch(() => ({ banned: false, reason: "" }));
      if (gb.banned) {
        await banChatUser(Number(chatId), m.id);
        await banUser(chatId, String(m.id), gb.reason || "global ban", "auto-gban");
        await logMod(chatId, "gban_enforce", String(m.id), "auto", gb.reason);
        await mirrorLog(chatId, group.settings, `⛔ Global-ban enforced on join: ${displayName(m)}`);
        await bumpGroupStats(chatId, { bans: 1 });
      }
    }
  }

  // Anti-raid: too many joins in the window → force the captcha gate on.
  let captcha = group.settings.captcha;
  if (!captcha && group.settings.raidMax > 0 && recent >= group.settings.raidMax) {
    try {
      await saveGroup(chatId, { captcha: true }, title);
      captcha = true;
      await logMod(chatId, "anti_raid", "", "auto", `${recent} joins/${group.settings.raidSecs}s`);
      await mirrorLog(chatId, group.settings, `🚨 Anti-raid engaged: ${recent} joins in ${group.settings.raidSecs}s — captcha forced ON`);
      await sendMessage(Number(chatId), `🚨 *Anti-raid engaged* — ${recent} joins in ${group.settings.raidSecs}s. New members must pass verification.`);
    } catch { /* keep going with captcha as-is */ }
  }

  for (const m of humans) {
    const status = await getChatMemberStatus(Number(chatId), m.id);
    if (status === "creator" || status === "administrator" || status === "kicked") continue;
    if (!captcha) {
      const custom = group.settings.welcome && !group.settings.welcome.includes("button") ? fillPlaceholders(group.settings.welcome, m, group) : "";
      await sendMessage(Number(chatId), custom || `👋 Welcome, ${displayName(m)}! Please read /rules.`);
      continue;
    }
    // Restrict until verified; cron kicks on timeout (see api worker).
    await restrictChatUser(Number(chatId), m.id, { sendMessages: false });
    const expiresAt = new Date(Date.now() + group.settings.captchaSecs * 1000).toISOString();
    const sentId = await sendMessage(
      Number(chatId),
      `👋 Welcome, ${fillPlaceholders("{name}", m, group)}!\n\n${group.settings.welcome}\n\nTap below within ${Math.round(group.settings.captchaSecs / 60)} min or you'll be removed:`,
      inlineKeyboard([[{ text: "✅ I'm human", callback_data: `gcaptcha_${m.id}` }]]),
    );
    await setCaptcha(chatId, String(m.id), sentId, expiresAt);
    await logMod(chatId, "captcha_hold", String(m.id), "auto", "new member");
  }
}

// Join requests (approval mode): gbanned users are declined, everyone else
// is auto-approved — the captcha gate catches them on join as usual.
async function handleJoinRequest(req: TelegramJoinRequest): Promise<void> {
  const chatId = String(req.chat.id);
  if (req.chat.type !== "group" && req.chat.type !== "supergroup") return;
  const group = await getGroup(chatId, req.chat.title || "");

  if (group.settings.federation) {
    const gb = await isUserGbanned(String(req.from.id)).catch(() => ({ banned: false, reason: "" }));
    if (gb.banned) {
      await declineChatJoinRequest(Number(chatId), req.from.id);
      await logMod(chatId, "gban_join", String(req.from.id), "auto", gb.reason);
      return;
    }
  }

  const recent = await recordJoins(chatId, [String(req.from.id)], group.settings.raidSecs).catch(() => 0);
  if (group.settings.raidMax > 0 && recent > group.settings.raidMax) {
    await declineChatJoinRequest(Number(chatId), req.from.id);
    await logMod(chatId, "raid_decline", String(req.from.id), "auto", `${recent} joins/${group.settings.raidSecs}s`);
    return;
  }

  await approveChatJoinRequest(Number(chatId), req.from.id);
  await logMod(chatId, "join_approved", String(req.from.id), "auto", "");
}

// ---------------------------------------------------------------------------
// Live admin lifecycle (chat_member): promote/demote/leave/kick.
// Requires `chat_member` in the webhook's allowed_updates (see DEPLOYMENT.md).
// ---------------------------------------------------------------------------

async function handleChatMemberUpdate(cm: TelegramChatMemberUpdate): Promise<void> {
  const chatId = String(cm.chat.id);
  if (cm.chat.type !== "group" && cm.chat.type !== "supergroup") return;
  const target = cm.new_chat_member?.user?.id ?? cm.old_chat_member?.user?.id;
  if (!target) return;
  const nowStatus = cm.new_chat_member?.status || "";
  const beforeStatus = cm.old_chat_member?.status || "";
  if (nowStatus === beforeStatus) return;
  const adminNow = nowStatus === "creator" || nowStatus === "administrator";
  const adminBefore = beforeStatus === "creator" || beforeStatus === "administrator";
  // Drop any cached verdict for this user — it is stale by definition now.
  adminMem.delete(`${chatId}:${target}`);
  if (adminNow) {
    const u = cm.new_chat_member?.user;
    await syncGroupAdmins(chatId, [{ id: target, status: nowStatus, firstName: u?.first_name || "", username: u?.username || "" }], "merge");
    await logMod(chatId, "admin_promote", String(target), "auto", nowStatus);
  } else if (adminBefore) {
    await removeGroupAdmin(chatId, String(target));
    await logMod(chatId, "admin_demote", String(target), "auto", nowStatus || "left");
  }
}

// ---------------------------------------------------------------------------
// Group callbacks
// ---------------------------------------------------------------------------

async function handleGroupCallback(query: { id: string; from: TelegramUser; message?: { message_id: number; chat?: { id: number } }; data?: string }): Promise<void> {
  const chatId = query.message?.chat?.id;
  if (!chatId) {
    await answerCallback(query.id);
    return;
  }
  const data = query.data || "";
  const done = async (text?: string) => answerCallback(query.id, text);

  // Captcha verify: only the newcomer (or an admin) may press.
  if (data.startsWith("gcaptcha_")) {
    const target = data.slice("gcaptcha_".length);
    const admin = await isGroupAdmin(chatId, query.from.id);
    if (String(query.from.id) !== target && !admin) {
      await done("This button isn't for you 🙂");
      return;
    }
    await done("Verified ✅");
    await restrictChatUser(chatId, Number(target), { sendMessages: true });
    await clearCaptcha(String(chatId), target);
    await bumpGroupStats(String(chatId), { captchas_passed: 1 });
    await logMod(String(chatId), "captcha_pass", target, String(query.from.id), "");
    if (query.message) await deleteChatMessage(chatId, query.message.message_id).catch(() => {});
    await sendMessage(chatId, `✅ Verified — welcome! Please read /rules.`);
    return;
  }

  // Giveaway join.
  if (data === "gjoin") {
    await done("Joined 🎉");
    const group = await getGroup(String(chatId));
    const entries = [...(group.settings.giveawayEntries || [])];
    const id = String(query.from.id);
    if (!entries.includes(id)) {
      entries.push(id);
      await saveGroup(String(chatId), { giveawayEntries: entries });
    }
    return;
  }

  // Report actions (admins only).
  if (data.startsWith("rd_") || data.startsWith("rb_") || data.startsWith("ri_")) {
    const admin = await isGroupAdmin(chatId, query.from.id);
    if (!admin) {
      await done("Admins only 🙂");
      return;
    }
    // Format: rd_<msgId>_<uid> (report delete), rb_ (ban), ri_ (ignore).
    const parts = data.split("_");
    const msgId = Number(parts[1]);
    const targetUid = parts[2] || "";
    if (data.startsWith("rd_")) {
      await done("Deleted");
      if (msgId) await deleteChatMessage(chatId, msgId);
      await logMod(String(chatId), "report_delete", targetUid, String(query.from.id), "");
    } else if (data.startsWith("rb_")) {
      await done("Banned");
      if (targetUid) await banChatUser(chatId, Number(targetUid));
      await logMod(String(chatId), "report_ban", targetUid, String(query.from.id), "");
    } else {
      await done("Ignored");
      await logMod(String(chatId), "report_ignore", targetUid, String(query.from.id), "");
    }
    return;
  }

  await done();
}

// ---------------------------------------------------------------------------
// DM Config Center — full group setup inside the bot chat (never in-group,
// so spammers can never read filter rules). Called from the dating engine.
// ---------------------------------------------------------------------------

export async function cmdGroupsDM(chatId: number, tgId: string, cursor = ""): Promise<void> {
  // DB-backed list (owner + admin roster) — instant even with thousands of
  // groups and accounts, no per-group Telegram API verification.
  const { groups, nextCursor } = await listMyGroups(tgId, cursor, 8);
  if (!groups.length && !cursor) {
    await sendMessage(
      chatId,
      "👥 *My groups*\n\nNo groups found yet.\n\n*How to connect:*\n1️⃣ Create/open your Telegram group\n2️⃣ Add @MeetzoExclusiveBot as a member\n3️⃣ Come back here — the group appears below automatically\n4️⃣ Make the bot admin for full powers ✅",
    );
    return;
  }
  const rows: { text: string; callback_data: string }[][] = groups.map((g) => [
    { text: `${g.enabled ? "🟢" : "🔴"} ${g.title || g.chatId}${g.memberCount ? ` · ${g.memberCount} members` : ""}`, callback_data: `g_open_${g.chatId}` },
  ]);
  if (nextCursor) rows.push([{ text: "▶️ More groups", callback_data: `g_more_${nextCursor}` }]);
  await sendMessage(chatId, "👥 *My groups* — tap to manage privately:", inlineKeyboard(rows));
}

export async function openGroupDM(chatId: number, tgId: string, groupId: string): Promise<void> {
  const admin = await adminCheck(groupId, Number(tgId)).catch(() => false);
  if (!admin) {
    await sendMessage(chatId, "🔒 You're no longer admin of that group.");
    return;
  }
  const g = await getGroup(groupId);
  const s = g.settings;
  const on = s.enabled !== false;
  const onOff = (v: boolean) => (v ? "✅" : "⛔");
  const roleInfo = await isCachedGroupAdmin(groupId, tgId).catch(() => ({ admin: false, status: "", syncedAt: 0 }));
  const roleLabel = roleInfo.status === "creator" ? " · 👑 creator" : roleInfo.admin ? " · 🛡 admin" : "";
  await sendMessage(
    chatId,
    `⚙️ *${g.title || groupId}*${roleLabel} · ${g.memberCount || "—"} members\nStatus: ${on ? "🟢 ON" : "🔴 OFF"}\n\n` +
      `🔗 Links: ${s.links} ${onOff(s.forwardsBlocked)} fwd ${onOff(s.filesBlocked)} files\n` +
      `${onOff(s.stickersBlocked)} stickers ${onOff(s.gifsBlocked)} GIFs ${onOff(s.voiceBlocked)} voice\n` +
      `🤖 Captcha: ${s.captcha ? `on (${s.captchaSecs}s)` : "off"} • 🌊 Flood ${s.floodMax}/${s.floodSecs}s→${s.floodMuteMin}m\n` +
      `⚠️ Warns: ${s.warnMuteAt}→mute ${s.warnBanAt}→ban • 🌙 Night: ${s.nightStart || "off"}\n` +
      `🛡 Anti-raid: ${s.raidMax > 0 ? `${s.raidMax}/${s.raidSecs}s` : "off"} • 🌐 Federation: ${s.federation ? "on" : "off"}\n` +
      `🚫 Words: ${s.words.length} • ⚡ Filters: ${s.filters.length}`,
    inlineKeyboard([
      [{ text: on ? "🔴 Disable" : "🟢 Enable", callback_data: `g_toggle_${groupId}` }],
      [
        { text: "🔗 Links", callback_data: `g_cfg_links_${groupId}` },
        { text: "📋 Allowlist", callback_data: `g_cfg_allow_${groupId}` },
      ],
      [
        { text: "🌊 Flood", callback_data: `g_cfg_flood_${groupId}` },
        { text: "🤖 Captcha", callback_data: `g_tgg_captcha_${groupId}` },
      ],
      [
        { text: `${onOff(s.forwardsBlocked)} Forwards`, callback_data: `g_tgg_forwards_${groupId}` },
        { text: `${onOff(s.filesBlocked)} Files`, callback_data: `g_tgg_files_${groupId}` },
      ],
      [
        { text: `${onOff(s.stickersBlocked)} Stickers`, callback_data: `g_tgg_stickers_${groupId}` },
        { text: `${onOff(s.gifsBlocked)} GIFs`, callback_data: `g_tgg_gifs_${groupId}` },
      ],
      [
        { text: `${onOff(s.voiceBlocked)} Voice`, callback_data: `g_tgg_voice_${groupId}` },
        { text: `${s.federation ? "🌐" : "⭕"} Federation`, callback_data: `g_tgg_federation_${groupId}` },
      ],
      [
        { text: "🛡 Anti-raid", callback_data: `g_cfg_raid_${groupId}` },
        { text: "🚫 Bans", callback_data: `g_bans_${groupId}` },
      ],
      [
        { text: "🚫 Words", callback_data: `g_cfg_words_${groupId}` },
        { text: "⚠️ Ladder", callback_data: `g_cfg_ladder_${groupId}` },
      ],
      [
        { text: "👋 Welcome", callback_data: `g_cfg_welcome_${groupId}` },
        { text: "📜 Rules", callback_data: `g_cfg_rules_${groupId}` },
      ],
      [
        { text: "🌙 Night", callback_data: `g_cfg_night_${groupId}` },
        { text: "📝 Log ch.", callback_data: `g_cfg_log_${groupId}` },
      ],
      [
        { text: "📊 Stats", callback_data: `g_stats_${groupId}` },
        { text: "🧾 Modlog", callback_data: `g_modlog_${groupId}` },
      ],
      [
        { text: "🔄 Re-sync admins", callback_data: `g_sync_${groupId}` },
        { text: "⬅️ All groups", callback_data: "g_list" },
      ],
      [{ text: "🗑 Remove group", callback_data: `g_remove_${groupId}` }],
    ]),
  );
}

// Handles g_* callbacks from bot DM. Returns true if handled.
export async function handleGroupDMCallback(
  chatId: number,
  tgId: string,
  state: { groupSetup?: { chatId: string; key: string }; myGroups?: string[] },
  persist: () => Promise<void>,
  data: string,
  queryId: string,
): Promise<boolean> {
  const { setBotState } = await import("@/lib/server/telegramAccount");
  const done = async (text?: string) => answerCallback(queryId, text);
  if (data !== "groups_menu" && !data.startsWith("g_")) return false;

  if (data === "groups_menu" || data === "g_list") {
    await done();
    await cmdGroupsDM(chatId, tgId);
    return true;
  }

  // Group-list paging (cursor = last chat_id of the previous page).
  if (data.startsWith("g_more_")) {
    await done();
    await cmdGroupsDM(chatId, tgId, data.slice("g_more_".length));
    return true;
  }

  const rest = data.slice(2);
  const firstUnd = rest.indexOf("_");
  const op = firstUnd < 0 ? rest : rest.slice(0, firstUnd);
  const gid = firstUnd < 0 ? "" : rest.slice(firstUnd + 1);

  const checkAdmin = async (): Promise<boolean> => {
    if (!gid) return false;
    const admin = await adminCheck(gid, Number(tgId)).catch(() => false);
    if (!admin) {
      await done("Admins only 🙂");
      await sendMessage(chatId, "🔒 You're no longer admin of that group.");
    }
    return admin;
  };

  if (op === "open") {
    await done();
    if (await checkAdmin()) {
      await refreshRoster(gid).catch(() => false);
      await openGroupDM(chatId, tgId, gid);
    }
    return true;
  }
  if (op === "bans") {
    await done();
    if (!(await checkAdmin())) return true;
    const rows = await listBans(gid, 10);
    await sendMessage(
      chatId,
      rows.length
        ? `🚫 *Local bans (latest ${rows.length}):*\n${rows.map((r) => `• ${r.user_id}${r.reason ? ` — ${r.reason}` : ""}`).join("\n")}\n\nIn the group, reply to a user with /unban to lift.`
        : "🚫 No local bans recorded for this group.",
    );
    return true;
  }
  if (op === "toggle") {
    await done();
    if (!(await checkAdmin())) return true;
    const g = await getGroup(gid);
    const on = g.settings.enabled === false;
    await saveGroup(gid, { enabled: on });
    await logMod(gid, on ? "enable" : "disable", "", tgId, "dm");
    await openGroupDM(chatId, tgId, gid);
    return true;
  }
  if (op === "remove") {
    await done("Removed");
    if (!(await checkAdmin())) return true;
    await saveGroup(gid, { enabled: false });
    const { getBotState } = await import("@/lib/server/telegramAccount");
    const st = await getBotState(tgId);
    st.myGroups = (st.myGroups || []).filter((x) => x !== gid);
    await setBotState(tgId, st);
    await sendMessage(chatId, "🗑 Group removed from management (disabled). Re-add with /groups anytime.");
    return true;
  }
  if (op === "sync") {
    await done("Syncing…");
    if (!(await checkAdmin())) return true;
    const refreshed = await refreshRoster(gid);
    const { admins } = await getGroupAdmins(gid);
    await sendMessage(chatId, refreshed ? `🔄 Roster synced — ${admins.length} admins cached.` : "⚠️ Couldn't sync the roster — make sure I'm still admin in that group.");
    return true;
  }
  if (op === "stats" || op === "modlog") {
    await done();
    if (!(await checkAdmin())) return true;
    if (op === "stats") {
      const [members, stats, g] = await Promise.all([getChatMemberCount(Number(gid)), getGroupStats(gid), getGroup(gid)]);
      const counters = stats
        ? `\nMessages: ${stats.messages} • Commands: ${stats.commands}\nJoins: ${stats.joins} • Leaves: ${stats.leaves}\nSpam blocked: ${stats.spam_blocked} • Flood mutes: ${stats.flood_mutes}\nCaptcha passed: ${stats.captchas_passed} • Kicked: ${stats.captchas_kicked}\nWarns: ${stats.warns} • Bans: ${stats.bans}`
        : "\nActivity counters start after the first message.";
      await sendMessage(
        chatId,
        `📊 *${g.title || gid}* — stats\n\nMembers: ${members ?? g.memberCount ?? "—"}\nLinks: ${g.settings.links} • Captcha: ${g.settings.captcha ? "on" : "off"}\n🛡 Anti-raid: ${g.settings.raidMax > 0 ? `${g.settings.raidMax}/${g.settings.raidSecs}s` : "off"} • 🌐 Federation: ${g.settings.federation ? "on" : "off"}\nWords: ${g.settings.words.length} • Filters: ${g.settings.filters.length}\nWarn ladder: ${g.settings.warnMuteAt}→mute, ${g.settings.warnBanAt}→ban${counters}`,
      );
    } else {
      const rows = await getModLog(gid, 10);
      await sendMessage(chatId, rows.length ? `🧾 *Recent actions:*\n${rows.map((m) => `• ${m.action}${m.target_uid ? ` → ${m.target_uid}` : ""}`).join("\n")}` : "🧾 No actions logged yet.");
    }
    return true;
  }
  if (op === "cfg") {
    await done();
    if (!(await checkAdmin())) return true;
    // Format: g_cfg_<key>_<gid> — gid may contain dashes, key has none.
    const m = /^cfg_([a-z]+)_(.+)$/.exec(rest);
    if (!m) return true;
    const [, key, id] = m;
    const g = await getGroup(id);
    const prompts: Record<string, string> = {
      allow: `📋 Allowlist now: ${g.settings.allowlist.join(", ") || "none"}\n\nSend: \`add domain.com\` • \`del domain.com\``,
      flood: `🌊 Now: ${g.settings.floodMax}/${g.settings.floodSecs}s → mute ${g.settings.floodMuteMin}m\n\nSend like: \`5/10/10\``,
      words: `🚫 ${g.settings.words.length} blocked words.\n\nSend: \`add word\` • \`del word\` • \`list\``,
      welcome: "👋 Send the new welcome text (or /cancel):",
      rules: "📜 Send the new rules text (or /cancel):",
      ladder: `⚠️ Now: ${g.settings.warnMuteAt}→mute, ${g.settings.warnBanAt}→ban\n\nSend like: \`3/5\``,
      night: `🌙 Now: ${g.settings.nightStart || "off"}\n\nSend \`22:00-06:00\` (UTC) or \`off\`:`,
      log: "📝 Send the log channel id (e.g. -100123456) or `off`:",
      raid: `🛡 Now: ${g.settings.raidMax} joins per ${g.settings.raidSecs}s → captcha forced on\n\nSend like: \`20/60\` (or \`0/0\` to disable):`,
    };
    const prompt = prompts[key];
    if (!prompt) return true;
    if (key === "links") {
      const next = g.settings.links === "strict" ? "off" : "strict";
      await saveGroup(id, { links: next });
      await logMod(id, "gset", "", tgId, `links=${next} (dm)`);
      await openGroupDM(chatId, tgId, id);
      return true;
    }
    state.groupSetup = { chatId: id, key };
    await persist();
    await sendMessage(chatId, prompt);
    return true;
  }
  if (op === "tgg") {
    await done();
    // Format: g_tgg_<key>_<gid>
    const m = /^tgg_([a-z]+)_(.+)$/.exec(rest);
    if (!m || !(await checkAdmin())) return true;
    const [, key, id] = m;
    const g = await getGroup(id);
    const map: Record<string, "forwardsBlocked" | "filesBlocked" | "captcha" | "stickersBlocked" | "gifsBlocked" | "voiceBlocked" | "federation"> = {
      forwards: "forwardsBlocked",
      files: "filesBlocked",
      captcha: "captcha",
      stickers: "stickersBlocked",
      gifs: "gifsBlocked",
      voice: "voiceBlocked",
      federation: "federation",
    };
    const field = map[key];
    if (!field) return true;
    const next = !g.settings[field];
    await saveGroup(id, { [field]: next });
    await logMod(id, "gset", "", tgId, `${key}=${next ? "on" : "off"} (dm)`);
    await openGroupDM(chatId, tgId, id);
    return true;
  }
  return false;
}

// Handles free text when a DM config input is pending.
export async function handleGroupDMText(
  chatId: number,
  tgId: string,
  state: { groupSetup?: { chatId: string; key: string } },
  persist: () => Promise<void>,
  text: string,
): Promise<boolean> {
  const pending = state.groupSetup;
  if (!pending) return false;
  const admin = await adminCheck(pending.chatId, Number(tgId)).catch(() => false);
  if (!admin) {
    state.groupSetup = undefined;
    await persist();
    await sendMessage(chatId, "🔒 You're no longer admin of that group.");
    return true;
  }
  const g = await getGroup(pending.chatId);
  const fail = async (hint: string) => sendMessage(chatId, hint);
  switch (pending.key) {
    case "allow": {
      const m = /^(add|del)\s+(.+)$/i.exec(text.trim());
      if (!m) {
        await fail("Send: `add domain.com` or `del domain.com`");
        return true;
      }
      const domain = m[2].toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
      const list = m[1].toLowerCase() === "add"
        ? [...new Set([...g.settings.allowlist, domain])]
        : g.settings.allowlist.filter((d) => d !== domain);
      await saveGroup(pending.chatId, { allowlist: list });
      break;
    }
    case "flood": {
      const m = /^(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)$/.exec(text.trim());
      if (!m) {
        await fail("Send like: `5/10/10` (max/msgs per secs/mute minutes)");
        return true;
      }
      await saveGroup(pending.chatId, { floodMax: Number(m[1]), floodSecs: Number(m[2]), floodMuteMin: Number(m[3]) });
      break;
    }
    case "words": {
      const m = /^(add|del|list)\s*(.*)$/i.exec(text.trim());
      if (!m) {
        await fail("Send: `add word`, `del word`, or `list`");
        return true;
      }
      if (m[1].toLowerCase() === "list") {
        await sendMessage(chatId, `🚫 Blocked words: ${g.settings.words.join(", ") || "none"}`);
        return true;
      }
      const word = m[2].toLowerCase();
      if (!word) {
        await fail("Send: `add word` or `del word`");
        return true;
      }
      const words = m[1].toLowerCase() === "add"
        ? [...new Set([...g.settings.words, word])]
        : g.settings.words.filter((w) => w !== word);
      await saveGroup(pending.chatId, { words });
      break;
    }
    case "welcome":
      await saveGroup(pending.chatId, { welcome: text.slice(0, 500) });
      break;
    case "rules":
      await saveGroup(pending.chatId, { rules: text.slice(0, 1000) });
      break;
    case "ladder": {
      const m = /^(\d+)\s*\/\s*(\d+)$/.exec(text.trim());
      if (!m || Number(m[1]) >= Number(m[2])) {
        await fail("Send like: `3/5` (mute count smaller than ban count)");
        return true;
      }
      await saveGroup(pending.chatId, { warnMuteAt: Number(m[1]), warnBanAt: Number(m[2]) });
      break;
    }
    case "night": {
      if (text.trim().toLowerCase() === "off") {
        await saveGroup(pending.chatId, { nightStart: "", nightEnd: "" });
        break;
      }
      const m = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/.exec(text.trim());
      if (!m) {
        await fail("Send like `22:00-06:00` (UTC) or `off`");
        return true;
      }
      await saveGroup(pending.chatId, { nightStart: m[1], nightEnd: m[2] });
      break;
    }
    case "log":
      await saveGroup(pending.chatId, { logChannel: text.trim().toLowerCase() === "off" ? "" : text.trim().replace(/^@/, "") });
      break;
    case "raid": {
      const m = /^(\d+)\s*\/\s*(\d+)$/.exec(text.trim());
      if (!m) {
        await fail("Send like: `20/60` (joins / window seconds, `0/0` to disable)");
        return true;
      }
      await saveGroup(pending.chatId, {
        raidMax: Math.min(500, Number(m[1])),
        raidSecs: Math.max(10, Math.min(3600, Number(m[2]) || 60)),
      });
      break;
    }
    default:
      state.groupSetup = undefined;
      await persist();
      return true;
  }
  await logMod(pending.chatId, "gset", "", tgId, `${pending.key} (dm)`);
  state.groupSetup = undefined;
  await persist();
  await openGroupDM(chatId, tgId, pending.chatId);
  return true;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

function parseCommand(text: string): { command: string; args: string } {
  const first = text.split(/\s+/)[0].toLowerCase().split("@")[0].slice(1);
  return { command: first, args: text.slice(first.length + 1).trim() };
}

function replyTarget(msg: { reply_to_message?: { from?: TelegramUser } }): TelegramUser | null {
  const from = msg.reply_to_message?.from as (TelegramUser & { is_bot?: boolean }) | undefined;
  if (!from || from.is_bot) return null;
  return from;
}

function parseDuration(raw: string): number | null {
  const m = /^(\d+)\s*([smhd])?$/i.exec(raw.trim());
  if (!m) return null;
  const n = Number(m[1]);
  const unit = (m[2] || "m").toLowerCase();
  const mult = unit === "s" ? 1 : unit === "h" ? 3600 : unit === "d" ? 86400 : 60;
  return Math.max(60, Math.min(30 * 86400, n * mult));
}

async function mirrorLog(chatId: string, settings: GroupSettings, text: string): Promise<void> {
  if (!settings.logChannel) return;
  await sendMessage(Number(settings.logChannel) || settings.logChannel, `[${chatId}] ${text}`.slice(0, 1000));
}

async function requireAdmin(chatId: number, fromId: number, senderChatId?: number): Promise<boolean> {
  const admin = await adminCheck(String(chatId), fromId, senderChatId ? { sender_chat: { id: senderChatId } } : undefined);
  if (!admin) {
    await sendMessage(chatId, "🔒 Group admins only.");
  }
  return admin;
}

async function handleGroupCommand(
  chatId: string,
  from: TelegramUser,
  messageId: number,
  text: string,
  msg: { reply_to_message?: { from?: TelegramUser; message_id?: number; text?: string }; entities?: { type: string; user?: TelegramUser }[]; sender_chat?: { id: number } },
  settings: GroupSettings,
  group: GroupRecord,
): Promise<void> {
  const cid = Number(chatId);
  const { command, args } = parseCommand(text);

  // Public commands (everyone).
  if (command === "rules") {
    await sendMessage(cid, `📜 *Group rules*\n\n${settings.rules || "Be kind. No spam."}`);
    return;
  }
  if (command === "id") {
    const target = replyTarget(msg) || from;
    await sendMessage(cid, `🆔 ${displayName(target)}\nuser id: \`${target.id}\`\nchat id: \`${chatId}\``);
    return;
  }
  if (command === "info") {
    const target = replyTarget(msg) || from;
    const status = await getChatMemberStatus(cid, target.id);
    const warns = await getWarns(chatId, String(target.id)).catch(() => ({ warns: [], count: 0 }));
    await sendMessage(
      cid,
      `👤 *${displayName(target)}*\nusername: ${target.username ? `@${target.username}` : "—"}\nid: \`${target.id}\`\nstatus: ${status || "member"}\nwarnings: ${warns.count}`,
    );
    return;
  }
  if (command === "report") {
    const target = replyTarget(msg);
    if (!target) {
      await sendMessage(cid, "Reply to the offending message with /report.");
      return;
    }
    const admins = await getChatAdmins(cid);
    const mentions = admins.map((a) => (a.username ? `@${a.username}` : displayName({ id: a.id, first_name: a.firstName } as TelegramUser))).slice(0, 5).join(" ");
    const repliedId = msg.reply_to_message?.message_id;
    await logMod(chatId, "report", String(target.id), String(from.id), (msg.reply_to_message?.text || "").slice(0, 200));
    await mirrorLog(chatId, settings, `🚩 Report by ${displayName(from)} against ${displayName(target)}`);
    await sendMessage(
      cid,
      `🚩 *Report filed* against ${displayName(target)} by ${displayName(from)}.\nAdmins: ${mentions || "please review"}`,
      inlineKeyboard([
        [
          { text: "🗑 Delete", callback_data: `rd_${repliedId || 0}_${target.id}` },
          { text: "🔨 Ban", callback_data: `rb_${repliedId || 0}_${target.id}` },
          { text: "Ignore", callback_data: `ri_${repliedId || 0}_${target.id}` },
        ],
      ]),
    );
    return;
  }
  if (command === "gappeal") {
    if (args.length < 5) {
      await sendMessage(cid, "Usage: /gappeal <what happened> — admins will review it.");
      return;
    }
    await logMod(chatId, "appeal", String(from.id), String(from.id), args.slice(0, 300));
    await mirrorLog(chatId, settings, `📝 Appeal from ${displayName(from)}: ${args.slice(0, 200)}`);
    await sendMessage(cid, "📝 Appeal recorded — admins will review it. Thanks.");
    return;
  }
  if (command === "filters" && !args) {
    const list = settings.filters.length
      ? settings.filters.map((f) => `• \`${f.keyword}\``).join("\n")
      : "No auto-reply filters yet.";
    await sendMessage(cid, `⚡ *Auto-reply filters*\n\n${list}\n\nAdmins: /filters add <word> | <reply>`);
    return;
  }

  // Everything below requires group admin.
  if (!(await requireAdmin(cid, from.id, msg.sender_chat?.id))) return;

  if (command === "gsetup") {
    await saveGroup(chatId, { enabled: true }, "");
    await logMod(chatId, "setup", "", String(from.id), "");
    await sendMessage(
      cid,
      `✅ *Group linked!* Anti-spam is ON.\n\nLinks: strict • Flood: ${settings.floodMax}/${settings.floodSecs}s • Captcha: ${settings.captcha ? "on" : "off"}\n\n/gsettings to view • /gset to tune • /help_group for all commands.`,
    );
    return;
  }
  if (command === "gsettings" || command === "help_group") {
    await sendMessage(
      cid,
      `⚙️ *Group Manager 3.0*\n\nStatus: ${settings.enabled !== false ? "🟢 ON" : "🔴 OFF"} • Members: ${group.memberCount ?? "—"}\n\n🔒 Settings live *privately in my DM*: open @MeetzoExclusiveBot → /groups → tap this group.\n\n*Moderation:* /warn /pardon /warns /mute /unmute /ban /unban /kick /purge /slowmode /lock /unlock /pin\n*Federation:* /gban /ungban (creator) • /gbans • /bans\n*Info:* /stats /admins /sync /rules /id /info /report /filters /giveaway /gappeal\n\n🛡 Anti-raid, captcha gate, night mode and 10+ filters are configured in DM.`,
    );
    return;
  }
  if (command === "gset") {
    await sendMessage(cid, "🔒 Settings moved to my DM (keeps filter rules hidden from spammers): open @MeetzoExclusiveBot → /groups → tap this group.");
    return;
  }
  if (command === "warn") {
    const target = replyTarget(msg) || mentionTarget(msg);
    if (!target) {
      await sendMessage(cid, "Reply to the user's message with /warn <reason>.");
      return;
    }
    const reason = args || "No reason given";
    const count = await addWarn(chatId, String(target.id), reason, String(from.id));
    await logMod(chatId, "warn", String(target.id), String(from.id), reason);
    await mirrorLog(chatId, settings, `⚠️ Warn ${count} → ${displayName(target)}: ${reason}`);
    await sendMessage(cid, `⚠️ ${displayName(target)} warned (${count}/${settings.warnBanAt}): ${reason}`);
    if (count >= settings.warnBanAt) {
      await banChatUser(cid, target.id);
      await logMod(chatId, "auto_ban", String(target.id), String(from.id), `${count} warns`);
      await sendMessage(cid, `🔨 ${displayName(target)} banned (${count} warnings).`);
    } else if (count >= settings.warnMuteAt) {
      await restrictChatUser(cid, target.id, { sendMessages: false, until: Math.floor(Date.now() / 1000) + 86400 });
      await logMod(chatId, "auto_mute", String(target.id), String(from.id), `${count} warns`);
      await sendMessage(cid, `🔇 ${displayName(target)} muted 24h (${count} warnings).`);
    }
    return;
  }
  if (command === "warns") {
    const target = replyTarget(msg) || mentionTarget(msg) || from;
    const { warns, count } = await getWarns(chatId, String(target.id));
    if (!count) {
      await sendMessage(cid, `✅ ${displayName(target)} has no warnings.`);
      return;
    }
    await sendMessage(cid, `⚠️ *Warnings for ${displayName(target)} (${count}):*\n` + warns.slice(0, 10).map((w) => `• ${w.reason || "—"}`).join("\n"));
    return;
  }
  if (command === "pardon") {
    const target = replyTarget(msg) || mentionTarget(msg);
    if (!target) {
      await sendMessage(cid, "Reply to the user's message with /pardon.");
      return;
    }
    await clearWarns(chatId, String(target.id));
    await logMod(chatId, "pardon", String(target.id), String(from.id), "");
    await sendMessage(cid, `✅ ${displayName(target)} pardoned — warnings cleared.`);
    return;
  }
  if (command === "mute" || command === "unmute") {
    const target = replyTarget(msg) || mentionTarget(msg);
    if (!target) {
      await sendMessage(cid, `Reply to the user's message with /${command}.`);
      return;
    }
    if (command === "mute") {
      const secs = parseDuration(args) || settings.floodMuteMin * 60;
      await restrictChatUser(cid, target.id, { sendMessages: false, until: Math.floor(Date.now() / 1000) + secs });
      await logMod(chatId, "mute", String(target.id), String(from.id), fmtDur(secs));
      await sendMessage(cid, `🔇 ${displayName(target)} muted for ${fmtDur(secs)}.`);
    } else {
      await restrictChatUser(cid, target.id, { sendMessages: true });
      await logMod(chatId, "unmute", String(target.id), String(from.id), "");
      await sendMessage(cid, `🔊 ${displayName(target)} unmuted.`);
    }
    return;
  }
  if (command === "ban" || command === "unban") {
    const target = replyTarget(msg) || mentionTarget(msg);
    const argId = /^\d{5,15}$/.test(args.trim()) ? Number(args.trim()) : null;
    const targetId = target?.id ?? argId;
    if (!targetId) {
      await sendMessage(cid, `Reply to the user's message with /${command}, or use /${command} <user_id> (ids are listed in /bans).`);
      return;
    }
    const label = target ? displayName(target) : `user ${targetId}`;
    if (command === "ban") {
      await banChatUser(cid, targetId);
      await banUser(chatId, String(targetId), args.slice(0, 200), String(from.id));
      await logMod(chatId, "ban", String(targetId), String(from.id), args.slice(0, 200));
      await mirrorLog(chatId, settings, `🔨 Ban: ${label} by ${displayName(from)}`);
      await sendMessage(cid, `🔨 ${label} banned.`);
    } else {
      await unbanChatUser(cid, targetId);
      await unbanUser(chatId, String(targetId));
      await logMod(chatId, "unban", String(targetId), String(from.id), "");
      await sendMessage(cid, `✅ ${label} unbanned.`);
    }
    return;
  }
  if (command === "kick") {
    const target = replyTarget(msg) || mentionTarget(msg);
    if (!target) {
      await sendMessage(cid, "Reply to the user's message with /kick.");
      return;
    }
    await banChatUser(cid, target.id);
    await unbanChatUser(cid, target.id);
    await logMod(chatId, "kick", String(target.id), String(from.id), args.slice(0, 200));
    await mirrorLog(chatId, settings, `👢 Kick: ${displayName(target)} by ${displayName(from)}`);
    await sendMessage(cid, `👢 ${displayName(target)} kicked.`);
    return;
  }
  if (command === "gban") {
    if (!(await isCreator(chatId, from.id))) {
      await sendMessage(cid, "🔒 Group creator only — global bans affect every federated group.");
      return;
    }
    const target = replyTarget(msg) || mentionTarget(msg);
    if (!target) {
      await sendMessage(cid, "Reply to the user's message with /gban [reason].");
      return;
    }
    const reason = args || "No reason given";
    await gbanUser(String(target.id), reason, String(from.id));
    await banChatUser(cid, target.id);
    await logMod(chatId, "gban", String(target.id), String(from.id), reason);
    await mirrorLog(chatId, settings, `⛔ Global ban: ${displayName(target)} — ${reason}`);
    await sendMessage(cid, `⛔ ${displayName(target)} added to the *global ban list* — applies to every federated group.`);
    return;
  }
  if (command === "ungban") {
    if (!(await isCreator(chatId, from.id))) {
      await sendMessage(cid, "🔒 Group creator only.");
      return;
    }
    const target = replyTarget(msg) || mentionTarget(msg);
    if (!target) {
      await sendMessage(cid, "Reply to the user's message with /ungban.");
      return;
    }
    await ungbanUser(String(target.id));
    await logMod(chatId, "ungban", String(target.id), String(from.id), "");
    await sendMessage(cid, `✅ ${displayName(target)} removed from the global ban list.`);
    return;
  }
  if (command === "admins") {
    const { admins, syncedAt } = await getGroupAdmins(chatId);
    const list = admins.length
      ? admins.map((a) => `• ${a.firstName || "Admin"}${a.username ? ` (@${a.username})` : ""}${a.status === "creator" ? " 👑" : ""}`).join("\n")
      : "No roster cached yet — it syncs automatically on activity.";
    await sendMessage(cid, `🛡 *Admins (${admins.length})*\n\n${list}${syncedAt ? `\n\n_synced ${new Date(syncedAt * 1000).toUTCString()}_` : ""}`);
    return;
  }
  if (command === "sync") {
    const ok = await refreshRoster(chatId);
    const { admins } = await getGroupAdmins(chatId);
    await logMod(chatId, "roster_sync", "", String(from.id), ok ? `${admins.length} admins` : "failed");
    await sendMessage(cid, ok ? `🔄 Admin roster synced — ${admins.length} admins cached.` : "⚠️ Couldn't sync the roster — I need admin rights here.");
    return;
  }
  if (command === "bans") {
    const rows = await listBans(chatId, 10);
    await sendMessage(
      cid,
      rows.length
        ? `🚫 *Local bans (latest ${rows.length}):*\n${rows.map((r) => `• ${r.user_id}${r.reason ? ` — ${r.reason}` : ""}`).join("\n")}\n\nReply to a user with /unban to lift.`
        : "🚫 No local bans recorded.",
    );
    return;
  }
  if (command === "gbans") {
    const rows = await listGbans(10);
    await sendMessage(
      cid,
      rows.length
        ? `⛔ *Global bans (latest ${rows.length}):*\n${rows.map((r) => `• ${r.user_id} — ${r.reason || "no reason"}`).join("\n")}`
        : "⛔ Global ban list is empty.",
    );
    return;
  }
  if (command === "purge") {
    const target = replyTarget(msg);
    if (!target || !msg.reply_to_message?.message_id) {
      await sendMessage(cid, "Reply to the first spam message with /purge to delete it.");
      return;
    }
    await deleteChatMessage(cid, msg.reply_to_message.message_id);
    await deleteChatMessage(cid, messageId);
    await logMod(chatId, "purge", String(target.id), String(from.id), "");
    return;
  }
  if (command === "slowmode") {
    const secs = args.toLowerCase() === "off" ? 0 : parseDuration(args) || 30;
    await setChatSlowMode(cid, secs);
    await logMod(chatId, "slowmode", "", String(from.id), `${secs}s`);
    await sendMessage(cid, secs ? `🐢 Slow mode: ${fmtDur(secs)} between messages.` : "🐢 Slow mode off.");
    return;
  }
  if (command === "lock" || command === "unlock") {
    const mediaOnly = args.toLowerCase().includes("media");
    if (command === "lock") {
      const ok = await setChatPermissions(cid, {
        can_send_messages: false,
        can_send_media_messages: false,
        can_send_other_messages: false,
        can_add_web_page_previews: false,
      });
      void mediaOnly;
      await logMod(chatId, "lock", "", String(from.id), "");
      await sendMessage(cid, ok ? "🔒 Chat locked (read-only)." : "Couldn't lock — I need admin rights to change permissions.");
    } else {
      const ok = await setChatPermissions(cid, {
        can_send_messages: true,
        can_send_media_messages: true,
        can_send_other_messages: true,
        can_add_web_page_previews: true,
      });
      await logMod(chatId, "unlock", "", String(from.id), "");
      await sendMessage(cid, ok ? "🔓 Chat unlocked." : "Couldn't unlock — I need admin rights.");
    }
    return;
  }
  if (command === "pin") {
    if (!msg.reply_to_message?.message_id) {
      await sendMessage(cid, "Reply to a message with /pin to pin it.");
      return;
    }
    await pinChatMessage(cid, msg.reply_to_message.message_id);
    await logMod(chatId, "pin", "", String(from.id), "");
    await sendMessage(cid, "📌 Pinned.");
    return;
  }
  if (command === "stats") {
    const [members, stats] = await Promise.all([getChatMemberCount(cid), getGroupStats(chatId)]);
    const lines = stats
      ? `Messages: ${stats.messages} • Commands: ${stats.commands}\nJoins: ${stats.joins} • Leaves: ${stats.leaves}\nSpam blocked: ${stats.spam_blocked} • Flood mutes: ${stats.flood_mutes}\nCaptcha passed: ${stats.captchas_passed} • Kicked: ${stats.captchas_kicked}\nWarns: ${stats.warns} • Bans: ${stats.bans}`
      : "Activity counters start after the next install.";
    await sendMessage(cid, `📊 *Group stats*\n\nMembers: ${members ?? group.memberCount ?? "—"}\n${lines}\nWarn ladder: ${settings.warnMuteAt}→mute, ${settings.warnBanAt}→ban\nFilters: ${settings.filters.length} • Blocked words: ${settings.words.length}`);
    return;
  }
  if (command === "filters") {
    await handleFiltersCmd(cid, from, args, settings, chatId);
    return;
  }
  if (command === "giveaway") {
    await handleGiveaway(cid, from, args, settings, chatId);
    return;
  }
  await sendMessage(cid, "Unknown group command. Try /gsettings or /help_group.");
}

function mentionTarget(msg: { entities?: { type: string; user?: TelegramUser }[] }): TelegramUser | null {
  const ent = msg.entities?.find((e) => e.type === "text_mention" && e.user && !(e.user as TelegramUser & { is_bot?: boolean }).is_bot);
  return (ent?.user as TelegramUser) || null;
}

function fmtDur(secs: number): string {
  if (secs < 3600) return `${Math.round(secs / 60)} min`;
  if (secs < 86400) return `${Math.round(secs / 3600)} h`;
  return `${Math.round(secs / 86400)} days`;
}

// ---------------------------------------------------------------------------
// Filters + giveaway
// ---------------------------------------------------------------------------

async function checkFilters(chatId: number | string, messageId: number, text: string, settings: GroupSettings): Promise<void> {
  if (!text || !settings.filters.length) return;
  const lower = text.toLowerCase();
  const hit = settings.filters.find((f) => f.keyword && lower.includes(f.keyword.toLowerCase()));
  if (hit) {
    await sendMessage(chatId, hit.reply.slice(0, 1000));
    void messageId;
  }
}

async function handleFiltersCmd(chatId: number, _from: TelegramUser, args: string, settings: GroupSettings, chatIdStr: string): Promise<void> {
  const [op, ...rest] = args.split("|").map((s) => s.trim());
  if (op === "add" && rest.length >= 2) {
    const keyword = rest[0].toLowerCase();
    const reply = rest.slice(1).join(" | ").slice(0, 500);
    if (!keyword || !reply) {
      await sendMessage(chatId, "Usage: /filters add <word> | <reply>");
      return;
    }
    const filters = [...settings.filters.filter((f) => f.keyword !== keyword), { keyword, reply }];
    await saveGroup(chatIdStr, { filters });
    await logMod(chatIdStr, "filter_add", "", "", keyword);
    await sendMessage(chatId, `⚡ Auto-reply added for \`${keyword}\`.`);
    return;
  }
  if (op === "del" && rest[0]) {
    const keyword = rest[0].toLowerCase();
    await saveGroup(chatIdStr, { filters: settings.filters.filter((f) => f.keyword !== keyword) });
    await logMod(chatIdStr, "filter_del", "", "", keyword);
    await sendMessage(chatId, `⚡ Filter removed: \`${keyword}\`.`);
    return;
  }
  const list = settings.filters.length ? settings.filters.map((f) => `• \`${f.keyword}\``).join("\n") : "none yet";
  await sendMessage(chatId, `⚡ *Filters*\n\n${list}\n\nAdd: /filters add <word> | <reply>\nDel: /filters del <word>`);
}

async function handleGiveaway(chatId: number, _from: TelegramUser, args: string, settings: GroupSettings, chatIdStr: string): Promise<void> {
  const [sub, ...rest] = args.split(/\s+/);
  if (sub === "start" && rest.join(" ")) {
    await saveGroup(chatIdStr, { giveawayActive: rest.join(" ").slice(0, 120), giveawayEntries: [] });
    await logMod(chatIdStr, "giveaway_start", "", "", rest.join(" ").slice(0, 120));
    await sendMessage(
      chatId,
      `🎁 *Giveaway: ${rest.join(" ").slice(0, 120)}*\n\nTap to enter!`,
      inlineKeyboard([[{ text: "🎉 Enter giveaway", callback_data: "gjoin" }]]),
    );
    return;
  }
  if (sub === "draw") {
    const entries = settings.giveawayEntries || [];
    if (!entries.length) {
      await sendMessage(chatId, "No entries yet.");
      return;
    }
    const winner = entries[Math.floor(Math.random() * entries.length)];
    await saveGroup(chatIdStr, { giveawayActive: null, giveawayEntries: [] });
    await logMod(chatIdStr, "giveaway_draw", winner, "", settings.giveawayActive || "");
    await sendMessage(chatId, `🏆 Giveaway winner for ${settings.giveawayActive || "the prize"}: user ${winner} — congrats! Contact an admin to claim.`);
    return;
  }
  if (sub === "end" || sub === "cancel") {
    await saveGroup(chatIdStr, { giveawayActive: null, giveawayEntries: [] });
    await sendMessage(chatId, "Giveaway closed.");
    return;
  }
  await sendMessage(chatId, "Usage: /giveaway start <prize> • /giveaway draw • /giveaway end");
}
