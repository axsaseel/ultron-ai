import { cookies } from "next/headers";
import { decryptJson, encryptJson } from "@/lib/crypto";
import type {
  CalendarEventItem,
  GoogleAuthStatus,
  YouTubeChannelStats,
  YouTubeCommentItem,
  YouTubeVideoItem,
} from "@/types/ultron";

export const GOOGLE_SESSION_COOKIE = "ultron_google_session";
export const GOOGLE_STATE_COOKIE = "ultron_oauth_state";

export const GOOGLE_READONLY_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/calendar.readonly",
];

export const GOOGLE_WRITE_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/youtube.force-ssl",
  "https://www.googleapis.com/auth/gmail.send",
];

export interface StoredGoogleSession {
  access_token: string;
  refresh_token?: string;
  expiry_date: number; // epoch ms
  scopes: string[];
  email?: string;
  name?: string;
  picture?: string;
}

function hasRealEnv(value: string | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  return (
    trimmed.length > 0 &&
    !trimmed.startsWith("your_") &&
    !trimmed.startsWith("replace_") &&
    !trimmed.startsWith("paste_")
  );
}

export function isGoogleOAuthConfigured(): boolean {
  return hasRealEnv(process.env.GOOGLE_CLIENT_ID) && hasRealEnv(process.env.GOOGLE_CLIENT_SECRET);
}

export function resolveGoogleRedirectUri(requestUrl: string): string {
  if (process.env.GOOGLE_REDIRECT_URI) {
    return process.env.GOOGLE_REDIRECT_URI;
  }
  const parsed = new URL(requestUrl);
  return `${parsed.origin}/api/auth/google/callback`;
}

export function buildSessionCookieOptions(maxAgeSeconds = 60 * 60 * 24 * 30) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export async function readGoogleSession(): Promise<StoredGoogleSession | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(GOOGLE_SESSION_COOKIE)?.value;
  if (!raw) return null;
  return decryptJson<StoredGoogleSession>(raw);
}

export async function writeGoogleSession(session: StoredGoogleSession): Promise<void> {
  const cookieStore = await cookies();
  const encrypted = encryptJson(session);
  cookieStore.set(GOOGLE_SESSION_COOKIE, encrypted, buildSessionCookieOptions());
}

export async function clearGoogleSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(GOOGLE_SESSION_COOKIE);
}

export async function getValidGoogleSession(): Promise<StoredGoogleSession | null> {
  const session = await readGoogleSession();
  if (!session) return null;

  // Refresh 60s before expiry if we have a refresh token
  if (Date.now() < session.expiry_date - 60_000) {
    return session;
  }

  if (!session.refresh_token || !isGoogleOAuthConfigured()) {
    return null;
  }

  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    client_secret: process.env.GOOGLE_CLIENT_SECRET!,
    refresh_token: session.refresh_token,
    grant_type: "refresh_token",
  });

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });

  if (!res.ok) {
    return null;
  }

  const refreshed = (await res.json()) as {
    access_token: string;
    expires_in: number;
    scope?: string;
    refresh_token?: string;
  };

  const updated: StoredGoogleSession = {
    ...session,
    access_token: refreshed.access_token,
    refresh_token: refreshed.refresh_token || session.refresh_token,
    expiry_date: Date.now() + (refreshed.expires_in || 3600) * 1000,
    scopes: refreshed.scope ? refreshed.scope.split(" ") : session.scopes,
  };

  await writeGoogleSession(updated);
  return updated;
}

export function toGoogleAuthStatus(session: StoredGoogleSession | null): GoogleAuthStatus {
  const scopes = session?.scopes || [];
  return {
    configured: isGoogleOAuthConfigured(),
    connected: Boolean(session?.access_token),
    email: session?.email,
    name: session?.name,
    picture: session?.picture,
    scopes,
    hasCalendarRead:
      scopes.includes("https://www.googleapis.com/auth/calendar.readonly") ||
      scopes.includes("https://www.googleapis.com/auth/calendar.events") ||
      scopes.includes("https://www.googleapis.com/auth/calendar"),
    hasCalendarWrite:
      scopes.includes("https://www.googleapis.com/auth/calendar.events") ||
      scopes.includes("https://www.googleapis.com/auth/calendar"),
    hasYoutubeRead:
      scopes.includes("https://www.googleapis.com/auth/youtube.readonly") ||
      scopes.includes("https://www.googleapis.com/auth/youtube.force-ssl"),
    hasYoutubeWrite: scopes.includes("https://www.googleapis.com/auth/youtube.force-ssl"),
  };
}

