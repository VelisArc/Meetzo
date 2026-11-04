import type { Context, Hono } from "hono";
import type { AppVariables } from "./env.js";
import { handleTelegramUpdate } from "../telegram/telegramEngine.js";
import { safeEqual } from "../shared/common.js";
import type { TelegramUpdate } from "../telegram/telegramBot.js";

/**
 * Telegram Bot API webhook.
 *
 * The bot engine originally lived in the Next.js app, which is now a static
 * Cloudflare Pages export — so the webhook URL was a 404. It runs here in the
 * API process, using the same database and internal endpoints as the apps.
 */
export async function handleTelegramWebhook(
  c: Context<{ Variables: AppVariables }>
): Promise<Response> {
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || "";
  const receivedSecret = c.req.header("x-telegram-bot-api-secret-token") || "";

  // Timing-safe: `!==` leaks the secret one byte at a time to anyone who can
  // measure response latency against this public endpoint.
  if (!expectedSecret || !safeEqual(receivedSecret, expectedSecret)) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  try {
    const update = (await c.req.json()) as TelegramUpdate;
    await handleTelegramUpdate(update);
  } catch (error) {
    console.error("Telegram webhook failed:", error);
  }

  // Always 200: Telegram retries non-200 updates and would double-deliver.
  return c.json({ ok: true });
}

export function registerTelegramRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.post("/api/telegram/webhook", handleTelegramWebhook);
}
