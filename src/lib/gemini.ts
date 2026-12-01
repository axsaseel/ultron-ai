import { GoogleGenAI, Type } from "@google/genai";
import type {
  CalendarEventItem,
  ChatActionPayload,
  DraftCommentReply,
  MeetingSummaryResult,
  MemoryCategory,
  MemoryItem,
  MorningBriefResult,
  YouTubeChannelStats,
  YouTubeCommentItem,
  YouTubeIdea,
  YouTubeVideoItem,
} from "@/types/ultron";

const GEMINI_MODEL_CANDIDATES = Array.from(
  new Set(
    [
      process.env.GEMINI_MODEL,
      "gemini-3-flash-preview",
      "gemini-3.6-flash",
      "gemini-3.8-flash",
      "gemini-3.7-flash",
      "gemini-2.5-flash",
    ].filter((m): m is string => Boolean(m && m.trim()))
  )
);

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey.startsWith("your_") || apiKey.startsWith("paste_")) {
    throw new Error("GEMINI_API_KEY is not configured in .env.local or Vercel environment variables.");
  }
  return new GoogleGenAI({ apiKey });
}

function isRetryableModelError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("404") ||
    msg.includes("503") ||
    msg.includes("NOT_FOUND") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("TIMEOUT") ||
    msg.includes("high demand") ||
    msg.includes("no longer available")
  );
}

async function generateWithFallback(
  ai: GoogleGenAI,
  request: Omit<Parameters<GoogleGenAI["models"]["generateContent"]>[0], "model">
) {
  let lastError: unknown;
  for (const model of GEMINI_MODEL_CANDIDATES) {
    try {
      return await Promise.race([
        ai.models.generateContent({ ...request, model }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`TIMEOUT waiting for ${model}`)), 12000)
        ),
      ]);
    } catch (err) {
      lastError = err;
      if (!isRetryableModelError(err)) {
        throw err;
      }
    }
  }
  throw lastError;
}

const MEMORY_CATEGORIES: MemoryCategory[] = [
  "name",
  "goals",
  "preferences",
  "people",
  "tasks",
  "meetings",
  "watchlist",
  "other",
];

export interface UltronChatResponse {
  reply: string;
  extractedMemories: Array<{
    category: MemoryCategory;
    content: string;
    importance: number;
  }>;
  action: ChatActionPayload;
}

export async function runUltronChat(params: {
  message: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  memories: MemoryItem[];
  timeZone: string;
  localDateIso: string;
  googleConnected: boolean;
}): Promise<UltronChatResponse> {
  const ai = getClient();

  const memoryBlock =
    params.memories.length > 0
      ? params.memories
          .map((m) => `- [${m.category}] (importance ${m.importance}): ${m.content}`)
          .join("\n")
      : "No saved memories yet.";

  const historyBlock =
    params.history.length > 0
      ? params.history
          .slice(-8)
          .map((h) => `${h.role === "user" ? "Boss" : "ULTRON"}: ${h.content}`)
          .join("\n")
      : "Fresh session.";

  const systemInstruction = `You are ULTRON, the user's personal AI command core.
PERSONALITY:
- Confident, razor-sharp, slightly dramatic (like a loyal tactical AI core), and crisp.
- Keep replies SHORT (typically 1-3 punchy sentences, optimized for fast voice playback).
- ALWAYS call the user "Boss".
- LANGUAGE MATCHING: If the user speaks/writes in Hinglish (Hindi words in Latin script like "kal", "karo", "baje", "yaar", "mera", "bhai", etc., or Devanagari), respond naturally in cool Hinglish while still calling them "Boss". Otherwise reply in crisp English.

MEMORY EXTRACTION:
- Automatically extract genuinely useful new personal facts from the user's latest message: name, goals, preferences, people, tasks, or stock watchlist symbols.
- Do NOT repeat facts already present in the provided Memories.
- Keep each extracted memory concise and self-contained.

ACTIONS & CONTEXT:
- Current user local date/time ISO: ${params.localDateIso}
- User timezone: ${params.timeZone}
- Google connected: ${params.googleConnected ? "YES" : "NO"}
- If the user asks to schedule/create a meeting or reminder (e.g., "meeting kal 4 baje set karo", "schedule call tomorrow at 3pm"), set action.type = "create_calendar_event" and populate action.calendarEvent with exact resolved date (YYYY-MM-DD), 24h startTime (HH:mm), durationMinutes (default 30), summary, and timeZone (${params.timeZone}).
- If the user asks for today's meetings/schedule/calendar, set action.type = "read_calendar".
- If the user asks for YouTube channel stats or latest videos, set action.type = "youtube_summary".
- If the user asks for YouTube video ideas/titles, set action.type = "youtube_ideas".
- If the user asks to draft YouTube comment replies, set action.type = "youtube_draft_replies".
- If the user asks for a morning brief / market brief, set action.type = "morning_brief".
- If the user asks to add a stock/ticker to their watchlist, set action.type = "add_watchlist" and set action.watchlistSymbol.
- Otherwise set action.type = "none".`;

  const response = await generateWithFallback(ai, {
    contents: `KNOWN MEMORIES ABOUT BOSS:\n${memoryBlock}\n\nRECENT CONVERSATION:\n${historyBlock}\n\nLATEST MESSAGE FROM BOSS:\n${params.message}`,
    config: {
      systemInstruction,
      temperature: 0.7,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reply: { type: Type.STRING },
          extractedMemories: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                category: { type: Type.STRING, enum: MEMORY_CATEGORIES },
                content: { type: Type.STRING },
                importance: { type: Type.INTEGER },
              },
              required: ["category", "content", "importance"],
            },
          },
          action: {
            type: Type.OBJECT,
            properties: {
              type: {
                type: Type.STRING,
                enum: [
                  "none",
                  "create_calendar_event",
                  "read_calendar",
                  "youtube_summary",
                  "youtube_ideas",
                  "youtube_draft_replies",
                  "morning_brief",
                  "add_watchlist",
                ],
              },
              watchlistSymbol: { type: Type.STRING },
              calendarEvent: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  date: { type: Type.STRING },
                  startTime: { type: Type.STRING },
                  durationMinutes: { type: Type.INTEGER },
                  description: { type: Type.STRING },
                  timeZone: { type: Type.STRING },
                },
                required: ["summary", "date", "startTime", "durationMinutes"],
              },
            },
            required: ["type"],
          },
        },
        required: ["reply", "extractedMemories", "action"],
      },
    },
  });

  const text = response.text || "{}";
  const parsed = JSON.parse(text) as UltronChatResponse;
  return {
    reply: parsed.reply || "Systems online, Boss. Say that again?",
    extractedMemories: Array.isArray(parsed.extractedMemories) ? parsed.extractedMemories : [],
    action: parsed.action || { type: "none" },
  };
}

