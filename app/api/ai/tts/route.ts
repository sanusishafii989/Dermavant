import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { User } from "@/models";
import {
  FALLBACK_GEMINI_TTS_MODELS,
  deduplicateModels,
  formatGeminiUserError,
  getGeminiTtsClient,
  getGeminiTtsModel,
  isGeminiConfigured,
  runWithGeminiModelFallback,
} from "@/lib/ai/gemini";
import { getNigerianVoiceProfile, prepareTextForSpeech } from "@/lib/ai/voiceUtils";

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    if (!isGeminiConfigured()) {
      return NextResponse.json(
        { ok: false, error: "Gemini is not configured. Add GEMINI_API_KEY to the server environment." },
        { status: 503 }
      );
    }

    await connectDB();
    const userDoc = await User.findOne({ clerkId: userId }).lean();
    if (!userDoc || !["patient", "doctor", "partner", "admin"].includes(userDoc.role)) {
      return NextResponse.json({ ok: false, error: "Account not found." }, { status: 404 });
    }

    const body = (await req.json()) as { text?: unknown; voiceProfile?: unknown };
    const rawText = typeof body?.text === "string" ? body.text : "";
    const spokenText = prepareTextForSpeech(rawText, 1200);
    if (!spokenText) {
      return NextResponse.json({ ok: false, error: "Speech text is required." }, { status: 400 });
    }

    const profile = getNigerianVoiceProfile(
      typeof body?.voiceProfile === "string" ? body.voiceProfile : null
    );

    const ttsAi = getGeminiTtsClient(25_000);
    const candidateModels = deduplicateModels(getGeminiTtsModel(), FALLBACK_GEMINI_TTS_MODELS);

    const { result, model } = await runWithGeminiModelFallback(candidateModels, (modelName) =>
      ttsAi.models.generateContent({
        model: modelName,
        contents: [
          {
            role: "user",
            parts: [
              {
                text: spokenText,
                speechMetadata: {
                  style: profile.stylePrompt,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: profile.voiceName },
            },
          },
        },
      })
    );

    const inlineAudio = result.candidates?.[0]?.content?.parts?.find(
      (part) => Boolean(part.inlineData?.data)
    )?.inlineData;

    if (!inlineAudio?.data) {
      return NextResponse.json(
        { ok: false, error: "Voice synthesis returned empty audio." },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      audioBase64: inlineAudio.data,
      mimeType: inlineAudio.mimeType || "audio/wav",
      model,
      voiceProfile: profile.id,
      voiceName: profile.voiceName,
    });
  } catch (error) {
    console.error("[AI TTS] Speech synthesis failed:", error);
    const formatted = formatGeminiUserError(
      error,
      "Unable to generate Nigerian voice audio right now."
    );
    return NextResponse.json({ ok: false, error: formatted.message }, { status: formatted.status });
  }
}
