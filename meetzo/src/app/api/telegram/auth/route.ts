import { NextResponse } from "next/server";
import { getAdminAuth } from "@/lib/firebaseAdmin";
import { telegramDisplayName, telegramUid, verifyTelegramInitData } from "@/lib/server/telegram";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { initData?: unknown };
    if (typeof body.initData !== "string") {
      return NextResponse.json({ error: "Telegram initData is required" }, { status: 400 });
    }

    const maxAge = Number(process.env.TELEGRAM_INIT_DATA_MAX_AGE_SECONDS || 86_400);
    const verified = verifyTelegramInitData(body.initData, Number.isFinite(maxAge) ? maxAge : 86_400);
    const uid = telegramUid(verified.user.id);
    const displayName = telegramDisplayName(verified.user);
    const adminAuth = await getAdminAuth("telegram-auth");

    // Firebase custom-token sign-in creates the Firebase user on first login.
    // Keep the Telegram identity in the UID and never use a Telegram username
    // as an identity, because usernames can change.
    try {
      await adminAuth.getUser(uid);
      await adminAuth.updateUser(uid, { displayName });
    } catch {
      await adminAuth.createUser({ uid, displayName });
    }

    const token = await adminAuth.createCustomToken(uid, {
      provider: "telegram",
      telegramId: String(verified.user.id),
    });

    return NextResponse.json({
      token,
      uid,
      telegram: {
        id: verified.user.id,
        username: verified.user.username || null,
        displayName,
        languageCode: verified.user.language_code || null,
      },
    });
  } catch (error) {
    console.error("Telegram authentication failed:", error);
    return NextResponse.json({ error: "Telegram authentication failed" }, { status: 401 });
  }
}