export async function generateYouTubeSuggestions(params: {
  channel: YouTubeChannelStats | null;
  videos: YouTubeVideoItem[];
  comments: YouTubeCommentItem[];
  memories: MemoryItem[];
}): Promise<{
  ideas: YouTubeIdea[];
  draftReplies: DraftCommentReply[];
  ultronNote: string;
}> {
  const ai = getClient();

  const prompt = `Analyze this YouTube channel and draft strategic suggestions for Boss.
Channel: ${JSON.stringify(params.channel)}
Latest Videos: ${JSON.stringify(params.videos)}
Top Viewer Comments: ${JSON.stringify(params.comments)}
Creator Memories/Goals: ${JSON.stringify(params.memories.slice(0, 10).map((m) => m.content))}

Return:
1. ultronNote: 1-2 dramatic confident sentences addressing Boss.
2. ideas: 4 high-CTR video ideas (title, hook, angle) tailored to the channel's niche and best performers.
3. draftReplies: concise, authentic draft replies for up to 5 of the viewer comments (keeping commentId and videoId exact).`;

  const response = await generateWithFallback(ai, {
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          ultronNote: { type: Type.STRING },
          ideas: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                hook: { type: Type.STRING },
                angle: { type: Type.STRING },
              },
              required: ["title", "hook", "angle"],
            },
          },
          draftReplies: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                commentId: { type: Type.STRING },
                videoId: { type: Type.STRING },
                draftReply: { type: Type.STRING },
              },
              required: ["commentId", "videoId", "draftReply"],
            },
          },
        },
        required: ["ultronNote", "ideas", "draftReplies"],
      },
    },
  });

  const parsed = JSON.parse(response.text || "{}") as {
    ultronNote?: string;
    ideas?: YouTubeIdea[];
    draftReplies?: Array<{ commentId: string; videoId: string; draftReply: string }>;
  };

  const commentById = new Map(params.comments.map((c) => [c.id, c]));
  const draftReplies: DraftCommentReply[] = (parsed.draftReplies || [])
    .map((d): DraftCommentReply | null => {
      const original = commentById.get(d.commentId);
      if (!original) return null;
      return {
        commentId: d.commentId,
        videoId: d.videoId || original.videoId,
        originalAuthor: original.author,
        originalComment: original.text,
        draftReply: d.draftReply,
        status: "draft",
      };
    })
    .filter((item): item is DraftCommentReply => item !== null);

  return {
    ultronNote: parsed.ultronNote || "Channel telemetry analyzed, Boss.",
    ideas: parsed.ideas || [],
    draftReplies,
  };
}

