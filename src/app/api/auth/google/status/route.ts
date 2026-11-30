import { NextResponse } from "next/server";
import { clearGoogleSession, getValidGoogleSession, toGoogleAuthStatus } from "@/lib/google";

export async function GET() {
  const session = await getValidGoogleSession();
  return NextResponse.json(toGoogleAuthStatus(session));
}

export async function DELETE() {
  await clearGoogleSession();
  return NextResponse.json({ disconnected: true });
}
