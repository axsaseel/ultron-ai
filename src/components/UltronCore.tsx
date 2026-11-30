"use client";

import type { UltronState } from "@/types/ultron";

interface UltronCoreProps {
  state: UltronState;
  audioLevel: number; // 0..1
  onClick?: () => void;
}

const STATE_LABELS: Record<UltronState, { label: string; sub: string; accent: string }> = {
  idle: {
    label: "CORE STANDBY",
    sub: "Tap mic or enable Hey Ultron",
    accent: "text-cyan-300",
  },
  wake_armed: {
    label: "WAKE ARMED",
    sub: 'Say "Hey Ultron" anytime',
    accent: "text-cyan-300",
  },
  listening: {
    label: "LISTENING",
    sub: "Capturing voice stream, Boss",
    accent: "text-[#ff4d63]",
  },
  thinking: {
    label: "PROCESSING",
    sub: "Gemini 2.5 Flash neural synthesis",
    accent: "text-cyan-300",
  },
  speaking: {
    label: "TRANSMITTING",
    sub: "ElevenLabs vocal core active",
    accent: "text-[#ff3046]",
  },
  meeting: {
    label: "MEETING MODE",
    sub: "Recording speaker audio for debrief",
    accent: "text-[#ff4d63]",
  },
};

export function UltronCore({ state, audioLevel, onClick }: UltronCoreProps) {
  const clamped = Math.min(1, Math.max(0, audioLevel));
  const reactiveScale =
    state === "speaking"
      ? 1 + clamped * 0.24
      : state === "listening" || state === "meeting"
        ? 1.03 + clamped * 0.16
        : state === "thinking"
          ? 1.05
          : 1;

  const reactiveGlow =
    state === "speaking"
      ? 0.55 + clamped * 0.45
      : state === "listening" || state === "meeting"
        ? 0.65
        : state === "thinking"
          ? 0.55
          : 0.35;

  const meta = STATE_LABELS[state];
  const barCount = 36;

  return (
    <div className="relative flex flex-col items-center justify-center select-none py-3">
      {/* Ambient background bloom */}
      <div
        className="pointer-events-none absolute h-72 w-72 sm:h-88 sm:w-88 rounded-full blur-3xl transition-all duration-150"
        style={{
          background: `radial-gradient(circle, rgba(255,48,70,${reactiveGlow * 0.55}) 0%, rgba(0,229,255,${
            state === "thinking" || state === "wake_armed" ? 0.26 : 0.12
          }) 48%, transparent 72%)`,
          transform: `scale(${0.95 + clamped * 0.25})`,
        }}
      />

      {/* Main interactive core assembly */}
      <button
        type="button"
        onClick={onClick}
        aria-label="Toggle Ultron voice core"
        className="group relative flex h-56 w-56 sm:h-68 sm:w-68 items-center justify-center rounded-full focus:outline-none"
      >
        {/* Outer Cyan HUD Telemetry Ring */}
        <svg
          viewBox="0 0 240 240"
          className={`absolute inset-0 h-full w-full ${
            state === "thinking" ? "animate-[spinSlow_6s_linear_infinite]" : "animate-spin-slow"
          }`}
        >
          <circle
            cx="120"
            cy="120"
            r="112"
            fill="none"
            stroke="rgba(0, 229, 255, 0.28)"
            strokeWidth="1.2"
            strokeDasharray="16 8 4 8"
          />
          <circle
            cx="120"
            cy="120"
            r="102"
            fill="none"
            stroke="rgba(255, 48, 70, 0.32)"
            strokeWidth="1.5"
            strokeDasharray="44 18 10 18"
          />
        </svg>

        {/* Counter-rotating Tactical Arc Ring */}
        <svg
          viewBox="0 0 240 240"
          className={`absolute inset-3 h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)] ${
            state === "thinking" ? "animate-[spinReverse_4s_linear_infinite]" : "animate-spin-reverse"
          }`}
        >
          <circle
            cx="120"
            cy="120"
            r="96"
            fill="none"
            stroke="rgba(0, 229, 255, 0.55)"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeDasharray="36 62 14 48"
          />
          <circle
            cx="120"
            cy="120"
            r="84"
            fill="none"
            stroke="rgba(255, 48, 70, 0.6)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray="24 38"
          />
        </svg>

        {/* Reactive Circular Spectrum Bars */}
        <svg viewBox="0 0 240 240" className="pointer-events-none absolute inset-0 h-full w-full">
          {Array.from({ length: barCount }).map((_, idx) => {
            const angle = (idx / barCount) * Math.PI * 2;
            const harmonic =
              state === "speaking"
                ? 0.25 + clamped * (0.45 + 0.55 * Math.abs(Math.sin(idx * 1.7 + clamped * 12)))
                : state === "listening" || state === "meeting"
                  ? 0.25 + 0.45 * Math.abs(Math.cos(idx * 0.9))
                  : state === "thinking"
                    ? 0.3
                    : 0.12;
            const r1 = 72;
            const r2 = r1 + harmonic * 18;
            const x1 = 120 + Math.cos(angle) * r1;
            const y1 = 120 + Math.sin(angle) * r1;
            const x2 = 120 + Math.cos(angle) * r2;
            const y2 = 120 + Math.sin(angle) * r2;
            return (
              <line
                key={idx}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={idx % 3 === 0 ? "rgba(0, 229, 255, 0.85)" : "rgba(255, 48, 70, 0.9)"}
                strokeWidth="2"
                strokeLinecap="round"
              />
            );
          })}
        </svg>

        {/* Inner Glowing Red Ultron Plasma Core */}
        <div
          className={`relative flex h-28 w-28 sm:h-32 sm:w-32 items-center justify-center rounded-full border border-[#ff3046]/70 transition-transform duration-75 ${
            state === "listening" || state === "meeting"
              ? "animate-pulse-listening"
              : state === "idle" || state === "wake_armed"
                ? "animate-pulse-core"
                : ""
          }`}
          style={{
            transform: `scale(${reactiveScale})`,
            background:
              "radial-gradient(circle at 38% 35%, #ff8a96 0%, #ff3046 38%, #9e0b22 76%, #240309 100%)",
            boxShadow: `0 0 ${28 + clamped * 44}px rgba(255, 48, 70, ${
              0.65 + clamped * 0.35
            }), inset 0 0 26px rgba(255, 220, 225, 0.45), 0 0 ${46 + clamped * 40}px rgba(0, 229, 255, 0.22)`,
          }}
        >
          {/* Core visor iris */}
          <div className="flex h-12 w-12 items-center justify-center rounded-full border border-cyan-300/40 bg-black/45 backdrop-blur-sm">
            <div
              className="h-3.5 w-3.5 rounded-full bg-white shadow-[0_0_16px_#ff3046,0_0_26px_#00e5ff]"
              style={{
                transform: `scale(${1 + clamped * 0.45})`,
              }}
            />
          </div>
        </div>
      </button>

      {/* State Telemetry Readout */}
      <div className="mt-1 flex flex-col items-center text-center">
        <div className="flex items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${
              state === "listening" || state === "speaking" || state === "meeting"
                ? "bg-[#ff3046] shadow-[0_0_10px_#ff3046]"
                : "bg-cyan-400 shadow-[0_0_10px_#00e5ff]"
            }`}
          />
          <span className={`font-mono text-xs font-semibold tracking-[0.26em] ${meta.accent}`}>
            {meta.label}
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-400">{meta.sub}</p>
      </div>
    </div>
  );
}
