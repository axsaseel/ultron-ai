import { NextRequest, NextResponse } from "next/server";
import { summarizeMeetingTranscript } from "@/lib/gemini";
import type { MemoryItem } from "@/types/ultron";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      transcript?: string;
      memories?: MemoryItem[];
    };
    const transcript = (body.transcript || "").trim();
    if (!transcript) {
      return NextResponse.json({ error: "Meeting transcript is empty." }, { status: 400 });
    }

    const summary = await summarizeMeetingTranscript({
      transcript,
      memories: body.memories || [],
    });

    return NextResponse.json(summary);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to summarize meeting transcript.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
