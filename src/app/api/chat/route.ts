import { NextRequest, NextResponse } from "next/server";
import { generateYouTubeSuggestions, runUltronChat } from "@/lib/gemini";
import {
  createGoogleCalendarEvent,
  fetchMyYouTubeOverview,
  fetchTodayCalendarEvents,
  getValidGoogleSession,
  toGoogleAuthStatus,
} from "@/lib/google";
import type { ChatMessage, MemoryItem } from "@/types/ultron";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      message?: string;
      history?: Array<{ role: "user" | "assistant"; content: string }>;
      memories?: MemoryItem[];
      timeZone?: string;
      localDateIso?: string;
    };

    const message = (body.message || "").trim();
    if (!message) {
      return NextResponse.json({ error: "Message is required." }, { status: 400 });
    }

    const timeZone = body.timeZone || "UTC";
    const localDateIso = body.localDateIso || new Date().toISOString();
    const session = await getValidGoogleSession();
    const authStatus = toGoogleAuthStatus(session);

    const result = await runUltronChat({
      message,
      history: body.history || [],
      memories: body.memories || [],
      timeZone,
      localDateIso,
      googleConnected: authStatus.connected,
    });

    let actionResult: ChatMessage["actionResult"] | undefined;

    if (result.action.type === "create_calendar_event" && result.action.calendarEvent) {
      const ev = result.action.calendarEvent;
      if (!authStatus.connected || !session) {
        actionResult = {
          status: "needs_auth",
          title: `Schedule "${ev.summary}" on ${ev.date} at ${ev.startTime}`,
          detail: "Connect Google first (read-only initially, then approve Calendar write access).",
        };
      } else if (!authStatus.hasCalendarWrite) {
        actionResult = {
          status: "needs_write_scope",
          title: `Ready to schedule "${ev.summary}" on ${ev.date} at ${ev.startTime}`,
          detail: "Grant Calendar write scope to commit this event to Google Calendar.",
        };
      } else {
        try {
          const created = await createGoogleCalendarEvent(session.access_token, {
            summary: ev.summary,
            date: ev.date,
            startTime: ev.startTime,
            durationMinutes: ev.durationMinutes || 30,
            timeZone: ev.timeZone || timeZone,
            description: ev.description,
          });
          actionResult = {
            status: "success",
            title: `Calendar event locked: ${created.summary}`,
            detail: `${ev.date} at ${ev.startTime} (${ev.durationMinutes || 30}m)`,
            link: created.htmlLink,
          };
        } catch (err) {
          actionResult = {
            status: "error",
            title: "Calendar event creation failed",
            detail: err instanceof Error ? err.message : "Unknown Calendar API error",
          };
        }
      }
    } else if (result.action.type === "read_calendar") {
      if (!authStatus.connected || !session) {
        actionResult = {
          status: "needs_auth",
          title: "Google Calendar not connected",
          detail: "Connect Google (read-only) to read today's schedule.",
        };
      } else {
        try {
          const events = await fetchTodayCalendarEvents(session.access_token, timeZone);
          const list =
            events.length > 0
              ? events
                  .map((e) => {
                    const start = e.start.includes("T") ? e.start.slice(11, 16) : "All day";
                    return `${start} — ${e.summary}`;
                  })
                  .join(" | ")
              : "No meetings on today's calendar.";
          actionResult = {
            status: "success",
            title: `Today's Calendar (${events.length} events)`,
            detail: list,
          };
          if (events.length > 0) {
            result.reply = `${result.reply} Today: ${events
              .slice(0, 4)
              .map((e) => `${e.summary} at ${e.start.includes("T") ? e.start.slice(11, 16) : "all day"}`)
              .join(", ")}.`;
          } else {
            result.reply = `Your schedule is completely clear today, Boss.`;
          }
        } catch (err) {
          actionResult = {
            status: "error",
            title: "Failed to read Google Calendar",
            detail: err instanceof Error ? err.message : "Unknown error",
          };
        }
      }
    } else if (
      result.action.type === "youtube_summary" ||
      result.action.type === "youtube_ideas" ||
      result.action.type === "youtube_draft_replies"
    ) {
      if (!authStatus.connected || !session) {
        actionResult = {
          status: "needs_auth",
          title: "YouTube not linked yet",
          detail: "Connect Google (read-only) to access your YouTube stats, ideas, and comments.",
        };
      } else {
        try {
          const overview = await fetchMyYouTubeOverview(session.access_token);
          if (!overview.channel) {
            actionResult = {
              status: "error",
              title: "No YouTube channel found",
              detail: "This Google account does not have an active YouTube channel.",
            };
          } else if (result.action.type === "youtube_summary") {
            const latest = overview.videos[0];
            actionResult = {
              status: "success",
              title: `${overview.channel.title} — ${Number(overview.channel.subscriberCount).toLocaleString()} subs`,
              detail: `Total views: ${Number(overview.channel.viewCount).toLocaleString()}${
                latest ? ` · Latest: "${latest.title}" (${Number(latest.viewCount).toLocaleString()} views)` : ""
              }`,
            };
            result.reply = `Your channel ${overview.channel.title} is at ${Number(
              overview.channel.subscriberCount
            ).toLocaleString()} subscribers and ${Number(overview.channel.viewCount).toLocaleString()} total views, Boss.${
              latest ? ` Latest upload "${latest.title}" has ${Number(latest.viewCount).toLocaleString()} views.` : ""
            }`;
          } else {
            const suggestions = await generateYouTubeSuggestions({
              channel: overview.channel,
              videos: overview.videos,
              comments: overview.comments,
              memories: body.memories || [],
            });
            if (result.action.type === "youtube_ideas") {
              const topIdeas = suggestions.ideas.slice(0, 3).map((i) => i.title).join(" | ");
              actionResult = {
                status: "success",
                title: "YouTube Video Ideas Generated",
                detail: topIdeas || "Open Google Hub to review full video ideas.",
                link: "/google",
              };
              result.reply = `${suggestions.ultronNote} Top titles: ${suggestions.ideas
                .slice(0, 2)
                .map((i) => i.title)
                .join(", ")}. Check Google Hub for hooks, Boss.`;
            } else {
              actionResult = {
                status: "success",
                title: `${suggestions.draftReplies.length} Comment Replies Drafted`,
                detail: "Nothing posted yet — open Google Hub to review and approve before posting.",
                link: "/google",
              };
              result.reply = `I drafted ${suggestions.draftReplies.length} comment replies for your top viewer comments, Boss. Nothing will be posted until you approve them in Google Hub.`;
            }
          }
        } catch (err) {
          actionResult = {
            status: "error",
            title: "YouTube API request failed",
            detail: err instanceof Error ? err.message : "Unknown YouTube error",
          };
        }
      }
    }

    return NextResponse.json({
      reply: result.reply,
      extractedMemories: result.extractedMemories,
      action: result.action,
      actionResult,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to process Ultron brain request.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
