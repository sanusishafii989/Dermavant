export const SUPPORTED_AUDIO_MIME_TYPES = [
  "audio/webm",
  "audio/mp4",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/ogg",
] as const;

export type SupportedAudioMimeType = (typeof SUPPORTED_AUDIO_MIME_TYPES)[number];

export type NigerianVoiceId =
  | "nigerian_bold_male"
  | "nigerian_chief_male"
  | "nigerian_bold_female";

export interface NigerianVoiceProfile {
  id: NigerianVoiceId;
  voiceName: "Charon" | "Fenrir" | "Kore";
  label: string;
  shortLabel: string;
  stylePrompt: string;
}

export const DEFAULT_NIGERIAN_VOICE_ID: NigerianVoiceId = "nigerian_bold_male";

export const NIGERIAN_VOICE_PROFILES: Record<NigerianVoiceId, NigerianVoiceProfile> = {
  nigerian_bold_male: {
    id: "nigerian_bold_male",
    voiceName: "Charon",
    label: "Dr. Tunde · Bold Nigerian Male",
    shortLabel: "Dr. Tunde (Bold NG)",
    stylePrompt:
      "Bold, deep, authoritative Nigerian English medical specialist voice with authentic West African cadence, rich chest resonance, crisp diction, and confident clinical pacing.",
  },
  nigerian_chief_male: {
    id: "nigerian_chief_male",
    voiceName: "Fenrir",
    label: "Prof. Bello · Commanding Nigerian",
    shortLabel: "Prof. Bello (Deep NG)",
    stylePrompt:
      "Commanding, bold, resonant Nigerian professor of dermatology voice with expressive West African intonation, strong presence, and clear emphasis on clinical terms.",
  },
  nigerian_bold_female: {
    id: "nigerian_bold_female",
    voiceName: "Kore",
    label: "Dr. Amina · Assured Nigerian Female",
    shortLabel: "Dr. Amina (Bold NG)",
    stylePrompt:
      "Bold, warm, authoritative Nigerian English female consultant voice with poised West African cadence, clear articulation, and assured clinical delivery.",
  },
};

export function getNigerianVoiceProfile(id?: string | null): NigerianVoiceProfile {
  if (id && id in NIGERIAN_VOICE_PROFILES) {
    return NIGERIAN_VOICE_PROFILES[id as NigerianVoiceId];
  }
  return NIGERIAN_VOICE_PROFILES[DEFAULT_NIGERIAN_VOICE_ID];
}

export function normalizeAudioMimeType(rawMime: string | undefined | null): SupportedAudioMimeType | null {
  if (!rawMime || typeof rawMime !== "string") return null;
  const base = rawMime.split(";")[0].trim().toLowerCase();
  if (base === "audio/x-wav") return "audio/wav";
  if (base === "audio/x-m4a" || base === "audio/aac") return "audio/mp4";
  if ((SUPPORTED_AUDIO_MIME_TYPES as readonly string[]).includes(base)) {
    return base as SupportedAudioMimeType;
  }
  return null;
}

export function mergeTranscriptText(existingText: string, dictatedText: string): string {
  const existing = existingText.trim();
  const dictated = dictatedText.trim();
  if (!dictated) return existing;
  if (!existing) return dictated;
  const separator = /[.!?\n]$/.test(existing) ? " " : " ";
  return `${existing}${separator}${dictated}`;
}

export function formatDurationMmSs(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function shouldAutoStopForSilence(params: {
  hasDetectedSpeech: boolean;
  silenceElapsedMs: number;
  silenceThresholdMs?: number;
}): boolean {
  const threshold = params.silenceThresholdMs ?? 3000;
  return params.hasDetectedSpeech && params.silenceElapsedMs >= threshold;
}

export function prepareTextForSpeech(rawText: string, maxChars = 1350): string {
  if (typeof rawText !== "string") return "";

  let cleaned = rawText
    // Replace markdown links [label](url) with label
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, "$1")
    // Strip raw URLs
    .replace(/https?:\/\/\S+/gi, "")
    // Remove code blocks and inline backticks
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    // Turn markdown headings into spoken pauses
    .replace(/^#{1,6}\s*(.+)$/gm, "$1.")
    // Remove list bullets and markdown formatting
    .replace(/^\s*[-*•+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/[*_~>]+/g, "")
    // Normalize Naira currency & common clinical abbreviations for natural voice readout
    .replace(/₦\s*([\d,]+(?:\.\d+)?)/g, "$1 Naira")
    .replace(/(\d+(?:\.\d+)?)\s*mg\b/gi, "$1 milligrams")
    .replace(/(\d+(?:\.\d+)?)\s*mcg\b/gi, "$1 micrograms")
    .replace(/\bPO\b/g, "by mouth")
    .replace(/\bIV\b/g, "intravenous")
    .replace(/\bIM\b/g, "intramuscular")
    .replace(/\bBD\b/g, "twice daily")
    .replace(/\bOD\b/g, "once daily")
    .replace(/\bTID\b/g, "three times daily")
    .replace(/\bQID\b/g, "four times daily")
    .replace(/\bPIH\b/g, "post-inflammatory hyperpigmentation")
    .replace(/\n+/g, ". ")
    .replace(/\.\s*\./g, ".")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (cleaned.length <= maxChars) return cleaned;

  const slice = cleaned.slice(0, maxChars);
  const lastSentenceEnd = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? ")
  );
  if (lastSentenceEnd > Math.floor(maxChars * 0.45)) {
    cleaned = slice.slice(0, lastSentenceEnd + 1).trim();
  } else {
    const lastSpace = slice.lastIndexOf(" ");
    cleaned = `${(lastSpace > 0 ? slice.slice(0, lastSpace) : slice).trim()}.`;
  }
  return cleaned;
}

export function pickBestBrowserNigerianVoice<T extends { lang: string; name: string }>(
  voices: readonly T[]
): T | null {
  if (!Array.isArray(voices) || voices.length === 0) return null;

  const scoreVoice = (voice: T): number => {
    const lang = (voice.lang || "").toLowerCase();
    const name = (voice.name || "").toLowerCase();
    let score = 0;

    if (lang === "en-ng" || name.includes("nigeria") || name.includes("abeo") || name.includes("ezinne")) {
      score += 100;
    } else if (["en-za", "en-ke", "en-gh"].includes(lang) || name.includes("africa")) {
      score += 65;
    } else if (lang === "en-gb" || name.includes("british") || name.includes("uk")) {
      score += 40;
    } else if (lang.startsWith("en")) {
      score += 20;
    } else {
      return -1;
    }

    if (
      name.includes("daniel") ||
      name.includes("george") ||
      name.includes("ryan") ||
      name.includes("arthur") ||
      name.includes("male") ||
      name.includes("natural") ||
      name.includes("google")
    ) {
      score += 12;
    }

    return score;
  };

  let best: T | null = null;
  let bestScore = -1;
  for (const voice of voices) {
    const s = scoreVoice(voice);
    if (s > bestScore) {
      bestScore = s;
      best = voice;
    }
  }
  return best;
}
