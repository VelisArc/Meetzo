import { createHmac, timingSafeEqual } from "node:crypto";

export interface TelegramWebAppUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  allows_write_to_pm?: boolean;
  photo_url?: string;
}

export interface VerifiedTelegramInitData {
  user: TelegramWebAppUser;
  authDate: number;
  queryId?: string;
}

function getBotToken(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not configured");
  return token;
}

function equalHex(left: string, right: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(left) || !/^[a-f0-9]{64}$/i.test(right)) return false;
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

export function verifyTelegramInitData(initData: string, maxAgeSeconds = 86_400): VerifiedTelegramInitData {
  if (!initData || initData.length > 10_000) throw new Error("Invalid Telegram init data");

  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash") || "";
  const authDate = Number(params.get("auth_date") || 0);
  const userRaw = params.get("user");

  if (!receivedHash || !userRaw || !Number.isSafeInteger(authDate)) throw new Error("Incomplete Telegram init data");
  const now = Math.floor(Date.now() / 1000);
  if (authDate > now + 60 || now - authDate > maxAgeSeconds) throw new Error("Expired Telegram init data");

  const dataCheckString = [...params.entries()]
    .filter(([key]) => key !== "hash")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = createHmac("sha256", "WebAppData").update(getBotToken()).digest();
  const calculatedHash = createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  if (!equalHex(calculatedHash, receivedHash)) throw new Error("Telegram signature verification failed");

  let user: TelegramWebAppUser;
  try {
    user = JSON.parse(userRaw) as TelegramWebAppUser;
  } catch {
    throw new Error("Invalid Telegram user data");
  }
  if (!Number.isSafeInteger(user.id) || user.id <= 0 || typeof user.first_name !== "string") {
    throw new Error("Invalid Telegram user");
  }

  return {
    user,
    authDate,
    queryId: params.get("query_id") || undefined,
  };
}

export function telegramUid(telegramId: number): string {
  return `telegram_${telegramId}`;
}

export function telegramDisplayName(user: TelegramWebAppUser): string {
  return [user.first_name, user.last_name].filter(Boolean).join(" ").trim() || `Telegram user ${user.id}`;
}
