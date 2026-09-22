import { NextResponse } from "next/server";
import { handleTelegramUpdate } from "@/lib/server/telegramEngine";
import type { TelegramUpdate } from "@/lib/server/telegramBot";

export const runtime = "nodejs";

// Meetzo Telegram chat bot — pure conversation, no Mini App.
// Every update is verified by Telegram's secret token, then handled by the
// conversation engine (onboarding, suggestions, matches, notifications).

export async function POST(request: Request) {
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const receivedSecret = request.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!expectedSecret || receivedSecret !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const update = (await request.json()) as TelegramUpdate;
    await handleTelegramUpdate(update);
  } catch (error) {
    console.error("Telegram webhook failed:", error);
  }
  // Always 200: Telegram retries non-200 updates and would double-deliver.
  return NextResponse.json({ ok: true });
}
