import { NextRequest, NextResponse } from "next/server";
import { generateYouTubeSuggestions } from "@/lib/gemini";
import {
  fetchMyYouTubeOverview,
  getValidGoogleSession,
  postYouTubeCommentReply,
  toGoogleAuthStatus,
} from "@/lib/google";
import type { MemoryItem } from "@/types/ultron";

export async function GET() {
  try {
    const session = await getValidGoogleSession();
    const status = toGoogleAuthStatus(session);
    if (!session || !status.connected) {
      return NextResponse.json({ error: "Google account not connected." }, { status: 401 });
    }
    if (!status.hasYoutubeRead) {
      return NextResponse.json({ error: "YouTube read scope not granted." }, { status: 403 });
    }

    const overview = await fetchMyYouTubeOverview(session.access_token);
    return NextResponse.json(overview);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to fetch YouTube data.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getValidGoogleSession();
    const status = toGoogleAuthStatus(session);
    if (!session || !status.connected) {
      return NextResponse.json({ error: "Google account not connected." }, { status: 401 });
    }

    const body = (await req.json()) as { memories?: MemoryItem[] };
    const overview = await fetchMyYouTubeOverview(session.access_token);
    const suggestions = await generateYouTubeSuggestions({
      channel: overview.channel,
      videos: overview.videos,
      comments: overview.comments,
      memories: body.memories || [],
    });

    return NextResponse.json({
      ...overview,
      ...suggestions,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to generate YouTube suggestions.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const session = await getValidGoogleSession();
    const status = toGoogleAuthStatus(session);
    if (!session || !status.connected) {
      return NextResponse.json({ error: "Google account not connected." }, { status: 401 });
    }
    if (!status.hasYoutubeWrite) {
      return NextResponse.json(
        {
          code: "INSUFFICIENT_SCOPE",
          error: "YouTube write access required before posting approved replies.",
        },
        { status: 403 }
      );
    }

    const body = (await req.json()) as { commentId?: string; text?: string; approved?: boolean };
    if (!body.approved) {
      return NextResponse.json(
        { error: "Explicit Boss approval is required before posting any comment reply." },
        { status: 400 }
      );
    }
    if (!body.commentId || !body.text?.trim()) {
      return NextResponse.json({ error: "commentId and reply text are required." }, { status: 400 });
    }

    const posted = await postYouTubeCommentReply(session.access_token, body.commentId, body.text.trim());
    return NextResponse.json({ posted });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to post YouTube comment reply.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
