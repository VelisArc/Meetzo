import { NextResponse } from "next/server";
import { handleTelegramUpdate } from "@/lib/server/telegramEngine";

export const runtime = "nodejs";

// Meetzo Telegram bot: dating-only. Every private chat goes to the dating
// conversation engine. Group/supergroup management was removed.

export async function POST(request: Request) {
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const receivedSecret = request.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!expectedSecret || receivedSecret !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const update = (await request.json()) as Parameters<typeof handleTelegramUpdate>[0];
    await handleTelegramUpdate(update);
  } catch (error) {
    console.error("Telegram webhook failed:", error);
  }
  // Always 200: Telegram retries non-200 updates and would double-deliver.
  return NextResponse.json({ ok: true });
}
