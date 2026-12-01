import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { createRandomState, encryptJson } from "@/lib/crypto";
import {
  buildSessionCookieOptions,
  GOOGLE_READONLY_SCOPES,
  GOOGLE_STATE_COOKIE,
  GOOGLE_WRITE_SCOPES,
  isGoogleOAuthConfigured,
  resolveGoogleRedirectUri,
} from "@/lib/google";

export async function GET(req: NextRequest) {
  if (!isGoogleOAuthConfigured()) {
    return NextResponse.json(
      { error: "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not configured." },
      { status: 503 }
    );
  }

  const mode = req.nextUrl.searchParams.get("mode") === "write" ? "write" : "readonly";
  const returnToRaw = req.nextUrl.searchParams.get("returnTo") || "/google";
  const returnTo = returnToRaw.startsWith("/") && !returnToRaw.startsWith("//") ? returnToRaw : "/google";

  const state = createRandomState();
  const redirectUri = resolveGoogleRedirectUri(req.url);

  const scopes =
    mode === "write"
      ? [...GOOGLE_READONLY_SCOPES, ...GOOGLE_WRITE_SCOPES]
      : GOOGLE_READONLY_SCOPES;

  const stateCookie = encryptJson({ state, returnTo, mode });

  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", process.env.GOOGLE_CLIENT_ID!);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", scopes.join(" "));
  authUrl.searchParams.set("access_type", "offline");
  authUrl.searchParams.set("include_granted_scopes", "true");
  authUrl.searchParams.set("prompt", "consent");
  authUrl.searchParams.set("state", state);

 const response = NextResponse.redirect(authUrl.toString());

response.cookies.set(
  GOOGLE_STATE_COOKIE,
  stateCookie,
  buildSessionCookieOptions(600)
);

return response;}
