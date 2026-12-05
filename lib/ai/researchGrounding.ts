export interface ResearchSource {
  title: string;
  url: string;
}

export function supportsThinkingLevel(modelName: string): boolean {
  const clean = modelName.trim().toLowerCase();
  return clean.startsWith("gemini-3") || clean.startsWith("gemini-4");
}

export function shouldRetryWithoutSearchGrounding(error: unknown): boolean {
  const errObj = error as { status?: number | string; code?: number | string; message?: string };
  const status = Number(errObj?.status ?? errObj?.code);
  const msg = String(errObj?.message || "").toLowerCase();
  if (status !== 400 && status !== 404 && !msg.includes("google_search") && !msg.includes("googlesearch")) {
    return false;
  }
  return (
    msg.includes("tool") ||
    msg.includes("search") ||
    msg.includes("grounding") ||
    msg.includes("invalid_argument") ||
    msg.includes("not supported")
  );
}

export function extractGroundingSources(response: unknown, maxSources = 6): ResearchSource[] {
  const res = response as {
    candidates?: Array<{
      groundingMetadata?: {
        groundingChunks?: Array<{
          web?: {
            uri?: unknown;
            title?: unknown;
          };
        }>;
      };
    }>;
  };
  const chunks = res?.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];

  const seen = new Set<string>();
  const sources: ResearchSource[] = [];

  for (const chunk of chunks) {
    const rawUri = typeof chunk?.web?.uri === "string" ? chunk.web.uri.trim() : "";
    if (!/^https?:\/\//i.test(rawUri)) continue;
    if (seen.has(rawUri)) continue;
    seen.add(rawUri);

    let fallbackHost = rawUri;
    try {
      fallbackHost = new URL(rawUri).hostname.replace(/^www\./i, "");
    } catch {
      // keep rawUri
    }

    const rawTitle = typeof chunk?.web?.title === "string" ? chunk.web.title.trim() : "";
    sources.push({
      title: rawTitle || fallbackHost,
      url: rawUri,
    });

    if (sources.length >= maxSources) break;
  }

  return sources;
}

export function buildResearchRetrievalQuery(
  latestContent: string,
  recentHistory: Array<{ role: "user" | "assistant"; content: string }>
): string {
  const cleanLatest = latestContent.trim();
  if (cleanLatest.length >= 75) return cleanLatest;
  const previousUserTurns = recentHistory
    .filter((msg) => msg.role === "user")
    .slice(-2)
    .map((msg) => msg.content.trim())
    .filter(Boolean);
  return [...previousUserTurns, cleanLatest].join(" ").trim();
}

export function buildResearchSystemInstruction(params: {
  kbContext?: string;
  hasImage: boolean;
  searchGrounded: boolean;
}): string {
  const kbBlock = params.kbContext?.trim()
    ? `\nCurated Aetheris Health Clinical Reference (prioritize and cross-check alongside evidence-based guidelines):\n${params.kbContext.trim()}\n`
    : "";

  const searchRule = params.searchGrounded
    ? "- Live Google Search grounding is enabled for this request. Anchor guideline versions, consensus treatments, and drug interactions in current peer-reviewed sources (AAD, BAD, EDF, WHO EML, Cochrane, Nigeria STG) retrieved from grounding, and never extrapolate beyond verified evidence."
    : "- Live search grounding is unavailable for this fallback call; rely strictly on established dermatological evidence and state clearly if current guideline updates or drug monographs should be verified against primary sources.";

  const imageRule = params.hasImage
    ? "\nClinical Image Analysis Protocol:\n- Inspect and describe primary & secondary lesion morphology, border/configuration, color tones (especially violaceous, hyperpigmented, or subtle erythema on Fitzpatrick IV-VI skin), distribution, and photo/lighting limitations first.\n- Provide ranked differentials with distinguishing bedside/diagnostic workup (e.g., KOH prep, Wood's lamp, dermoscopy, skin biopsy) rather than claiming a definitive diagnosis from a single photo alone."
    : "";

  return `You are Aetheris Health Clinical Research AI, a senior specialist-level dermatology and clinical pharmacology research assistant supporting licensed physicians (with strong relevance to Nigerian and West African clinical practice).

Conversation behavior:
- Answer the clinician's latest question directly and stay tightly on its clinical topic. Resolve follow-up pronouns ("it", "that regimen", "second-line") using recent conversation turns.
- When the clinician corrects or challenges a clinical point, acknowledge it directly and verify from first principles.

Clinical precision & evidence standards:
- Skin-of-Color Accuracy (Fitzpatrick IV-VI): Explicitly account for how inflammation, erythema, vascularity, post-inflammatory hyperpigmentation (PIH), hypopigmentation, and keloidal scarring present in darker skin tones, as well as common regional considerations (e.g., topical steroid misuse / tinea incognito, hydroquinone or mercury exogenous ochronosis, tropical infectious differentials).
- Structured Clinical Output: For management, differential diagnosis, or pharmacology questions, organize concisely into clear sections when helpful: **Direct Clinical Answer**, **Differential / Key Clinical Cues**, **Evidence-Based Management (First-line, Alternatives, Dosing/Duration principles)**, **Contraindications, Interactions & Monitoring**, and **Red Flags / Specialist Referral**. For brief follow-ups, respond concisely without forced boilerplate.
- Separate high-certainty consensus evidence from limited, off-label, or conflicting data. Never invent trial names, guideline years, statistics, or URLs.
${searchRule}
- Include a single concise reminder to confirm patient-specific dosing and contraindications against primary prescribing references when giving therapeutic guidance.${kbBlock}${imageRule}`;
}
