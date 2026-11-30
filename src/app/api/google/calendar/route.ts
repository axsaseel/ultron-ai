import { NextRequest, NextResponse } from "next/server";
import {
  createGoogleCalendarEvent,
  fetchTodayCalendarEvents,
  getValidGoogleSession,
  toGoogleAuthStatus,
} from "@/lib/google";

export async function GET(req: NextRequest) {
  try {
    const session = await getValidGoogleSession();
    const status = toGoogleAuthStatus(session);
    if (!session || !status.connected) {
      return NextResponse.json({ error: "Google account not connected." }, { status: 401 });
    }
    if (!status.hasCalendarRead) {
      return NextResponse.json({ error: "Calendar read scope not granted." }, { status: 403 });
    }

    const timeZone = req.nextUrl.searchParams.get("timeZone") || "UTC";
    const events = await fetchTodayCalendarEvents(session.access_token, timeZone);
    return NextResponse.json({ events });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to fetch calendar events.";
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
    if (!status.hasCalendarWrite) {
      return NextResponse.json(
        {
          code: "INSUFFICIENT_SCOPE",
          error: "Calendar write access required. Authorize write scopes first.",
        },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      summary?: string;
      date?: string;
      startTime?: string;
      durationMinutes?: number;
      timeZone?: string;
      description?: string;
    };

    if (!body.summary || !body.date || !body.startTime) {
      return NextResponse.json(
        { error: "summary, date, and startTime are required." },
        { status: 400 }
      );
    }

    const created = await createGoogleCalendarEvent(session.access_token, {
      summary: body.summary,
      date: body.date,
      startTime: body.startTime,
      durationMinutes: body.durationMinutes || 30,
      timeZone: body.timeZone || "UTC",
      description: body.description,
    });

    return NextResponse.json({ event: created });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to create calendar event.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
