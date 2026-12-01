import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { decryptJson } from "@/lib/crypto";
import {
  GOOGLE_STATE_COOKIE,
  isGoogleOAuthConfigured,
  readGoogleSession,
  resolveGoogleRedirectUri,
  writeGoogleSession,
} from "@/lib/google";

export async function GET(req: NextRequest) {
  const origin = req.nextUrl.origin;
  const code = req.nextUrl.searchParams.get("code");
  const stateParam = req.nextUrl.searchParams.get("state");
  const oauthError = req.nextUrl.searchParams.get("error");

  const cookieStore = await cookies();
  const stateCookieRaw = cookieStore.get(GOOGLE_STATE_COOKIE)?.value;
  cookieStore.delete(GOOGLE_STATE_COOKIE);

  const parsedState = stateCookieRaw
    ? decryptJson<{ state: string; returnTo: string; mode: string }>(stateCookieRaw)
    : null;

  const returnTo = parsedState?.returnTo || "/google";

  if (oauthError) {
    return NextResponse.redirect(`${origin}${returnTo}?google_error=${encodeURIComponent(oauthError)}`);
  }

  if (!code || !stateParam || !parsedState || parsedState.state !== stateParam) {
    return NextResponse.redirect(`${origin}${returnTo}?google_error=invalid_oauth_state`);
  }

  if (!isGoogleOAuthConfigured()) {
    return NextResponse.redirect(`${origin}${returnTo}?google_error=missing_google_env`);
  }

  const redirectUri = resolveGoogleRedirectUri(req.url);

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }).toString(),
  });

  if (!tokenRes.ok) {
  const errorDetails = await tokenRes.json().catch(() => ({}));

  console.error("Google OAuth token exchange failed:", {
    status: tokenRes.status,
    error: errorDetails.error,
    description: errorDetails.error_description,
  });

  const error = errorDetails.error || "token_exchange_failed";

  return NextResponse.redirect(
    `${origin}${returnTo}?google_error=${encodeURIComponent(error)}`
  );
}
  const tokens = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope?: string;
  };

  let profile: { email?: string; name?: string; picture?: string } = {};
  try {
    const profileRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    if (profileRes.ok) {
      profile = (await profileRes.json()) as { email?: string; name?: string; picture?: string };
    }
  } catch {
    // Profile info is optional
  }

  const previous = await readGoogleSession();
  const mergedScopes = Array.from(
    new Set([...(previous?.scopes || []), ...(tokens.scope ? tokens.scope.split(" ") : [])])
  );

  await writeGoogleSession({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token || previous?.refresh_token,
    expiry_date: Date.now() + (tokens.expires_in || 3600) * 1000,
    scopes: mergedScopes,
    email: profile.email || previous?.email,
    name: profile.name || previous?.name,
    picture: profile.picture || previous?.picture,
  });

  return NextResponse.redirect(`${origin}${returnTo}?google_connected=1`);
}
