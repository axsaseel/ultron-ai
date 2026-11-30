"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Brain,
  Calendar,
  ExternalLink,
  FileText,
  Mic,
  MicOff,
  Radio,
  Send,
  Sparkles,
  Square,
  Sunrise,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { UltronCore } from "@/components/UltronCore";
import {
  clearChatHistory,
  loadChatHistory,
  loadMemories,
  loadWatchlist,
  saveChatHistory,
  saveWatchlist,
  selectRelevantMemories,
  upsertExtractedMemories,
} from "@/lib/memoryStore";
import {
  extractWakePhraseCommand,
  getSpeechRecognitionConstructor,
  playElevenLabsStream,
  type SpeechRecognitionLike,
  type TtsPlaybackHandle,
} from "@/lib/voice";
import type {
  ChatMessage,
  GoogleAuthStatus,
  MeetingSummaryResult,
  MemoryItem,
  MorningBriefResult,
  UltronState,
} from "@/types/ultron";

function uid() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function UltronConsole() {
  const [coreState, setCoreState] = useState<UltronState>("idle");
  const [audioLevel, setAudioLevel] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [inputText, setInputText] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [speechLang, setSpeechLang] = useState<"en-IN" | "en-US">("en-IN");
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [wakeArmed, setWakeArmed] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(true);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [googleStatus, setGoogleStatus] = useState<GoogleAuthStatus | null>(null);
  const [health, setHealth] = useState<{
    geminiConfigured: boolean;
    elevenLabsConfigured: boolean;
    googleConfigured: boolean;
  } | null>(null);

  // Meeting Mode state
  const [meetingOpen, setMeetingOpen] = useState(false);
  const [meetingActive, setMeetingActive] = useState(false);
  const [meetingTranscript, setMeetingTranscript] = useState("");
  const [meetingInterim, setMeetingInterim] = useState("");
  const [meetingSeconds, setMeetingSeconds] = useState(0);
  const [meetingSummarizing, setMeetingSummarizing] = useState(false);
  const [meetingSummary, setMeetingSummary] = useState<MeetingSummaryResult | null>(null);

  // Morning Brief state
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefData, setBriefData] = useState<MorningBriefResult | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const wakeRecognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const meetingRecognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const ttsHandleRef = useRef<TtsPlaybackHandle | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micRafRef = useRef<number>(0);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const wakeArmedRef = useRef(wakeArmed);
  wakeArmedRef.current = wakeArmed;
  const coreStateRef = useRef(coreState);
  coreStateRef.current = coreState;
  const voiceEnabledRef = useRef(voiceEnabled);
  voiceEnabledRef.current = voiceEnabled;
  const meetingActiveRef = useRef(meetingActive);
  meetingActiveRef.current = meetingActive;
  const speechLangRef = useRef(speechLang);
  speechLangRef.current = speechLang;

  useEffect(() => {
    setMessages(loadChatHistory());
    setMemories(loadMemories());
    setWatchlist(loadWatchlist());
    setSpeechSupported(Boolean(getSpeechRecognitionConstructor()));

    fetch("/api/health")
      .then((r) => r.json())
      .then((d) => setHealth(d))
      .catch(() => undefined);

    fetch("/api/auth/google/status")
      .then((r) => r.json())
      .then((d) => setGoogleStatus(d))
      .catch(() => undefined);

    return () => {
      recognitionRef.current?.abort();
      wakeRecognitionRef.current?.abort();
      meetingRecognitionRef.current?.abort();
      ttsHandleRef.current?.stop();
      if (micRafRef.current) cancelAnimationFrame(micRafRef.current);
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    saveChatHistory(messages);
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (!meetingActive) return;
    const timer = setInterval(() => setMeetingSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [meetingActive]);

  const stopMicLevelMeter = useCallback(() => {
    if (micRafRef.current) {
      cancelAnimationFrame(micRafRef.current);
      micRafRef.current = 0;
    }
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    setAudioLevel(0);
  }, []);

  const startMicLevelMeter = useCallback(async () => {
    try {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        if (!micStreamRef.current) {
          ctx.close().catch(() => undefined);
          return;
        }
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        setAudioLevel(Math.min(1, sum / (data.length * 140)));
        micRafRef.current = requestAnimationFrame(tick);
      };
      micRafRef.current = requestAnimationFrame(tick);
    } catch {
      // Optional visual meter; speech recognition can still run
    }
  }, []);

  const speakText = useCallback(async (text: string) => {
    if (!voiceEnabledRef.current || !text.trim()) {
      setCoreState(wakeArmedRef.current ? "wake_armed" : "idle");
      return;
    }

    ttsHandleRef.current?.stop();
    setCoreState("speaking");

    ttsHandleRef.current = await playElevenLabsStream({
      text,
      onStart: () => setCoreState("speaking"),
      onAudioLevel: (lvl) => setAudioLevel(lvl),
      onFallbackNotice: (notice) => setStatusNotice(notice),
      onEnd: () => {
        setAudioLevel(0);
        setCoreState(wakeArmedRef.current ? "wake_armed" : "idle");
      },
    });
  }, []);

  const triggerMorningBrief = useCallback(
    async (speak = true) => {
      setBriefLoading(true);
      setCoreState("thinking");
      setStatusNotice(null);
      try {
        const currentMemories = loadMemories();
        const currentWatchlist = loadWatchlist();
        const relevant = selectRelevantMemories("morning brief calendar youtube stocks", currentMemories, 10);
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

        const res = await fetch("/api/brief", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            watchlist: currentWatchlist,
            memories: relevant,
            timeZone,
          }),
        });
        const data = (await res.json()) as MorningBriefResult & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || "Morning Brief failed.");
        }

        setBriefData(data);
        const briefMsg: ChatMessage = {
          id: uid(),
          role: "assistant",
          content: data.markdownBrief,
          timestamp: new Date().toISOString(),
          isBrief: true,
          disclaimer: data.disclaimer,
          sources: data.sources,
        };
        setMessages((prev) => [...prev, briefMsg]);

        if (speak) {
          await speakText(data.spokenSummary);
        } else {
          setCoreState(wakeArmedRef.current ? "wake_armed" : "idle");
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to load Morning Brief.";
        setStatusNotice(msg);
        setCoreState(wakeArmedRef.current ? "wake_armed" : "idle");
      } finally {
        setBriefLoading(false);
      }
    },
    [speakText]
  );

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;

      ttsHandleRef.current?.stop();
      setStatusNotice(null);

      const userMsg: ChatMessage = {
        id: uid(),
        role: "user",
        content: text,
        timestamp: new Date().toISOString(),
      };

      const updatedHistory = [...messages, userMsg];
      setMessages(updatedHistory);
      setInputText("");
      setCoreState("thinking");

      try {
        const allMemories = loadMemories();
        const relevant = selectRelevantMemories(text, allMemories, 14);
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: text,
            history: updatedHistory.slice(-8).map((m) => ({ role: m.role, content: m.content })),
            memories: relevant,
            timeZone,
            localDateIso: new Date().toISOString(),
          }),
        });

        const data = (await res.json()) as {
          reply?: string;
          extractedMemories?: Array<{ category: MemoryItem["category"]; content: string; importance: number }>;
          action?: ChatMessage["action"];
          actionResult?: ChatMessage["actionResult"];
          error?: string;
        };

        if (!res.ok) {
          throw new Error(data.error || "Brain request failed.");
        }

        const { all, added } = upsertExtractedMemories(data.extractedMemories || [], "auto");
        setMemories(all);

        if (data.action?.type === "add_watchlist" && data.action.watchlistSymbol) {
          const sym = data.action.watchlistSymbol.trim().toUpperCase();
          const currentWl = loadWatchlist();
          if (!currentWl.includes(sym)) {
            const nextWl = [...currentWl, sym];
            saveWatchlist(nextWl);
            setWatchlist(nextWl);
          }
        }

        if (data.action?.type === "morning_brief") {
          await triggerMorningBrief(true);
          return;
        }

        const assistantMsg: ChatMessage = {
          id: uid(),
          role: "assistant",
          content: data.reply || "Acknowledged, Boss.",
          timestamp: new Date().toISOString(),
          memoriesSaved: added.length > 0 ? added : undefined,
          action: data.action,
          actionResult: data.actionResult,
        };

        setMessages((prev) => [...prev, assistantMsg]);
        await speakText(assistantMsg.content);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Ultron encountered a neural fault.";
        setStatusNotice(msg);
        setMessages((prev) => [
          ...prev,
          {
            id: uid(),
            role: "assistant",
            content: `System alert, Boss: ${msg}`,
            timestamp: new Date().toISOString(),
          },
        ]);
        setCoreState(wakeArmedRef.current ? "wake_armed" : "idle");
      }
    },
    [messages, speakText, triggerMorningBrief]
  );

  const sendMessageRef = useRef(sendMessage);
  sendMessageRef.current = sendMessage;

  const stopActiveListening = useCallback(() => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    stopMicLevelMeter();
    setInterimTranscript("");
    if (coreStateRef.current === "listening") {
      setCoreState(wakeArmedRef.current ? "wake_armed" : "idle");
    }
  }, [stopMicLevelMeter]);

  const startCommandListening = useCallback(() => {
    const Rec = getSpeechRecognitionConstructor();
    if (!Rec) {
      setStatusNotice("Web Speech API is unavailable in this browser. Use Chrome/Edge/Android or type below.");
      return;
    }

    ttsHandleRef.current?.stop();
    wakeRecognitionRef.current?.abort();
    wakeRecognitionRef.current = null;

    if (coreStateRef.current === "listening") {
      stopActiveListening();
      return;
    }

    const rec = new Rec();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = speechLangRef.current;
    rec.maxAlternatives = 1;

    let finalSpoken = "";

    rec.onstart = () => {
      setCoreState("listening");
      setInterimTranscript("");
      startMicLevelMeter();
    };

    rec.onresult = (event) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0]?.transcript || "";
        if (event.results[i].isFinal) {
          finalSpoken += ` ${piece}`;
        } else {
          interim += piece;
        }
      }
      setInterimTranscript((finalSpoken + " " + interim).trim());
    };

    rec.onerror = (event) => {
      if (event.error !== "no-speech" && event.error !== "aborted") {
        setStatusNotice(`Mic status: ${event.error}`);
      }
    };

    rec.onend = () => {
      recognitionRef.current = null;
      stopMicLevelMeter();
      const captured = finalSpoken.trim();
      setInterimTranscript("");
      if (captured) {
        sendMessageRef.current(captured);
      } else if (coreStateRef.current === "listening") {
        setCoreState(wakeArmedRef.current ? "wake_armed" : "idle");
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      stopMicLevelMeter();
    }
  }, [startMicLevelMeter, stopActiveListening, stopMicLevelMeter]);

  // Background wake-phrase listener ("Hey Ultron")
  useEffect(() => {
    if (!wakeArmed) {
      wakeRecognitionRef.current?.abort();
      wakeRecognitionRef.current = null;
      if (coreStateRef.current === "wake_armed") {
        setCoreState("idle");
      }
      return;
    }

    if (coreState === "listening" || coreState === "thinking" || coreState === "speaking" || coreState === "meeting") {
      return;
    }

    const Rec = getSpeechRecognitionConstructor();
    if (!Rec) return;

    let cancelled = false;
    const rec = new Rec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = speechLang;

    rec.onstart = () => {
      if (!cancelled && coreStateRef.current === "idle") {
        setCoreState("wake_armed");
      }
    };

    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript || "";
        const { triggered, command } = extractWakePhraseCommand(transcript);
        if (triggered) {
          if (res.isFinal && command.length > 2) {
            rec.abort();
            sendMessageRef.current(command);
            return;
          }
          if (res.isFinal || command.length === 0) {
            rec.abort();
            startCommandListening();
            return;
          }
        }
      }
    };

    rec.onend = () => {
      if (
        !cancelled &&
        wakeArmedRef.current &&
        coreStateRef.current !== "listening" &&
        coreStateRef.current !== "thinking" &&
        coreStateRef.current !== "speaking" &&
        coreStateRef.current !== "meeting"
      ) {
        setTimeout(() => {
          if (!cancelled && wakeArmedRef.current && !recognitionRef.current) {
            try {
              rec.start();
            } catch {
              // ignore restart race
            }
          }
        }, 350);
      }
    };

    wakeRecognitionRef.current = rec;
    setCoreState("wake_armed");
    try {
      rec.start();
    } catch {
      // ignore if already running
    }

    return () => {
      cancelled = true;
      rec.onend = null;
      rec.abort();
    };
  }, [wakeArmed, coreState, speechLang, startCommandListening]);

  // Meeting Mode continuous speaker transcription
  const startMeetingMode = () => {
    const Rec = getSpeechRecognitionConstructor();
    if (!Rec) {
      setStatusNotice("Meeting Mode requires Web Speech API (Chrome, Edge, or Android Chrome).");
      return;
    }

    ttsHandleRef.current?.stop();
    recognitionRef.current?.abort();
    wakeRecognitionRef.current?.abort();

    setMeetingOpen(true);
    setMeetingSummary(null);
    setMeetingTranscript("");
    setMeetingInterim("");
    setMeetingSeconds(0);
    setMeetingActive(true);
    setCoreState("meeting");
    startMicLevelMeter();

    const startRec = () => {
      if (!meetingActiveRef.current) return;
      const rec = new Rec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = speechLangRef.current;

      rec.onresult = (event) => {
        let interim = "";
        let finalized = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || "";
          if (event.results[i].isFinal) {
            finalized += ` ${piece}`;
          } else {
            interim += piece;
          }
        }
        if (finalized.trim()) {
          setMeetingTranscript((prev) => `${prev} ${finalized.trim()}`.trim());
        }
        setMeetingInterim(interim.trim());
      };

      rec.onend = () => {
        if (meetingActiveRef.current) {
          setTimeout(startRec, 250);
        }
      };

      meetingRecognitionRef.current = rec;
      try {
        rec.start();
      } catch {
        // ignore
      }
    };

    setTimeout(startRec, 100);
  };

  const endAndSummarizeMeeting = async () => {
    setMeetingActive(false);
    meetingRecognitionRef.current?.abort();
    meetingRecognitionRef.current = null;
    stopMicLevelMeter();

    const fullTranscript = `${meetingTranscript} ${meetingInterim}`.trim();
    setMeetingInterim("");
    if (!fullTranscript) {
      setCoreState(wakeArmedRef.current ? "wake_armed" : "idle");
      setStatusNotice("No meeting speech captured yet.");
      return;
    }

    setMeetingSummarizing(true);
    setCoreState("thinking");

    try {
      const relevant = selectRelevantMemories(fullTranscript, loadMemories(), 10);
      const res = await fetch("/api/meeting/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: fullTranscript, memories: relevant }),
      });
      const data = (await res.json()) as MeetingSummaryResult & { error?: string };
      if (!res.ok) throw new Error(data.error || "Meeting summary failed.");

      setMeetingSummary(data);

      const itemsToSave = [
        {
          category: "meetings" as const,
          content: `${data.title}: ${data.summary}`,
          importance: 5,
        },
        ...data.actionItems.map((a) => ({
          category: "tasks" as const,
          content: `[${data.title}] ${a.owner}: ${a.task}${a.due ? ` (Due: ${a.due})` : ""}`,
          importance: 4,
        })),
      ];
      const { all } = upsertExtractedMemories(itemsToSave, "meeting");
      setMemories(all);

      const summaryText = `Meeting debrief complete, Boss. **${data.title}** — ${data.summary}${
        data.actionItems.length > 0
          ? `\n\nAction items saved to Memory:\n${data.actionItems
              .map((a) => `- **${a.owner}**: ${a.task}${a.due ? ` (${a.due})` : ""}`)
              .join("\n")}`
          : ""
      }`;

      setMessages((prev) => [
        ...prev,
        {
          id: uid(),
          role: "assistant",
          content: summaryText,
          timestamp: new Date().toISOString(),
          memoriesSaved: itemsToSave.map((i) => ({ category: i.category, content: i.content })),
        },
      ]);

      await speakText(`Meeting debrief logged to memory, Boss. ${data.summary}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to summarize meeting.";
      setStatusNotice(msg);
      setCoreState(wakeArmedRef.current ? "wake_armed" : "idle");
    } finally {
      setMeetingSummarizing(false);
    }
  };

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const isListening = coreState === "listening";

  return (
    <div className="flex flex-1 flex-col gap-4">
      {/* Compact Telemetry & Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.02] px-3.5 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11px] ${
              health?.geminiConfigured
                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                : "bg-amber-500/15 text-amber-300 border border-amber-500/30"
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            Gemini 2.5
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11px] ${
              health?.elevenLabsConfigured
                ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30"
                : "bg-slate-500/15 text-slate-300 border border-white/10"
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {health?.elevenLabsConfigured ? "ElevenLabs Stream" : "Voice Fallback"}
          </span>
          <Link
            href="/google"
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-[11px] transition ${
              googleStatus?.connected
                ? "bg-[#ff3046]/15 text-[#ff8a96] border border-[#ff3046]/35"
                : "bg-white/5 text-slate-300 border border-white/10 hover:border-cyan-400/40"
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {googleStatus?.connected ? "Google Linked" : "Connect Google"}
          </Link>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/memory"
            className="inline-flex items-center gap-1 text-slate-400 hover:text-cyan-300 transition"
          >
            <Brain className="h-3.5 w-3.5 text-cyan-400" />
            <span>{memories.length} memories</span>
          </Link>
          <select
            aria-label="Speech recognition language"
            value={speechLang}
            onChange={(e) => setSpeechLang(e.target.value as "en-IN" | "en-US")}
            className="rounded-full border border-white/10 bg-black/60 px-2.5 py-0.5 text-[11px] text-slate-200 focus:border-cyan-400 focus:outline-none"
          >
            <option value="en-IN">EN + Hinglish (en-IN)</option>
            <option value="en-US">English (en-US)</option>
          </select>
          <button
            type="button"
            onClick={() => {
              if (voiceEnabled) ttsHandleRef.current?.stop();
              setVoiceEnabled((v) => !v);
            }}
            aria-label={voiceEnabled ? "Mute Ultron voice" : "Unmute Ultron voice"}
            className="rounded-full border border-white/10 bg-white/5 p-1.5 text-slate-300 hover:border-cyan-400/40 hover:text-cyan-200 transition"
          >
            {voiceEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Center Stage: Animated Ultron Core + Big Mic Button + Tactical Modes */}
      <section className="glass-panel relative overflow-hidden rounded-3xl px-4 py-6 sm:px-8 flex flex-col items-center">
        <UltronCore
          state={coreState}
          audioLevel={audioLevel}
          onClick={() => {
            if (coreState === "speaking") {
              ttsHandleRef.current?.stop();
            } else {
              startCommandListening();
            }
          }}
        />

        {interimTranscript && (
          <div className="mt-2 max-w-xl rounded-full border border-[#ff3046]/40 bg-[#ff3046]/10 px-4 py-1.5 text-center text-xs text-rose-100">
            “{interimTranscript}”
          </div>
        )}

        {/* Primary Big Mic Button + Controls */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={startCommandListening}
            disabled={!speechSupported || coreState === "thinking"}
            className={`group relative flex items-center gap-3 rounded-full px-8 py-4 text-sm font-semibold tracking-wider uppercase transition active:scale-95 disabled:opacity-50 ${
              isListening
                ? "bg-[#ff3046] text-white glow-red border border-rose-300/60"
                : "bg-gradient-to-r from-[#ff3046] to-[#d91632] text-white glow-red border border-[#ff6b7b]/50 hover:brightness-110"
            }`}
          >
            {isListening ? <MicOff className="h-5 w-5 animate-pulse" /> : <Mic className="h-5 w-5" />}
            <span>{isListening ? "Stop Listening" : "Talk to Ultron"}</span>
          </button>

          <button
            type="button"
            onClick={() => setWakeArmed((w) => !w)}
            disabled={!speechSupported}
            className={`inline-flex items-center gap-2 rounded-full border px-4 py-3 text-xs font-medium transition ${
              wakeArmed
                ? "border-cyan-400/70 bg-cyan-400/15 text-cyan-200 glow-cyan"
                : "border-white/15 bg-white/[0.04] text-slate-300 hover:border-cyan-400/40"
            }`}
          >
            <Radio className={`h-4 w-4 ${wakeArmed ? "animate-pulse text-cyan-300" : ""}`} />
            <span>{wakeArmed ? '"Hey Ultron" Armed' : 'Arm "Hey Ultron"'}</span>
          </button>
        </div>

        {/* One-Tap Feature Actions: Morning Brief & Meeting Mode */}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => triggerMorningBrief(true)}
            disabled={briefLoading}
            className="inline-flex items-center gap-2 rounded-full border border-cyan-400/35 bg-cyan-400/10 px-4 py-2 text-xs font-medium text-cyan-200 transition hover:bg-cyan-400/20 disabled:opacity-50"
          >
            <Sunrise className="h-4 w-4 text-cyan-300" />
            <span>{briefLoading ? "Compiling Brief..." : "Morning Brief"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (meetingActive) {
                endAndSummarizeMeeting();
              } else {
                startMeetingMode();
              }
            }}
            className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-medium transition ${
              meetingActive
                ? "border-[#ff3046] bg-[#ff3046]/25 text-rose-100 animate-pulse"
                : "border-[#ff3046]/35 bg-[#ff3046]/10 text-rose-200 hover:bg-[#ff3046]/20"
            }`}
          >
            <FileText className="h-4 w-4 text-[#ff4d63]" />
            <span>{meetingActive ? `Meeting Live (${formatTimer(meetingSeconds)})` : "Meeting Mode"}</span>
          </button>
        </div>

        {statusNotice && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{statusNotice}</span>
          </div>
        )}
      </section>

      {/* Meeting Mode Live Console */}
      {meetingOpen && (
        <section className="glass-panel rounded-2xl border border-[#ff3046]/40 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#ff3046] animate-ping" />
              <h2 className="font-mono text-xs font-bold tracking-[0.2em] text-white uppercase">
                Meeting Mode · Speaker Capture ({formatTimer(meetingSeconds)})
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {meetingActive ? (
                <button
                  type="button"
                  onClick={endAndSummarizeMeeting}
                  disabled={meetingSummarizing}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#ff3046] px-4 py-1.5 text-xs font-semibold text-white hover:brightness-110"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>End &amp; Summarize to Memory</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setMeetingOpen(false)}
                  className="rounded-full border border-white/15 px-3 py-1 text-xs text-slate-300 hover:text-white"
                >
                  Close
                </button>
              )}
            </div>
          </div>

          <textarea
            value={meetingTranscript + (meetingInterim ? ` ${meetingInterim}` : "")}
            onChange={(e) => setMeetingTranscript(e.target.value)}
            placeholder="Listening to speaker audio... (you can also paste or edit transcript notes here)"
            rows={4}
            className="mt-3 w-full rounded-xl border border-white/10 bg-black/50 p-3 text-xs text-slate-200 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
          />

          {!meetingActive && meetingTranscript.trim() && !meetingSummary && !meetingSummarizing && (
            <button
              type="button"
              onClick={endAndSummarizeMeeting}
              className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-400/10 px-4 py-1.5 text-xs text-cyan-200"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Summarize &amp; Save to Memory</span>
            </button>
          )}

          {meetingSummarizing && (
            <p className="mt-2 text-xs font-mono text-cyan-300">
              Distilling decisions and action items into Memory Vault...
            </p>
          )}

          {meetingSummary && (
            <div className="mt-3 rounded-xl border border-cyan-400/25 bg-cyan-950/20 p-3 text-xs space-y-2">
              <div className="font-semibold text-cyan-200">{meetingSummary.title}</div>
              <p className="text-slate-300">{meetingSummary.summary}</p>
              {meetingSummary.actionItems.length > 0 && (
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-wider text-[#ff8a96]">
                    Saved Action Items
                  </div>
                  <ul className="mt-1 space-y-1 text-slate-200">
                    {meetingSummary.actionItems.map((item, i) => (
                      <li key={i}>
                        • <span className="font-medium text-white">{item.owner}:</span> {item.task}
                        {item.due ? ` (${item.due})` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Morning Brief Spotlight Card */}
      {briefData && (
        <section className="glass-panel rounded-2xl border border-cyan-400/35 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sunrise className="h-4 w-4 text-cyan-300" />
              <h2 className="font-mono text-xs font-bold tracking-[0.2em] text-cyan-200 uppercase">
                Morning Brief · Grounded Intel
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-200">
                {briefData.disclaimer}
              </span>
              <button
                type="button"
                onClick={() => speakText(briefData.spokenSummary)}
                className="rounded-full border border-white/15 px-2.5 py-0.5 text-[11px] text-slate-200 hover:border-cyan-400/40"
              >
                Speak
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-[11px] text-slate-300">
            <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1">
              Calendar: {briefData.calendarCount} today
            </span>
            {briefData.youtubeSnapshot && (
              <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1">
                YouTube: {Number(briefData.youtubeSnapshot.subscribers).toLocaleString()} subs ·{" "}
                {Number(briefData.youtubeSnapshot.views).toLocaleString()} views
              </span>
            )}
            <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1">
              Watchlist: {watchlist.join(", ")}
            </span>
          </div>

          {briefData.sources.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {briefData.sources.map((src, idx) => (
                <a
                  key={idx}
                  href={src.uri}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/40 px-2.5 py-1 text-[11px] text-cyan-300 hover:border-cyan-400/50"
                >
                  <span className="max-w-[180px] truncate">{src.title}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Chat History Below */}
      <section className="glass-panel flex flex-1 flex-col rounded-3xl p-4 sm:p-5 min-h-[260px]">
        <div className="mb-3 flex items-center justify-between border-b border-white/10 pb-2.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#ff3046]" />
            <h2 className="font-mono text-xs font-semibold tracking-[0.2em] text-slate-200 uppercase">
              Transmission Log
            </h2>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                clearChatHistory();
                setMessages([]);
              }}
              className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-[#ff4d63] transition"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto pr-1 max-h-[380px]">
          {messages.length === 0 ? (
            <div className="flex h-40 flex-col items-center justify-center text-center text-xs text-slate-400 space-y-2">
              <p className="text-slate-300">
                “Online and waiting for orders, Boss. Tap the mic or try English / Hinglish.”
              </p>
              <div className="flex flex-wrap justify-center gap-1.5">
                {[
                  "Hey Ultron, introduce yourself",
                  "Meeting kal 4 baje set karo",
                  "My goal is to hit 100K subscribers",
                  "Give me my morning brief",
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendMessage(prompt)}
                    className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] text-slate-300 hover:border-cyan-400/40 hover:text-cyan-200 transition"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === "user"
                      ? "bg-[#ff3046]/20 border border-[#ff3046]/40 text-white"
                      : "bg-white/[0.04] border border-cyan-400/20 text-slate-100"
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between gap-3 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    <span className={msg.role === "user" ? "text-[#ff8a96]" : "text-cyan-300"}>
                      {msg.role === "user" ? "BOSS" : "ULTRON"}
                    </span>
                    <span>
                      {new Date(msg.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <div>{msg.content}</div>

                  {msg.disclaimer && (
                    <div className="mt-2 inline-block rounded-md border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200">
                      {msg.disclaimer}
                    </div>
                  )}

                  {msg.memoriesSaved && msg.memoriesSaved.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {msg.memoriesSaved.map((mem, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-2 py-0.5 text-[10px] text-cyan-200"
                        >
                          <Brain className="h-3 w-3" />
                          <span>
                            Saved [{mem.category}]: {mem.content}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}

                  {msg.actionResult && (
                    <div className="mt-2 rounded-xl border border-white/10 bg-black/45 p-2.5 text-xs">
                      <div className="flex items-center gap-1.5 font-medium text-white">
                        <Calendar className="h-3.5 w-3.5 text-cyan-300" />
                        <span>{msg.actionResult.title}</span>
                      </div>
                      {msg.actionResult.detail && (
                        <p className="mt-1 text-slate-300">{msg.actionResult.detail}</p>
                      )}
                      {msg.actionResult.status === "needs_auth" && (
                        <a
                          href="/api/auth/google?mode=readonly&returnTo=/"
                          className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-cyan-400/20 border border-cyan-400/40 px-3 py-1 text-[11px] text-cyan-200 hover:bg-cyan-400/30"
                        >
                          Connect Google (Read-Only First)
                        </a>
                      )}
                      {msg.actionResult.status === "needs_write_scope" && (
                        <a
                          href="/api/auth/google?mode=write&returnTo=/"
                          className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#ff3046]/25 border border-[#ff3046]/50 px-3 py-1 text-[11px] text-rose-100 hover:bg-[#ff3046]/35"
                        >
                          Authorize Calendar Write Access
                        </a>
                      )}
                      {msg.actionResult.link &&
                        (msg.actionResult.link.startsWith("/") ? (
                          <Link
                            href={msg.actionResult.link}
                            className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-cyan-300 underline"
                          >
                            Open Google Hub
                          </Link>
                        ) : (
                          <a
                            href={msg.actionResult.link}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-cyan-300 underline"
                          >
                            Open in Google Calendar
                          </a>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Text Command Bar (always available alongside voice) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(inputText);
          }}
          className="mt-3 flex items-center gap-2 border-t border-white/10 pt-3"
        >
          <input
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder='Command Ultron in English or Hinglish... (e.g. "meeting kal 4 baje set karo")'
            className="flex-1 rounded-full border border-white/15 bg-black/60 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!inputText.trim() || coreState === "thinking"}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-cyan-400/20 border border-cyan-400/50 text-cyan-200 transition hover:bg-cyan-400/30 disabled:opacity-40"
            aria-label="Send message"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </section>
    </div>
  );
}
