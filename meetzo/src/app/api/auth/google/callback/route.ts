import { NextRequest, NextResponse } from "next/server";
import { exchangeGoogleCode, verifyGoogleIDToken, getGoogleUserInfo, createTokenPair, setAuthCookies, findUserByEmail, createUser } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const storedState = req.cookies.get("oauth_state")?.value;
  const error = req.nextUrl.searchParams.get("error");

  // Clear state cookie
  const clearCookieRes = NextResponse.redirect(new URL("/", req.url));
  clearCookieRes.cookies.delete("oauth_state");

  if (error) {
    return NextResponse.redirect(new URL(`/auth?error=${encodeURIComponent(error)}`, req.url));
  }

  if (!code || !state || state !== storedState) {
    return NextResponse.redirect(new URL("/auth?error=invalid_state", req.url));
  }

  try {
    // Exchange code for tokens
    const tokens = await exchangeGoogleCode(code);

    // Verify ID token
    const payload = await verifyGoogleIDToken(tokens.id_token);
    if (!payload) {
      return NextResponse.redirect(new URL("/auth?error=invalid_id_token", req.url));
    }

    const email = payload.email?.toLowerCase();
    if (!email || !payload.email_verified) {
      return NextResponse.redirect(new URL("/auth?error=email_not_verified", req.url));
    }

    // Get additional user info
    let name = payload.name;
    let picture = payload.picture;
    if (!name || !picture) {
      const userInfo = await getGoogleUserInfo(tokens.access_token);
      if (userInfo) {
        name = name || userInfo.name;
        picture = picture || userInfo.picture;
      }
    }

    // Find or create user
    let user = await findUserByEmail(email);
    if (!user) {
      user = await createUser({
        uid: payload.sub,
        email,
        name,
        picture,
        emailVerified: true,
        provider: "google",
      });
    } else {
      // Update profile with Google info if missing
      if (!user.name && name) await updateUser(user.uid, { name });
      if (!user.picture && picture) await updateUser(user.uid, { picture });
    }

    // Create session tokens
    const sessionTokens = await createTokenPair(user);
    await setAuthCookies(sessionTokens.accessToken, sessionTokens.refreshToken);

    // Redirect to app
    return NextResponse.redirect(new URL("/", req.url));
  } catch (err) {
    console.error("Google OAuth callback error:", err);
    return NextResponse.redirect(new URL("/auth?error=oauth_failed", req.url));
  }
}

async function updateUser(uid: string, data: { name?: string; picture?: string }) {
  const internalApiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";
  const internalSecret = process.env.INTERNAL_SECRET || "";
  try {
    await fetch(`${internalApiUrl}/api/internal/user/update?uid=${encodeURIComponent(uid)}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "x-internal-secret": internalSecret,
      },
      body: JSON.stringify(data),
    });
  } catch {
    // Silently fail
  }
}