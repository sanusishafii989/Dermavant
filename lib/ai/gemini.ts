import { GoogleGenAI } from "@google/genai";

export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
export const DEFAULT_GEMINI_EMBEDDING_MODEL = "gemini-embedding-2";
export const DEFAULT_GEMINI_TRANSCRIBE_MODEL = "gemini-3.5-transcribe";
export const DEFAULT_GEMINI_TTS_MODEL = "gemini-3.8-flash-tts";

export const FALLBACK_GEMINI_TEXT_MODELS = [
  "gemini-4-hydrogen",
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash",
] as const;

export const FALLBACK_GEMINI_TRANSCRIBE_MODELS = [
  "gemini-3.5-transcribe",
  "gemini-4-hydrogen",
  "gemini-3.1-flash-lite",
  "gemini-2.5-flash",
] as const;

export const FALLBACK_GEMINI_TTS_MODELS = [
  "gemini-3.8-flash-tts",
  "gemini-3.8-flash-lite-tts",
] as const;

export const FALLBACK_GEMINI_EMBEDDING_MODELS = [
  "gemini-embedding-2",
  "gemini-embedding-001",
  "text-embedding-004",
] as const;

export function getGeminiApiKey(): string | undefined {
  const key = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
  return key || undefined;
}

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export function getGeminiEmbeddingModel(): string {
  return process.env.GEMINI_EMBEDDING_MODEL?.trim() || DEFAULT_GEMINI_EMBEDDING_MODEL;
}

export function getGeminiTranscribeModel(): string {
  return process.env.GEMINI_TRANSCRIBE_MODEL?.trim() || DEFAULT_GEMINI_TRANSCRIBE_MODEL;
}

export function getGeminiTtsModel(): string {
  return process.env.GEMINI_TTS_MODEL?.trim() || DEFAULT_GEMINI_TTS_MODEL;
}

export function isGeminiConfigured(): boolean {
  return Boolean(getGeminiApiKey());
}

export function getGeminiClient(timeoutMs = 15_000): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error("Gemini is not configured. Add GEMINI_API_KEY to the server environment.");
  }

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      // Avoid the SDK's default multi-minute retry window. The app owns the
      // fallback sequence below so users get a bounded response time.
      timeout: timeoutMs,
      retryOptions: { attempts: 1 },
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export function getGeminiTtsClient(timeoutMs = 25_000): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error("Gemini is not configured. Add GEMINI_API_KEY to the server environment.");
  }

  return new GoogleGenAI({
    apiKey,
    // speechMetadata and speechConfig require v1beta on @google/genai >= 3.0.0.
    apiVersion: "v1beta",
    httpOptions: {
      timeout: timeoutMs,
      retryOptions: { attempts: 1 },
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export function isModelNotFoundError(error: any): boolean {
  const status = Number(error?.status ?? error?.code);
  const message = String(error?.message || "").toLowerCase();
  if (status === 404) return true;
  return (
    message.includes("not_found") ||
    message.includes("is not found") ||
    message.includes("not supported for generatecontent") ||
    message.includes("not supported for embedcontent") ||
    message.includes("does not exist")
  );
}

export function deduplicateModels(primary: string, fallbacks: readonly string[]): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const name of [primary, ...fallbacks]) {
    const clean = name.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      ordered.push(clean);
    }
  }
  return ordered;
}

export async function runWithGeminiModelFallback<T>(
  candidateModels: string[],
  operation: (modelName: string) => Promise<T>
): Promise<{ result: T; model: string }> {
  let lastError: unknown;
  // Bound one user request to the selected model plus one compatible fallback.
  const modelsToTry = candidateModels.slice(0, 2);

  for (let i = 0; i < modelsToTry.length; i += 1) {
    const modelName = modelsToTry[i];
    try {
      const result = await operation(modelName);
      return { result, model: modelName };
    } catch (error) {
      lastError = error;
      const status = Number((error as any)?.status ?? (error as any)?.code);
      const message = String((error as any)?.message || "").toLowerCase();
      const transient = status === 408 || status === 429 || status >= 500 ||
        message.includes("timeout") || message.includes("unavailable") || message.includes("rate limit") || message.includes("resource_exhausted");
      if ((isModelNotFoundError(error) || transient) && i < modelsToTry.length - 1) {
        continue;
      }
      throw error;
    }
  }

  throw lastError;
}

export function formatGeminiUserError(
  error: unknown,
  fallbackMessage = "Unable to complete the consultation right now. Please try again."
): { status: number; message: string } {
  const errObj = error as { status?: number | string; code?: number | string; message?: string };
  const status = Number(errObj?.status ?? errObj?.code);
  const rawMessage = String(errObj?.message || "");
  const lower = rawMessage.toLowerCase();

  if (rawMessage.startsWith("Gemini is not configured")) {
    return { status: 503, message: rawMessage };
  }

  if (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    lower.includes("api_key_invalid") ||
    lower.includes("api key not valid") ||
    lower.includes("permission_denied") ||
    lower.includes("permission denied")
  ) {
    return {
      status: 502,
      message: "Gemini API key was rejected. Check GEMINI_API_KEY in your server environment variables.",
    };
  }

  if (
    status === 429 ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota") ||
    lower.includes("rate limit")
  ) {
    return {
      status: 429,
      message: "Gemini rate limit reached for this free-tier key. Please wait a moment and try again.",
    };
  }

  if (isModelNotFoundError(error)) {
    return {
      status: 502,
      message: "The configured Gemini model is not available for this API key. Remove custom GEMINI_MODEL overrides or verify model access.",
    };
  }

  return { status: 500, message: fallbackMessage };
}
