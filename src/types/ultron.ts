export type MemoryCategory =
  | "name"
  | "goals"
  | "preferences"
  | "people"
  | "tasks"
  | "meetings"
  | "watchlist"
  | "other";

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  content: string;
  source?: "auto" | "manual" | "meeting";
  importance: number; // 1..5
  createdAt: string;
  updatedAt: string;
}

export type UltronState = "idle" | "wake_armed" | "listening" | "thinking" | "speaking" | "meeting";

export interface ChatActionPayload {
  type:
    | "none"
    | "create_calendar_event"
    | "read_calendar"
    | "youtube_summary"
    | "youtube_ideas"
    | "youtube_draft_replies"
    | "morning_brief"
    | "add_watchlist";
  calendarEvent?: {
    summary: string;
    date: string; // YYYY-MM-DD
    startTime: string; // HH:mm (24h)
    durationMinutes: number;
    description?: string;
    timeZone?: string;
  };
  watchlistSymbol?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  memoriesSaved?: Array<{ category: MemoryCategory; content: string }>;
  action?: ChatActionPayload;
  actionResult?: {
    status: "pending" | "success" | "needs_write_scope" | "needs_auth" | "error";
    title: string;
    detail?: string;
    link?: string;
  };
  isBrief?: boolean;
  disclaimer?: string;
  sources?: Array<{ title: string; uri: string }>;
}

export interface GoogleAuthStatus {
  configured: boolean;
  connected: boolean;
  email?: string;
  name?: string;
  picture?: string;
  scopes: string[];
  hasCalendarRead: boolean;
  hasCalendarWrite: boolean;
  hasYoutubeRead: boolean;
  hasYoutubeWrite: boolean;
}

export interface CalendarEventItem {
  id: string;
  summary: string;
  start: string;
  end: string;
  location?: string;
  htmlLink?: string;
  attendeesCount?: number;
}

export interface YouTubeChannelStats {
  id: string;
  title: string;
  handle?: string;
  thumbnail?: string;
  subscriberCount: string;
  viewCount: string;
  videoCount: string;
}

export interface YouTubeVideoItem {
  id: string;
  title: string;
  publishedAt: string;
  thumbnail?: string;
  viewCount: string;
  likeCount: string;
  commentCount: string;
}

export interface YouTubeCommentItem {
  id: string;
  videoId: string;
  videoTitle?: string;
  author: string;
  authorAvatar?: string;
  text: string;
  likeCount: number;
  publishedAt: string;
}

export interface YouTubeIdea {
  title: string;
  hook: string;
  angle: string;
}

export interface DraftCommentReply {
  commentId: string;
  videoId: string;
  originalAuthor: string;
  originalComment: string;
  draftReply: string;
  status: "draft" | "posting" | "posted" | "error";
  error?: string;
}

export interface MeetingSummaryResult {
  title: string;
  summary: string;
  decisions: string[];
  actionItems: Array<{ owner: string; task: string; due?: string }>;
  followUps: string[];
}

export interface MorningBriefResult {
  spokenSummary: string;
  markdownBrief: string;
  disclaimer: string;
  generatedAt: string;
  calendarCount: number;
  youtubeSnapshot?: {
    subscribers: string;
    views: string;
    latestVideo?: string;
  };
  watchlist: string[];
  sources: Array<{ title: string; uri: string }>;
}