function getDayBoundsInTimezone(timeZone: string): { timeMin: string; timeMax: string } {
  const now = new Date();
  // Format YYYY-MM-DD in target timezone
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value || String(now.getUTCFullYear());
  const month = parts.find((p) => p.type === "month")?.value || String(now.getUTCMonth() + 1).padStart(2, "0");
  const day = parts.find((p) => p.type === "day")?.value || String(now.getUTCDate()).padStart(2, "0");

  // Compute approximate offset between UTC and target timeZone
  const tzDate = new Date(now.toLocaleString("en-US", { timeZone }));
  const utcDate = new Date(now.toLocaleString("en-US", { timeZone: "UTC" }));
  const offsetMs = tzDate.getTime() - utcDate.getTime();

  const startUtcMs = Date.UTC(Number(year), Number(month) - 1, Number(day), 0, 0, 0) - offsetMs;
  const endUtcMs = startUtcMs + 24 * 60 * 60 * 1000 - 1;

  return {
    timeMin: new Date(startUtcMs).toISOString(),
    timeMax: new Date(endUtcMs).toISOString(),
  };
}

export async function fetchTodayCalendarEvents(
  accessToken: string,
  timeZone = "UTC"
): Promise<CalendarEventItem[]> {
  const { timeMin, timeMax } = getDayBoundsInTimezone(timeZone);
  const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
  url.searchParams.set("timeMin", timeMin);
  url.searchParams.set("timeMax", timeMax);
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("maxResults", "20");

  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Calendar API error (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      summary?: string;
      location?: string;
      htmlLink?: string;
      attendees?: Array<unknown>;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
    }>;
  };

  return (data.items || []).map((item) => ({
    id: item.id,
    summary: item.summary || "(Untitled Event)",
    start: item.start?.dateTime || item.start?.date || "",
    end: item.end?.dateTime || item.end?.date || "",
    location: item.location,
    htmlLink: item.htmlLink,
    attendeesCount: item.attendees?.length || 0,
  }));
}

export async function createGoogleCalendarEvent(
  accessToken: string,
  input: {
    summary: string;
    date: string; // YYYY-MM-DD
    startTime: string; // HH:mm
    durationMinutes: number;
    timeZone: string;
    description?: string;
  }
): Promise<CalendarEventItem> {
  const [hourStr, minStr] = input.startTime.split(":");
  const startHour = Number(hourStr || "9");
  const startMin = Number(minStr || "0");
  const totalStartMins = startHour * 60 + startMin;
  const totalEndMins = totalStartMins + Math.max(15, input.durationMinutes || 30);

  const endDayOffset = Math.floor(totalEndMins / 1440);
  const endHour = Math.floor((totalEndMins % 1440) / 60);
  const endMin = totalEndMins % 60;

  let endDate = input.date;
  if (endDayOffset > 0) {
    const d = new Date(`${input.date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + endDayOffset);
    endDate = d.toISOString().slice(0, 10);
  }

  const startDateTime = `${input.date}T${String(startHour).padStart(2, "0")}:${String(startMin).padStart(2, "0")}:00`;
  const endDateTime = `${endDate}T${String(endHour).padStart(2, "0")}:${String(endMin).padStart(2, "0")}:00`;

  const res = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      summary: input.summary,
      description: input.description || "Scheduled via ULTRON Voice Assistant",
      start: { dateTime: startDateTime, timeZone: input.timeZone },
      end: { dateTime: endDateTime, timeZone: input.timeZone },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Calendar create error (${res.status}): ${errText}`);
  }

  const created = (await res.json()) as {
    id: string;
    summary?: string;
    htmlLink?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
  };

  return {
    id: created.id,
    summary: created.summary || input.summary,
    start: created.start?.dateTime || startDateTime,
    end: created.end?.dateTime || endDateTime,
    htmlLink: created.htmlLink,
  };
}

