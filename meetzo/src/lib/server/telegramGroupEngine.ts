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
  getChatMemberStatus,
  getChatMemberCount,
  inlineKeyboard,
  type TelegramUpdate,
  type TelegramUser,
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
  DEFAULT_GROUP_SETTINGS,
  type GroupSettings,
} from "@/lib/server/telegramGroupStore";
import { checkSpam, checkFlood, type GroupMessageLike } from "@/lib/server/telegramGroupGuard";

// ---------------------------------------------------------------------------
// Entry point (group + supergroup only)
// ---------------------------------------------------------------------------

export async function handleGroupUpdate(update: TelegramUpdate): Promise<void> {
  try {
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

    // Bot added/removed.
    const botStatus = (msg as { my_chat_member?: { new_chat_member?: { status?: string } } }).my_chat_member;
    void botStatus;

    if (typed.new_chat_members?.length) {
      await handleNewMembers(chatId, chat.title || "this group", typed.new_chat_members, msg.message_id);
      return;
    }
    if (typed.left_chat_member) {
      await clearCaptcha(chatId, String(typed.left_chat_member.id));
      return;
    }

    if (!msg.from || (msg.from as TelegramUser & { is_bot?: boolean }).is_bot) return;
    const from = msg.from as TelegramUser;
    const text = (msg.text || "").trim();

    const group = await getGroup(chatId, chat.title || "");
    const settings = group.settings;

    // Commands (slash) — handled with or without shield.
    if (text.startsWith("/")) {
      await handleGroupCommand(chatId, from, msg.message_id, text, msg, settings);
      return;
    }

    // Admins bypass the spam shield (but their commands still work).
    const admin = await isGroupAdmin(chat.id, from.id);
    if (admin) {
      await checkFilters(chatId, msg.message_id, text, settings);
      return;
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
      return;
    }

    // Spam shield.
    const verdict = checkSpam(msg as GroupMessageLike, settings);
    if (verdict.spam) {
      await deleteChatMessage(chat.id, msg.message_id);
      const count = await addWarn(chatId, String(from.id), verdict.reason, "auto-filter").catch(() => 0);
      await logMod(chatId, "spam_delete", String(from.id), "auto-filter", `${verdict.kind}: ${verdict.detail}`);
      await mirrorLog(chatId, settings, `🧹 Spam deleted (${verdict.kind}) from ${displayName(from)} — warn ${count}`);
      if (count >= settings.warnBanAt) {
        const ok = await banChatUser(chat.id, from.id);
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
  old_chat_member?: { status?: string };
  new_chat_member?: { status?: string };
}): Promise<void> {
  const chatId = String(member.chat.id);
  const wasIn = member.old_chat_member?.status === "member" || member.old_chat_member?.status === "administrator";
  const nowStatus = member.new_chat_member?.status || "";
  if (wasIn || (nowStatus !== "member" && nowStatus !== "administrator")) return;
  // Freshly added: create the group row and prove the webhook path works.
  await getGroup(chatId, member.chat.title || "");
  const admin = await isGroupAdmin(Number(chatId), await getBotId());
  await sendMessage(
    Number(chatId),
    `👋 *Meetzo Group Manager connected!*\n\n${admin ? "✅ I have admin rights — spam shield is watching." : "⚠️ *Make me admin* (Delete messages + Ban users) or I can only read commands, not delete spam."}\n\nAn admin should send /gsetup to link this group, then /gsettings to tune. Full guide: /help_group.`,
  );
  await logMod(chatId, "bot_added", "", "", nowStatus).catch(() => {});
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

async function handleNewMembers(chatId: string, title: string, members: TelegramUser[], _msgId: number): Promise<void> {
  const group = await getGroup(chatId, title);
  for (const m of members) {
    if ((m as TelegramUser & { is_bot?: boolean }).is_bot) continue;
    const status = await getChatMemberStatus(Number(chatId), m.id);
    if (status === "creator" || status === "administrator") continue;
    if (!group.settings.captcha) {
      await sendMessage(Number(chatId), `👋 Welcome, ${displayName(m)}! Please read /rules.`);
      continue;
    }
    // Restrict until verified; cron kicks on timeout (see api worker).
    await restrictChatUser(Number(chatId), m.id, { sendMessages: false });
    const expiresAt = new Date(Date.now() + group.settings.captchaSecs * 1000).toISOString();
    const sentId = await sendMessage(
      Number(chatId),
      `👋 Welcome, ${displayName(m)}!\n\n${group.settings.welcome}\n\nTap below within ${Math.round(group.settings.captchaSecs / 60)} min or you'll be removed:`,
      inlineKeyboard([[{ text: "✅ I'm human", callback_data: `gcaptcha_${m.id}` }]]),
    );
    await setCaptcha(chatId, String(m.id), sentId, expiresAt);
    await logMod(chatId, "captcha_hold", String(m.id), "auto", "new member");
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

function fmtDuration(secs: number): string {
  if (secs < 3600) return `${Math.round(secs / 60)} min`;
  if (secs < 86400) return `${Math.round(secs / 3600)} h`;
  return `${Math.round(secs / 86400)} days`;
}

async function mirrorLog(chatId: string, settings: GroupSettings, text: string): Promise<void> {
  if (!settings.logChannel) return;
  await sendMessage(Number(settings.logChannel) || settings.logChannel, `[${chatId}] ${text}`.slice(0, 1000));
}

async function requireAdmin(chatId: number, fromId: number): Promise<boolean> {
  const admin = await isGroupAdmin(chatId, fromId);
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
  msg: { reply_to_message?: { from?: TelegramUser; message_id?: number; text?: string }; entities?: { type: string; user?: TelegramUser }[] },
  settings: GroupSettings,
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
  if (!(await requireAdmin(cid, from.id))) return;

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
      `⚙️ *Group settings*\n\nLinks: ${settings.links} (allow: ${settings.allowlist.slice(0, 6).join(", ") || "none"})\nForwards: ${settings.forwardsBlocked ? "blocked" : "allowed"} • Files: ${settings.filesBlocked ? "blocked" : "allowed"}\nFlood: ${settings.floodMax}/${settings.floodSecs}s → mute ${settings.floodMuteMin}m\nWords: ${settings.words.length} blocked • Captcha: ${settings.captcha ? `on (${settings.captchaSecs}s)` : "off"}\nWarn ladder: ${settings.warnMuteAt}→mute, ${settings.warnBanAt}→ban\nNight: ${settings.nightStart && settings.nightEnd ? `${settings.nightStart}–${settings.nightEnd} UTC` : "off"}\nLog channel: ${settings.logChannel || "off"}\n\nMod: /warn /mute /unmute /ban /unban /purge /slowmode /lock /unlock /pin /stats /blocked?\nUtil: /rules /id /info /report /filters /giveaway /gappeal`,
    );
    return;
  }
  if (command === "gset") {
    await handleGset(cid, from, args, settings, chatId);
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
    if (!target) {
      await sendMessage(cid, `Reply to the user's message with /${command}.`);
      return;
    }
    if (command === "ban") {
      await banChatUser(cid, target.id);
      await logMod(chatId, "ban", String(target.id), String(from.id), args.slice(0, 200));
      await mirrorLog(chatId, settings, `🔨 Ban: ${displayName(target)} by ${displayName(from)}`);
      await sendMessage(cid, `🔨 ${displayName(target)} banned.`);
    } else {
      await unbanChatUser(cid, target.id);
      await logMod(chatId, "unban", String(target.id), String(from.id), "");
      await sendMessage(cid, `✅ ${displayName(target)} unbanned.`);
    }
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
    const members = await getChatMemberCount(cid);
    const modlog = await getModLog(chatId, 8);
    const recent = modlog.map((m) => `• ${m.action}${m.target_uid ? ` → ${m.target_uid}` : ""}`).join("\n") || "No actions yet.";
    await sendMessage(cid, `📊 *Group stats*\n\nMembers: ${members ?? "—"}\nWarn ladder: ${settings.warnMuteAt}→mute, ${settings.warnBanAt}→ban\nFilters: ${settings.filters.length} • Blocked words: ${settings.words.length}\n\n*Recent mod actions:*\n${recent}`);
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
// /gset key-value config
// ---------------------------------------------------------------------------

async function handleGset(chatId: number, from: TelegramUser, args: string, settings: GroupSettings, chatIdStr: string): Promise<void> {
  const [keyRaw, ...rest] = args.split(/\s+/);
  const key = (keyRaw || "").toLowerCase();
  const value = rest.join(" ").trim();

  const save = async (patch: Partial<GroupSettings>, note: string) => {
    const next = await saveGroup(chatIdStr, patch);
    await logMod(chatIdStr, "gset", "", String(from.id), `${key}=${value}`.slice(0, 200));
    await sendMessage(chatId, `✅ ${note}\nCurrent: ${summarizeSetting(key, next)}`);
  };

  switch (key) {
    case "links":
      if (value !== "strict" && value !== "off") {
        await sendMessage(chatId, "Usage: /gset links strict|off");
        return;
      }
      await save({ links: value }, `Link firewall ${value === "strict" ? "ON — all links except allowlist are deleted" : "OFF"}.`);
      return;
    case "allowlist": {
      const [op, ...domParts] = value.split(/\s+/);
      const domain = domParts.join(" ").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
      if (op === "list" || !op) {
        await sendMessage(chatId, `✅ Allowed: ${settings.allowlist.join(", ") || "none"}`);
        return;
      }
      if ((op === "add" || op === "del") && domain) {
        const list = op === "add"
          ? [...new Set([...settings.allowlist, domain])]
          : settings.allowlist.filter((d) => d !== domain);
        await save({ allowlist: list }, `Allowlist ${op === "add" ? "added" : "removed"}: ${domain}`);
        return;
      }
      await sendMessage(chatId, "Usage: /gset allowlist add|del|list <domain>");
      return;
    }
    case "flood": {
      const m = /^(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)$/.exec(value);
      if (!m) {
        await sendMessage(chatId, "Usage: /gset flood <max>/<secs>/<muteMin> — e.g. 5/10/10");
        return;
      }
      await save({ floodMax: Number(m[1]), floodSecs: Number(m[2]), floodMuteMin: Number(m[3]) }, `Flood: ${m[1]} msgs / ${m[2]}s → mute ${m[3]}m.`);
      return;
    }
    case "forwards":
    case "files":
    case "captcha": {
      if (value !== "on" && value !== "off") {
        await sendMessage(chatId, `Usage: /gset ${key} on|off`);
        return;
      }
      const patch = key === "forwards" ? { forwardsBlocked: value === "on" }
        : key === "files" ? { filesBlocked: value === "on" }
        : { captcha: value === "on" };
      await save(patch, `${key} ${value}.`);
      return;
    }
    case "words": {
      const [op, ...wParts] = value.split(/\s+/);
      const word = wParts.join(" ").toLowerCase();
      if (op === "list" || !op) {
        await sendMessage(chatId, `🚫 Blocked words: ${settings.words.join(", ") || "none"}`);
        return;
      }
      if ((op === "add" || op === "del") && word) {
        const words = op === "add" ? [...new Set([...settings.words, word])] : settings.words.filter((w) => w !== word);
        await save({ words }, `Words ${op === "add" ? "added" : "removed"}: ${word}`);
        return;
      }
      await sendMessage(chatId, "Usage: /gset words add|del|list <word>");
      return;
    }
    case "welcome":
      await save({ welcome: value.slice(0, 500) || DEFAULT_GROUP_SETTINGS.welcome }, "Welcome message updated.");
      return;
    case "rules":
      await save({ rules: value.slice(0, 1000) || DEFAULT_GROUP_SETTINGS.rules }, "Rules updated. Members see them with /rules.");
      return;
    case "warnmute":
    case "warnban": {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > 20) {
        await sendMessage(chatId, `Usage: /gset ${key} <1-20>`);
        return;
      }
      await save(key === "warnmute" ? { warnMuteAt: n } : { warnBanAt: n }, `Warn ladder: mute at ${key === "warnmute" ? n : settings.warnMuteAt}, ban at ${key === "warnban" ? n : settings.warnBanAt}.`);
      return;
    }
    case "night": {
      if (value.toLowerCase() === "off") {
        await save({ nightStart: "", nightEnd: "" }, "Night mode off.");
        return;
      }
      const m = /^(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})$/.exec(value);
      if (!m) {
        await sendMessage(chatId, "Usage: /gset night HH:MM-HH:MM (UTC) or /gset night off — e.g. 22:00-06:00");
        return;
      }
      await save({ nightStart: m[1], nightEnd: m[2] }, `Night lock ${m[1]}–${m[2]} UTC (cron checks every 2 min).`);
      return;
    }
    case "log":
      await save({ logChannel: value.replace(/^@/, "") }, value ? `Log channel set: ${value}` : "Log channel off.");
      return;
    default:
      await sendMessage(chatId, "Keys: links, allowlist, flood, forwards, files, captcha, words, welcome, rules, warnmute, warnban, night, log.\nE.g. /gset links strict");
      return;
  }
}

function summarizeSetting(key: string, s: GroupSettings): string {
  switch (key) {
    case "links": return `${s.links} (allow: ${s.allowlist.join(", ") || "none"})`;
    case "flood": return `${s.floodMax}/${s.floodSecs}s mute ${s.floodMuteMin}m`;
    case "night": return s.nightStart ? `${s.nightStart}-${s.nightEnd} UTC` : "off";
    default: return "saved";
  }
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
