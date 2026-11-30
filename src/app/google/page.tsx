"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Calendar,
  CheckCircle2,
  ExternalLink,
  Lightbulb,
  LogOut,
  MessageSquare,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Youtube,
} from "lucide-react";
import { loadMemories } from "@/lib/memoryStore";
import type {
  CalendarEventItem,
  DraftCommentReply,
  GoogleAuthStatus,
  YouTubeChannelStats,
  YouTubeCommentItem,
  YouTubeIdea,
  YouTubeVideoItem,
} from "@/types/ultron";

export default function GoogleHubPage() {
  const [status, setStatus] = useState<GoogleAuthStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Calendar state
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [loadingCal, setLoadingCal] = useState(false);
  const [evSummary, setEvSummary] = useState("");
  const [evDate, setEvDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [evTime, setEvTime] = useState("16:00");
  const [evDuration, setEvDuration] = useState(30);
  const [creatingEv, setCreatingEv] = useState(false);

  // YouTube state
  const [channel, setChannel] = useState<YouTubeChannelStats | null>(null);
  const [videos, setVideos] = useState<YouTubeVideoItem[]>([]);
  const [comments, setComments] = useState<YouTubeCommentItem[]>([]);
  const [ideas, setIdeas] = useState<YouTubeIdea[]>([]);
  const [draftReplies, setDraftReplies] = useState<DraftCommentReply[]>([]);
  const [ultronNote, setUltronNote] = useState<string | null>(null);
  const [loadingYt, setLoadingYt] = useState(false);
  const [analyzingYt, setAnalyzingYt] = useState(false);

  const loadData = useCallback(async (auth: GoogleAuthStatus) => {
    if (!auth.connected) return;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

    if (auth.hasCalendarRead) {
      setLoadingCal(true);
      fetch(`/api/google/calendar?timeZone=${encodeURIComponent(tz)}`)
        .then((r) => r.json())
        .then((d) => {
          if (d.events) setEvents(d.events);
        })
        .catch(() => undefined)
        .finally(() => setLoadingCal(false));
    }

    if (auth.hasYoutubeRead) {
      setLoadingYt(true);
      fetch("/api/google/youtube")
        .then((r) => r.json())
        .then((d) => {
          if (d.channel !== undefined) setChannel(d.channel);
          if (d.videos) setVideos(d.videos);
          if (d.comments) setComments(d.comments);
        })
        .catch(() => undefined)
        .finally(() => setLoadingYt(false));
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch("/api/auth/google/status");
      const data = (await res.json()) as GoogleAuthStatus;
      setStatus(data);
      await loadData(data);
    } catch {
      setError("Failed to verify Google OAuth status.");
    } finally {
      setLoadingStatus(false);
    }
  }, [loadData]);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  const handleDisconnect = async () => {
    await fetch("/api/auth/google/status", { method: "DELETE" });
    setEvents([]);
    setChannel(null);
    setVideos([]);
    setComments([]);
    setIdeas([]);
    setDraftReplies([]);
    await refreshStatus();
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evSummary.trim()) return;
    setCreatingEv(true);
    setError(null);
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
      const res = await fetch("/api/google/calendar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          summary: evSummary.trim(),
          date: evDate,
          startTime: evTime,
          durationMinutes: evDuration,
          timeZone,
        }),
      });
      const data = (await res.json()) as { event?: CalendarEventItem; error?: string };
      if (!res.ok) throw new Error(data.error || "Could not create event.");
      setEvSummary("");
      await refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create event.");
    } finally {
      setCreatingEv(false);
    }
  };

  const handleAnalyzeYouTube = async () => {
    setAnalyzingYt(true);
    setError(null);
    try {
      const res = await fetch("/api/google/youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memories: loadMemories().slice(0, 12) }),
      });
      const data = (await res.json()) as {
        channel?: YouTubeChannelStats | null;
        videos?: YouTubeVideoItem[];
        comments?: YouTubeCommentItem[];
        ideas?: YouTubeIdea[];
        draftReplies?: DraftCommentReply[];
        ultronNote?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || "Failed to generate YouTube intelligence.");
      if (data.channel !== undefined) setChannel(data.channel);
      if (data.videos) setVideos(data.videos);
      if (data.comments) setComments(data.comments);
      setIdeas(data.ideas || []);
      setDraftReplies(data.draftReplies || []);
      setUltronNote(data.ultronNote || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "YouTube AI analysis failed.");
    } finally {
      setAnalyzingYt(false);
    }
  };

  const handleApproveAndPostReply = async (draft: DraftCommentReply) => {
    setDraftReplies((prev) =>
      prev.map((d) => (d.commentId === draft.commentId ? { ...d, status: "posting", error: undefined } : d))
    );
    try {
      const res = await fetch("/api/google/youtube", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          commentId: draft.commentId,
          text: draft.draftReply,
          approved: true,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Failed to post reply.");

      setDraftReplies((prev) =>
        prev.map((d) => (d.commentId === draft.commentId ? { ...d, status: "posted" } : d))
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Post failed.";
      setDraftReplies((prev) =>
        prev.map((d) =>
          d.commentId === draft.commentId ? { ...d, status: "error", error: msg } : d
        )
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* OAuth Status Banner */}
      <section className="glass-panel rounded-3xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-cyan-300" />
              <h1 className="font-mono text-base font-bold tracking-[0.2em] text-white uppercase">
                Google Command Link
              </h1>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Read-only scopes first (`youtube.readonly`, `calendar.readonly`). Upgrade to write scopes only when you want Ultron to create events or post approved replies.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!status?.connected ? (
              <a
                href="/api/auth/google?mode=readonly&returnTo=/google"
                className="inline-flex items-center gap-2 rounded-full bg-[#ff3046] px-4 py-2 text-xs font-semibold text-white glow-red hover:brightness-110"
              >
                <span>Connect Google (Read-Only)</span>
              </a>
            ) : (
              <>
                {(!status.hasCalendarWrite || !status.hasYoutubeWrite) && (
                  <a
                    href="/api/auth/google?mode=write&returnTo=/google"
                    className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/50 bg-cyan-400/15 px-3.5 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-400/25"
                  >
                    <span>Enable Write Access</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs text-slate-300 hover:border-[#ff3046]/50 hover:text-rose-200"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Disconnect</span>
                </button>
              </>
            )}
          </div>
        </div>

        {!loadingStatus && status && !status.configured && (
          <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-3 text-xs text-amber-200">
            Set <code>GOOGLE_CLIENT_ID</code> and <code>GOOGLE_CLIENT_SECRET</code> in <code>.env.local</code> (or Vercel Environment Variables) to enable Google OAuth.
          </div>
        )}

        {status?.connected && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
            <span className="rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3 py-0.5 text-emerald-200">
              Signed in: {status.email || status.name || "Google Account"}
            </span>
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-[11px]">
              Calendar: {status.hasCalendarWrite ? "Read + Write" : status.hasCalendarRead ? "Read-Only" : "None"}
            </span>
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-[11px]">
              YouTube: {status.hasYoutubeWrite ? "Read + Write" : status.hasYoutubeRead ? "Read-Only" : "None"}
            </span>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-[#ff3046]/40 bg-[#ff3046]/10 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}
      </section>

      {status?.connected && (
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Google Calendar Section */}
          <section className="glass-panel rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-cyan-300" />
                <h2 className="font-mono text-xs font-bold tracking-[0.2em] text-white uppercase">
                  Today&apos;s Calendar
                </h2>
              </div>
              <button
                type="button"
                onClick={refreshStatus}
                className="rounded-full border border-white/10 p-1.5 text-slate-300 hover:border-cyan-400/40"
                aria-label="Refresh calendar"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingCal ? "animate-spin" : ""}`} />
              </button>
            </div>

            {events.length === 0 ? (
              <p className="text-xs text-slate-400">
                {loadingCal ? "Scanning Google Calendar..." : "No events scheduled for today, Boss."}
              </p>
            ) : (
              <div className="space-y-2">
                {events.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-xl border border-white/10 bg-black/45 p-3 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-sm font-medium text-white">{ev.summary}</div>
                      <div className="text-xs font-mono text-cyan-300">
                        {ev.start.includes("T") ? ev.start.slice(11, 16) : "All day"}
                        {ev.location ? ` · ${ev.location}` : ""}
                      </div>
                    </div>
                    {ev.htmlLink && (
                      <a
                        href={ev.htmlLink}
                        target="_blank"
                        rel="noreferrer"
                        className="text-slate-400 hover:text-cyan-300"
                      >
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Quick Event Creation */}
            <form onSubmit={handleCreateEvent} className="border-t border-white/10 pt-3 space-y-2.5">
              <div className="font-mono text-[11px] uppercase tracking-wider text-slate-300">
                Create Calendar Event
              </div>
              <input
                type="text"
                value={evSummary}
                onChange={(e) => setEvSummary(e.target.value)}
                placeholder="Event title (or say 'meeting kal 4 baje set karo')"
                className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="date"
                  value={evDate}
                  onChange={(e) => setEvDate(e.target.value)}
                  className="rounded-xl border border-white/15 bg-black/60 px-2.5 py-2 text-xs text-white"
                />
                <input
                  type="time"
                  value={evTime}
                  onChange={(e) => setEvTime(e.target.value)}
                  className="rounded-xl border border-white/15 bg-black/60 px-2.5 py-2 text-xs text-white"
                />
                <input
                  type="number"
                  min={15}
                  step={15}
                  value={evDuration}
                  onChange={(e) => setEvDuration(Number(e.target.value))}
                  className="rounded-xl border border-white/15 bg-black/60 px-2.5 py-2 text-xs text-white"
                />
              </div>

              {status.hasCalendarWrite ? (
                <button
                  type="submit"
                  disabled={creatingEv || !evSummary.trim()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-cyan-400/20 border border-cyan-400/50 px-4 py-2 text-xs font-medium text-cyan-100 hover:bg-cyan-400/30 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{creatingEv ? "Creating..." : "Schedule Event"}</span>
                </button>
              ) : (
                <a
                  href="/api/auth/google?mode=write&returnTo=/google"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#ff3046]/50 bg-[#ff3046]/15 px-4 py-2 text-xs text-rose-100 hover:bg-[#ff3046]/25"
                >
                  Grant Write Access to Create Events
                </a>
              )}
            </form>
          </section>

          {/* YouTube Channel Stats & Latest Videos */}
          <section className="glass-panel rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Youtube className="h-4 w-4 text-[#ff3046]" />
                <h2 className="font-mono text-xs font-bold tracking-[0.2em] text-white uppercase">
                  YouTube Telemetry
                </h2>
              </div>
              <button
                type="button"
                onClick={handleAnalyzeYouTube}
                disabled={analyzingYt || loadingYt}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#ff3046]/50 bg-[#ff3046]/15 px-3 py-1.5 text-xs text-rose-100 hover:bg-[#ff3046]/25 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{analyzingYt ? "Analyzing..." : "Ideas & Draft Replies"}</span>
              </button>
            </div>

            {channel ? (
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-white/10 bg-black/50 p-3">
                  <div className="text-[10px] font-mono uppercase text-slate-400">Subscribers</div>
                  <div className="mt-1 text-lg font-bold text-white">
                    {Number(channel.subscriberCount).toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-black/50 p-3">
                  <div className="text-[10px] font-mono uppercase text-slate-400">Total Views</div>
                  <div className="mt-1 text-lg font-bold text-cyan-300">
                    {Number(channel.viewCount).toLocaleString()}
                  </div>
                </div>
                <div className="rounded-xl border border-white/10 bg-black/50 p-3">
                  <div className="text-[10px] font-mono uppercase text-slate-400">Videos</div>
                  <div className="mt-1 text-lg font-bold text-[#ff8a96]">
                    {Number(channel.videoCount).toLocaleString()}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                {loadingYt ? "Pulling YouTube channel telemetry..." : "No YouTube channel detected on this Google account."}
              </p>
            )}

            {videos.length > 0 && (
              <div className="space-y-2">
                <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  Latest Uploads
                </div>
                {videos.slice(0, 4).map((v) => (
                  <div
                    key={v.id}
                    className="rounded-xl border border-white/10 bg-black/45 p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-white">{v.title}</div>
                      <div className="mt-0.5 text-[11px] font-mono text-slate-400">
                        {Number(v.viewCount).toLocaleString()} views · {Number(v.likeCount).toLocaleString()} likes ·{" "}
                        {Number(v.commentCount).toLocaleString()} comments
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* AI Video Ideas + Draft Comment Replies (Approve Before Posting) */}
      {(ideas.length > 0 || draftReplies.length > 0 || comments.length > 0) && (
        <div className="grid gap-5 lg:grid-cols-2">
          {ideas.length > 0 && (
            <section className="glass-panel rounded-3xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Lightbulb className="h-4 w-4 text-cyan-300" />
                <h2 className="font-mono text-xs font-bold tracking-[0.2em] text-cyan-200 uppercase">
                  Suggested Video Ideas &amp; Titles
                </h2>
              </div>
              {ultronNote && <p className="text-xs text-slate-300 italic">“{ultronNote}”</p>}
              <div className="space-y-2.5">
                {ideas.map((idea, idx) => (
                  <div key={idx} className="rounded-2xl border border-cyan-400/20 bg-black/50 p-3.5 space-y-1">
                    <div className="text-sm font-semibold text-white">{idea.title}</div>
                    <div className="text-xs text-cyan-200">Hook: {idea.hook}</div>
                    <div className="text-xs text-slate-400">{idea.angle}</div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="glass-panel rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-[#ff3046]" />
                <h2 className="font-mono text-xs font-bold tracking-[0.2em] text-white uppercase">
                  Top Comments &amp; Draft Replies
                </h2>
              </div>
              <span className="text-[10px] font-mono uppercase text-amber-300">
                Requires Your Approval
              </span>
            </div>

            {draftReplies.length > 0 ? (
              <div className="space-y-3">
                {draftReplies.map((draft) => (
                  <div
                    key={draft.commentId}
                    className="rounded-2xl border border-white/10 bg-black/50 p-3.5 space-y-2"
                  >
                    <div className="text-xs text-slate-400">
                      <span className="font-semibold text-slate-200">{draft.originalAuthor}:</span>{" "}
                      “{draft.originalComment}”
                    </div>
                    <textarea
                      rows={2}
                      value={draft.draftReply}
                      disabled={draft.status === "posted"}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftReplies((prev) =>
                          prev.map((d) => (d.commentId === draft.commentId ? { ...d, draftReply: val } : d))
                        );
                      }}
                      className="w-full rounded-xl border border-white/15 bg-black/70 p-2.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                    />
                    <div className="flex items-center justify-between gap-2">
                      {draft.status === "posted" ? (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Approved &amp; Posted</span>
                        </span>
                      ) : status?.hasYoutubeWrite ? (
                        <button
                          type="button"
                          disabled={draft.status === "posting"}
                          onClick={() => handleApproveAndPostReply(draft)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#ff3046] px-3.5 py-1.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50"
                        >
                          <span>{draft.status === "posting" ? "Posting..." : "Approve & Post Reply"}</span>
                        </button>
                      ) : (
                        <a
                          href="/api/auth/google?mode=write&returnTo=/google"
                          className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-400/10 px-3 py-1 text-[11px] text-cyan-200"
                        >
                          Enable YouTube Write Access to Post
                        </a>
                      )}
                      {draft.error && <span className="text-[11px] text-rose-300">{draft.error}</span>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {comments.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Click &ldquo;Ideas &amp; Draft Replies&rdquo; to draft responses to your top viewer comments.
                  </p>
                ) : (
                  comments.slice(0, 5).map((c) => (
                    <div key={c.id} className="rounded-xl border border-white/10 bg-black/45 p-3 text-xs">
                      <div className="font-semibold text-cyan-200">{c.author}</div>
                      <p className="mt-0.5 text-slate-300">{c.text}</p>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
