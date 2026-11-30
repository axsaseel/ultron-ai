import { NextRequest, NextResponse } from "next/server";
import { generateMorningBrief } from "@/lib/gemini";
import {
  fetchMyYouTubeOverview,
  fetchTodayCalendarEvents,
  getValidGoogleSession,
  toGoogleAuthStatus,
} from "@/lib/google";
import type { CalendarEventItem, MemoryItem, YouTubeChannelStats, YouTubeVideoItem } from "@/types/ultron";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      watchlist?: string[];
      memories?: MemoryItem[];
      timeZone?: string;
    };

    const timeZone = body.timeZone || "UTC";
    const session = await getValidGoogleSession();
    const status = toGoogleAuthStatus(session);

    let calendarEvents: CalendarEventItem[] = [];
    let youtubeChannel: YouTubeChannelStats | null = null;
    let latestVideo: YouTubeVideoItem | null = null;

    if (session && status.connected) {
      const [calResult, ytResult] = await Promise.allSettled([
        status.hasCalendarRead ? fetchTodayCalendarEvents(session.access_token, timeZone) : Promise.resolve([]),
        status.hasYoutubeRead ? fetchMyYouTubeOverview(session.access_token) : Promise.resolve(null),
      ]);

      if (calResult.status === "fulfilled") {
        calendarEvents = calResult.value;
      }
      if (ytResult.status === "fulfilled" && ytResult.value) {
        youtubeChannel = ytResult.value.channel;
        latestVideo = ytResult.value.videos[0] || null;
      }
    }

    const brief = await generateMorningBrief({
      calendarEvents,
      calendarConnected: Boolean(session && status.hasCalendarRead),
      youtubeChannel,
      latestVideo,
      watchlist: body.watchlist || [],
      memories: body.memories || [],
      timeZone,
    });

    return NextResponse.json(brief);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to generate Morning Brief.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
