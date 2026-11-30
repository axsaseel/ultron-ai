export interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

export interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

export interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

export interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}

export interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

export interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function extractWakePhraseCommand(transcript: string): {
  triggered: boolean;
  command: string;
} {
  const wakeRegex = /\b(?:hey|ok|yo)?\s*,?\s*(?:ultron|altron)\b[,:\s]*/i;
  const match = wakeRegex.exec(transcript);
  if (!match) {
    return { triggered: false, command: "" };
  }
  const trailing = transcript.slice(match.index + match[0].length).trim();
  return { triggered: true, command: trailing };
}

export interface TtsPlaybackHandle {
  stop: () => void;
}

export async function playElevenLabsStream(params: {
  text: string;
  onStart?: () => void;
  onAudioLevel?: (level: number) => void;
  onEnd?: () => void;
  onFallbackNotice?: (msg: string) => void;
}): Promise<TtsPlaybackHandle> {
  let stopped = false;
  let rafId = 0;
  let audioEl: HTMLAudioElement | null = null;
  let audioCtx: AudioContext | null = null;
  let bufferSource: AudioBufferSourceNode | null = null;
  let objectUrl: string | null = null;
  const abortController = new AbortController();

  const cleanup = () => {
    if (rafId) cancelAnimationFrame(rafId);
    params.onAudioLevel?.(0);
    if (audioEl) {
      audioEl.pause();
      audioEl.src = "";
      audioEl = null;
    }
    if (bufferSource) {
      try {
        bufferSource.stop();
      } catch {
        // already stopped
      }
      bufferSource = null;
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    if (audioCtx && audioCtx.state !== "closed") {
      audioCtx.close().catch(() => undefined);
      audioCtx = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  };

  const handle: TtsPlaybackHandle = {
    stop: () => {
      stopped = true;
      abortController.abort();
      cleanup();
      params.onEnd?.();
    },
  };

  const pumpAnalyser = (analyser: AnalyserNode) => {
    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (stopped) return;
      analyser.getByteFrequencyData(data);
      let sum = 0;
      const len = Math.min(32, data.length);
      for (let i = 0; i < len; i++) sum += data[i];
      const level = Math.min(1, sum / (len * 180));
      params.onAudioLevel?.(level);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  };

  const fallbackBrowserSpeech = (reason: string) => {
    if (stopped) return;
    params.onFallbackNotice?.(reason);
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      params.onEnd?.();
      return;
    }

    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(params.text);
    utter.rate = 1.04;
    utter.pitch = 0.88;
    let t = 0;
    utter.onstart = () => {
      params.onStart?.();
      const pulse = () => {
        if (stopped) return;
        t += 0.22;
        params.onAudioLevel?.(0.35 + Math.abs(Math.sin(t)) * 0.45);
        rafId = requestAnimationFrame(pulse);
      };
      rafId = requestAnimationFrame(pulse);
    };
    utter.onend = () => {
      cleanup();
      params.onEnd?.();
    };
    utter.onerror = () => {
      cleanup();
      params.onEnd?.();
    };
    window.speechSynthesis.speak(utter);
  };

  try {
    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: params.text }),
      signal: abortController.signal,
    });

    if (!res.ok || !res.body) {
      const errData = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
      fallbackBrowserSpeech(
        errData.code === "TTS_NOT_CONFIGURED"
          ? "ElevenLabs keys not configured — using browser voice fallback."
          : errData.error || "ElevenLabs unavailable — using browser voice fallback."
      );
      return handle;
    }

    const canStreamMediaSource =
      typeof window !== "undefined" &&
      "MediaSource" in window &&
      typeof MediaSource.isTypeSupported === "function" &&
      MediaSource.isTypeSupported("audio/mpeg");

    const AudioCtx =
      typeof window !== "undefined"
        ? window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        : null;

    if (canStreamMediaSource) {
      const mediaSource = new MediaSource();
      objectUrl = URL.createObjectURL(mediaSource);
      audioEl = new Audio();
      audioEl.src = objectUrl;
      audioEl.crossOrigin = "anonymous";

      let analyser: AnalyserNode | null = null;
      if (AudioCtx) {
        try {
          audioCtx = new AudioCtx();
          const source = audioCtx.createMediaElementSource(audioEl);
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 128;
          source.connect(analyser);
          analyser.connect(audioCtx.destination);
        } catch {
          analyser = null;
        }
      }

      audioEl.onplaying = () => {
        params.onStart?.();
        if (analyser) {
          pumpAnalyser(analyser);
        }
      };

      audioEl.onended = () => {
        if (!stopped) {
          cleanup();
          params.onEnd?.();
        }
      };

      audioEl.onerror = () => {
        if (!stopped) {
          cleanup();
          params.onEnd?.();
        }
      };

      mediaSource.addEventListener("sourceopen", async () => {
        if (stopped || !res.body) return;
        try {
          const sourceBuffer = mediaSource.addSourceBuffer("audio/mpeg");
          const reader = res.body.getReader();
          const queue: Uint8Array[] = [];
          let streamDone = false;

          const appendNext = () => {
            if (stopped) return;
            if (sourceBuffer.updating) return;
            const next = queue.shift();
            if (next) {
              const bufferCopy = new Uint8Array(next.byteLength);
              bufferCopy.set(next);
              sourceBuffer.appendBuffer(bufferCopy.buffer);
            } else if (streamDone && mediaSource.readyState === "open") {
              mediaSource.endOfStream();
            }
          };

          sourceBuffer.addEventListener("updateend", appendNext);

          if (audioEl) {
            if (audioCtx && audioCtx.state === "suspended") {
              await audioCtx.resume().catch(() => undefined);
            }
            audioEl.play().catch(() => undefined);
          }

          while (!stopped) {
            const { value, done } = await reader.read();
            if (done) {
              streamDone = true;
              appendNext();
              break;
            }
            if (value && value.byteLength > 0) {
              queue.push(value);
              appendNext();
            }
          }
        } catch {
          if (!stopped) {
            cleanup();
            params.onEnd?.();
          }
        }
      });

      return handle;
    }

    // Fallback for Safari / iOS: buffer stream and decode via Web Audio API
    const arrayBuffer = await res.arrayBuffer();
    if (stopped) return handle;

    if (AudioCtx) {
      audioCtx = new AudioCtx();
      if (audioCtx.state === "suspended") {
        await audioCtx.resume().catch(() => undefined);
      }
      const decoded = await audioCtx.decodeAudioData(arrayBuffer);
      if (stopped) return handle;

      bufferSource = audioCtx.createBufferSource();
      bufferSource.buffer = decoded;
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 128;
      bufferSource.connect(analyser);
      analyser.connect(audioCtx.destination);

      bufferSource.onended = () => {
        if (!stopped) {
          cleanup();
          params.onEnd?.();
        }
      };

      params.onStart?.();
      pumpAnalyser(analyser);
      bufferSource.start(0);
      return handle;
    }

    const blob = new Blob([arrayBuffer], { type: "audio/mpeg" });
    objectUrl = URL.createObjectURL(blob);
    audioEl = new Audio(objectUrl);
    audioEl.onplaying = () => params.onStart?.();
    audioEl.onended = () => {
      cleanup();
      params.onEnd?.();
    };
    await audioEl.play();
    return handle;
  } catch (err) {
    if (!stopped && !(err instanceof DOMException && err.name === "AbortError")) {
      fallbackBrowserSpeech("Stream error — switched to browser voice.");
    }
    return handle;
  }
}
