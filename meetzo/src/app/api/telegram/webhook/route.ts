import { NextResponse } from "next/server";

export const runtime = "nodejs";

interface TelegramUpdate {
  message?: {
    chat?: { id: number; type?: string };
    text?: string;
    from?: { first_name?: string };
  };
}

function miniAppUrl(): string {
  const configured = process.env.TELEGRAM_MINI_APP_URL?.trim();
  if (configured) return configured;
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
  return `${site}/en/telegram`;
}

async function sendTelegramMessage(chatId: number, text: string, withButton = false) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not configured");

  const replyMarkup = withButton
    ? {
        inline_keyboard: [[{ text: "Open Meetzo", web_app: { url: miniAppUrl() } }]],
      }
    : undefined;
  const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, reply_markup: replyMarkup }),
  });
  if (!response.ok) throw new Error(`Telegram sendMessage failed: ${response.status}`);
}

export async function POST(request: Request) {
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  const receivedSecret = request.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!expectedSecret || receivedSecret !== expectedSecret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const update = (await request.json()) as TelegramUpdate;
    const message = update.message;
    const chatId = message?.chat?.id;
    if (!chatId) return NextResponse.json({ ok: true });

    const command = (message.text || "").trim().toLowerCase().split(/\s+/)[0];
    if (command === "/start" || command === "/open" || command === "/meetzo") {
      await sendTelegramMessage(
        chatId,
        `Hi${message.from?.first_name ? ` ${message.from.first_name}` : ""}! Meet people, match, and chat privately on Meetzo.\n\nUse the button below to open the app.`,
        true,
      );
    } else if (command === "/help") {
      await sendTelegramMessage(chatId, "Use /start to open Meetzo. Your Telegram identity is verified inside the Mini App.");
    } else {
      await sendTelegramMessage(chatId, "Tap the button below to open Meetzo.", true);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Telegram webhook failed:", error);
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
