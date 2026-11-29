import knowledgeBase from "@/knowledge_base-1.json";
export type KnowledgeChunk = {
  id: string;
  condition: string;
  category: string;
  text: string;
  embedding?: number[];
};

export function normalizeKnowledgeBase(raw: unknown): KnowledgeChunk[] {
  if (Array.isArray(raw)) {
    return raw
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item, idx) => ({
        id: String(item.id || `kb_${idx + 1}`),
        condition: String(item.condition || "General Dermatology").trim(),
        category: String(item.category || "guidance").replace(/_/g, " ").trim(),
        text: Array.isArray(item.content)
          ? item.content.map(String).join("; ")
          : String(item.content ?? item.text ?? "").trim(),
      }))
      .filter((chunk) => chunk.text.length > 0);
  }

  if (raw && typeof raw === "object") {
    return Object.entries(raw as Record<string, unknown>)
      .map(([key, value], idx) => ({
        id: `kb_${idx + 1}`,
        condition: "Dermatology Reference",
        category: key.replace(/_/g, " ").trim(),
        text: Array.isArray(value) ? value.map(String).join("; ") : String(value ?? "").trim(),
      }))
      .filter((chunk) => chunk.text.length > 0);
  }

  return [];
}

export function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (!vecA || !vecB || vecA.length === 0 || vecA.length !== vecB.length) return 0;
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i += 1) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function getKeywordFallbackContext(symptoms: string, topK = 3, sourceChunks?: KnowledgeChunk[]): string {
  const stopWords = new Set([
    "the", "and", "with", "have", "been", "that", "this", "from", "some",
    "like", "over", "skin", "rash", "for", "are", "was", "has", "not",
  ]);
  const words = symptoms
    .toLowerCase()
    .replace(/[^\w\s]/g, "")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stopWords.has(w));

  if (words.length === 0) return "";

  const chunks = sourceChunks ?? normalizeKnowledgeBase(knowledgeBase);
  const scored = chunks.map((chunk) => {
    const condLower = chunk.condition.toLowerCase();
    const catLower = chunk.category.toLowerCase();
    const fullText = `${condLower} ${catLower} ${chunk.text.toLowerCase()}`;
    let score = 0;
    for (const word of words) {
      if (fullText.includes(word)) score += 1;
      if (catLower.includes(word)) score += 2;
      if (condLower.includes(word)) score += 3;
    }
    return { chunk, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const selected = scored.filter((item) => item.score > 0).slice(0, topK);
  if (selected.length === 0) return "";

  return selected
    .map(({ chunk }) => `- **[${chunk.condition} — ${chunk.category}]**: ${chunk.text}`)
    .join("\n");
}

export async function getRelevantKnowledgeContext(symptoms: string, topK = 3): Promise<string> {
  // Embedding the full reference set at runtime delayed the first consultation
  // and embedding each prompt added another Gemini round trip. The bundled
  // reference set is small enough to retrieve locally with no external call.
  return getKeywordFallbackContext(symptoms, topK);
}
