import { NextRequest, NextResponse } from "next/server";

const FALLBACK_PREMADE_VOICE_ID = "JBFqnCBsd6RMkjVDRZzb";

async function streamFromElevenLabs(apiKey: string, voiceId: string, text: string) {
  const elevenUrl = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
    voiceId
  )}/stream?optimize_streaming_latency=3&output_format=mp3_44100_128`;

  return fetch(elevenUrl, {
    method: "POST",
    headers: {
      "xi-api-key": apiKey,
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
    },
    body: JSON.stringify({
      text: text.slice(0, 2500),
      model_id: "eleven_multilingual_v2",
      voice_settings: {
        stability: 0.45,
        similarity_boost: 0.82,
        style: 0.35,
        use_speaker_boost: true,
      },
    }),
  });
}

export async function POST(req: NextRequest) {
  try {
    const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
    const voiceId = process.env.ELEVENLABS_VOICE_ID?.trim();

    if (
      !apiKey ||
      !voiceId ||
      apiKey.startsWith("your_") ||
      apiKey.startsWith("paste_") ||
      voiceId.startsWith("your_") ||
      voiceId.startsWith("paste_")
    ) {
      return NextResponse.json(
        {
          code: "TTS_NOT_CONFIGURED",
          error: "ELEVENLABS_API_KEY or ELEVENLABS_VOICE_ID is not configured.",
        },
        { status: 503 }
      );
    }

    const body = (await req.json()) as { text?: string };
    const text = (body.text || "").trim();
    if (!text) {
      return NextResponse.json({ error: "Text is required." }, { status: 400 });
    }

    let usedFallback = false;
    let upstream = await streamFromElevenLabs(apiKey, voiceId, text);

    if (upstream.status === 402 && voiceId !== FALLBACK_PREMADE_VOICE_ID) {
      await upstream.body?.cancel().catch(() => undefined);
      usedFallback = true;
      upstream = await streamFromElevenLabs(apiKey, FALLBACK_PREMADE_VOICE_ID, text);
    }

    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => "ElevenLabs stream failed");
      return NextResponse.json({ error: errText }, { status: upstream.status || 502 });
    }

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "Transfer-Encoding": "chunked",
        ...(usedFallback ? { "X-Ultron-Voice-Fallback": FALLBACK_PREMADE_VOICE_ID } : {}),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "ElevenLabs TTS streaming error.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