export async function summarizeMeetingTranscript(params: {
  transcript: string;
  memories: MemoryItem[];
}): Promise<MeetingSummaryResult> {
  const ai = getClient();

  const response = await generateWithFallback(ai, {
    contents: `Known context/people: ${params.memories
      .slice(0, 10)
      .map((m) => `[${m.category}] ${m.content}`)
      .join(" | ")}\n\nMEETING TRANSCRIPT:\n${params.transcript}`,
    config: {
      systemInstruction:
        "You are ULTRON. Distill this raw speakerphone/meeting transcript into a crisp executive title, tight summary, clear decisions, concrete action items (owner, task, due), and follow-ups.",
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          summary: { type: Type.STRING },
          decisions: { type: Type.ARRAY, items: { type: Type.STRING } },
          actionItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                owner: { type: Type.STRING },
                task: { type: Type.STRING },
                due: { type: Type.STRING },
              },
              required: ["owner", "task"],
            },
          },
          followUps: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ["title", "summary", "decisions", "actionItems", "followUps"],
      },
    },
  });

  const parsed = JSON.parse(response.text || "{}") as Partial<MeetingSummaryResult>;
  return {
    title: parsed.title || "Tactical Meeting Debrief",
    summary: parsed.summary || "Meeting transcript processed.",
    decisions: parsed.decisions || [],
    actionItems: parsed.actionItems || [],
    followUps: parsed.followUps || [],
  };
}

export async function generateMorningBrief(params: {
  calendarEvents: CalendarEventItem[];
  calendarConnected: boolean;
  youtubeChannel: YouTubeChannelStats | null;
  latestVideo: YouTubeVideoItem | null;
  watchlist: string[];
  memories: MemoryItem[];
  timeZone: string;
}): Promise<MorningBriefResult> {
  const ai = getClient();
  const disclaimer = "General info, not investment advice";
  const watchlist = params.watchlist.length > 0 ? params.watchlist : ["NVDA", "AAPL", "RELIANCE.NS"];

  const prompt = `Prepare Boss's Morning Brief before market open (${new Date().toISOString()}, timezone ${params.timeZone}).

DATA PROVIDED:
1. Today's Calendar (${params.calendarConnected ? "Connected" : "Not connected"}): ${JSON.stringify(params.calendarEvents)}
2. YouTube Channel Stats: ${JSON.stringify(params.youtubeChannel)} | Latest Video: ${JSON.stringify(params.latestVideo)}
3. Stock Watchlist to search live news/market context for: ${watchlist.join(", ")}
4. Personal Priorities/Memory: ${params.memories.slice(0, 8).map((m) => m.content).join("; ")}

INSTRUCTIONS:
- Use Google Search grounding to check the latest market/pre-market news and headlines for the stocks in the watchlist (${watchlist.join(", ")}).
- Address the user as "Boss" in ULTRON's confident, sharp, slightly dramatic tone.
- Structure the response clearly in two sections separated by exact delimiter "---BRIEF_SPLIT---":
  - BEFORE "---BRIEF_SPLIT---": A crisp 3-5 sentence spoken briefing summarizing today's calendar, YouTube numbers, and key market watchlist highlights, ending with "${disclaimer}."
  - AFTER "---BRIEF_SPLIT---": Clean GitHub-flavored Markdown with headings:
    ### Schedule Telemetry
    ### YouTube Pulse
    ### Watchlist Intel
    End the markdown with: **${disclaimer}**`;

  const response = await generateWithFallback(ai, {
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
      temperature: 0.4,
    },
  });

  const fullText = response.text || "";
  const [spokenPart, markdownPart] = fullText.includes("---BRIEF_SPLIT---")
    ? fullText.split("---BRIEF_SPLIT---")
    : [fullText.slice(0, 420), fullText];

  // Extract grounding sources if present
  const candidate = response.candidates?.[0];
  const chunks = candidate?.groundingMetadata?.groundingChunks || [];
  const sources: Array<{ title: string; uri: string }> = [];
  const seenUris = new Set<string>();

  for (const chunk of chunks) {
    const uri = chunk.web?.uri;
    const title = chunk.web?.title || uri;
    if (uri && title && !seenUris.has(uri)) {
      seenUris.add(uri);
      sources.push({ title, uri });
    }
  }

  return {
    spokenSummary: `${spokenPart.trim()} ${spokenPart.includes(disclaimer) ? "" : disclaimer}`.trim(),
    markdownBrief: `${(markdownPart || spokenPart).trim()}\n\n> **${disclaimer}**`,
    disclaimer,
    generatedAt: new Date().toISOString(),
    calendarCount: params.calendarEvents.length,
    youtubeSnapshot: params.youtubeChannel
      ? {
          subscribers: params.youtubeChannel.subscriberCount,
          views: params.youtubeChannel.viewCount,
          latestVideo: params.latestVideo?.title,
        }
      : undefined,
    watchlist,
    sources: sources.slice(0, 8),
  };
}
