import { NextResponse } from "next/server";
import { isGoogleOAuthConfigured } from "@/lib/google";

function isConfigured(value: string | undefined): boolean {
  if (!value) return false;
  const v = value.trim();
  return v.length > 0 && !v.startsWith("your_") && !v.startsWith("replace_") && !v.startsWith("paste_");
}

export async function GET() {
  return NextResponse.json({
    geminiConfigured: isConfigured(process.env.GEMINI_API_KEY),
    elevenLabsConfigured:
      isConfigured(process.env.ELEVENLABS_API_KEY) && isConfigured(process.env.ELEVENLABS_VOICE_ID),
    googleConfigured: isGoogleOAuthConfigured(),
  });
}