export async function fetchMyYouTubeOverview(accessToken: string): Promise<{
  channel: YouTubeChannelStats | null;
  videos: YouTubeVideoItem[];
  comments: YouTubeCommentItem[];
}> {
  const channelRes = await fetch(
    "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&mine=true",
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (!channelRes.ok) {
    const errText = await channelRes.text();
    throw new Error(`YouTube channel error (${channelRes.status}): ${errText}`);
  }

  const channelData = (await channelRes.json()) as {
    items?: Array<{
      id: string;
      snippet?: {
        title?: string;
        customUrl?: string;
        thumbnails?: { default?: { url?: string }; medium?: { url?: string } };
      };
      statistics?: {
        subscriberCount?: string;
        viewCount?: string;
        videoCount?: string;
      };
      contentDetails?: {
        relatedPlaylists?: { uploads?: string };
      };
    }>;
  };

  const ch = channelData.items?.[0];
  if (!ch) {
    return { channel: null, videos: [], comments: [] };
  }

  const channel: YouTubeChannelStats = {
    id: ch.id,
    title: ch.snippet?.title || "My Channel",
    handle: ch.snippet?.customUrl,
    thumbnail: ch.snippet?.thumbnails?.medium?.url || ch.snippet?.thumbnails?.default?.url,
    subscriberCount: ch.statistics?.subscriberCount || "0",
    viewCount: ch.statistics?.viewCount || "0",
    videoCount: ch.statistics?.videoCount || "0",
  };

  const uploadsId = ch.contentDetails?.relatedPlaylists?.uploads;
  if (!uploadsId) {
    return { channel, videos: [], comments: [] };
  }

  const playlistRes = await fetch(
    `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&playlistId=${encodeURIComponent(uploadsId)}&maxResults=6`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (!playlistRes.ok) {
    return { channel, videos: [], comments: [] };
  }

  const playlistData = (await playlistRes.json()) as {
    items?: Array<{ contentDetails?: { videoId?: string } }>;
  };
  const videoIds = (playlistData.items || [])
    .map((item) => item.contentDetails?.videoId)
    .filter((id): id is string => Boolean(id));

  if (videoIds.length === 0) {
    return { channel, videos: [], comments: [] };
  }

  const videosRes = await fetch(
    `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${encodeURIComponent(videoIds.join(","))}`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  const videosData = videosRes.ok
    ? ((await videosRes.json()) as {
        items?: Array<{
          id: string;
          snippet?: {
            title?: string;
            publishedAt?: string;
            thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
          };
          statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
        }>;
      })
    : { items: [] };

  const videos: YouTubeVideoItem[] = (videosData.items || []).map((v) => ({
    id: v.id,
    title: v.snippet?.title || "Untitled Video",
    publishedAt: v.snippet?.publishedAt || "",
    thumbnail: v.snippet?.thumbnails?.medium?.url || v.snippet?.thumbnails?.default?.url,
    viewCount: v.statistics?.viewCount || "0",
    likeCount: v.statistics?.likeCount || "0",
    commentCount: v.statistics?.commentCount || "0",
  }));

  // Pull top comments across the top 3 latest videos
  const comments: YouTubeCommentItem[] = [];
  await Promise.all(
    videos.slice(0, 3).map(async (video) => {
      try {
        const cRes = await fetch(
          `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&videoId=${encodeURIComponent(video.id)}&order=relevance&maxResults=4&textFormat=plainText`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (!cRes.ok) return;
        const cData = (await cRes.json()) as {
          items?: Array<{
            id: string;
            snippet?: {
              topLevelComment?: {
                id: string;
                snippet?: {
                  authorDisplayName?: string;
                  authorProfileImageUrl?: string;
                  textDisplay?: string;
                  likeCount?: number;
                  publishedAt?: string;
                };
              };
            };
          }>;
        };

        for (const thread of cData.items || []) {
          const top = thread.snippet?.topLevelComment;
          if (!top?.snippet?.textDisplay) continue;
          comments.push({
            id: top.id,
            videoId: video.id,
            videoTitle: video.title,
            author: top.snippet.authorDisplayName || "Viewer",
            authorAvatar: top.snippet.authorProfileImageUrl,
            text: top.snippet.textDisplay,
            likeCount: top.snippet.likeCount || 0,
            publishedAt: top.snippet.publishedAt || "",
          });
        }
      } catch {
        // Ignore individual video comment failures (e.g. comments disabled)
      }
    })
  );

  comments.sort((a, b) => b.likeCount - a.likeCount);

  return { channel, videos, comments: comments.slice(0, 10) };
}

export async function postYouTubeCommentReply(
  accessToken: string,
  parentCommentId: string,
  text: string
): Promise<{ id: string }> {
  const res = await fetch("https://www.googleapis.com/youtube/v3/comments?part=snippet", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      snippet: {
        parentId: parentCommentId,
        textOriginal: text,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`YouTube reply error (${res.status}): ${errText}`);
  }

  const data = (await res.json()) as { id: string };
  return { id: data.id };
}
