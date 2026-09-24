import { NextResponse } from "next/server";
import { handleTelegramUpdate } from "@/lib/server/telegramEngine";
import { handleGroupUpdate } from "@/lib/server/telegramGroupEngine";
import { markUpdateSeen } from "@/lib/server/telegramGroupStore";
import type { TelegramUpdate } from "@/lib/server/telegramBot";

export const runtime = "nodejs";

// Meetzo Telegram bot: private chats go to the dating conversation engine,
// group/supergroup updates go to the Group Manager engine (dating-independent).
// Every update is verified by Telegram's secret token first, then deduped:
// Telegram retries non-acked updates, so processing the same update_id twice
// would double-warn, double-captcha, and double-count at scale.

function isGroupUpdate(update: TelegramUpdate): boolean {
  const chatType =
    update.message?.chat?.type ||
    update.callback_query?.message?.chat?.type ||
    update.my_chat_member?.chat?.type ||
    update.chat_member?.chat?.type ||
    update.chat_join_request?.chat?.type ||
    "";
  return chatType === "group" || chatType === "supergroup";
}

export async function POST(request: Request) {
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const receivedSecret = request.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!expectedSecret || receivedSecret !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const update = (await request.json()) as TelegramUpdate;
    if (typeof update.update_id === "number") {
      const duplicate = await markUpdateSeen(update.update_id);
      if (duplicate) return NextResponse.json({ ok: true, duplicate: true });
    }
    if (isGroupUpdate(update)) {
      await handleGroupUpdate(update);
    } else {
      await handleTelegramUpdate(update);
    }
  } catch (error) {
    console.error("Telegram webhook failed:", error);
  }
  // Always 200: Telegram retries non-200 updates and would double-deliver.
  return NextResponse.json({ ok: true });
}
