import test from "node:test";
import assert from "node:assert/strict";
import {
  buildResearchRetrievalQuery,
  buildResearchSystemInstruction,
  extractGroundingSources,
  shouldRetryWithoutSearchGrounding,
  supportsThinkingLevel,
} from "../../lib/ai/researchGrounding";
import {
  getNigerianVoiceProfile,
  pickBestBrowserNigerianVoice,
  prepareTextForSpeech,
} from "../../lib/ai/voiceUtils";
import { getKeywordFallbackContext } from "../../lib/ai/rag";

test("extractGroundingSources extracts, deduplicates, and filters safe URLs", () => {
  const sources = extractGroundingSources({
    candidates: [
      {
        groundingMetadata: {
          groundingChunks: [
            { web: { uri: "https://www.aad.org/guidelines/atopic", title: "AAD Atopic Dermatitis" } },
            { web: { uri: "https://www.aad.org/guidelines/atopic", title: "Duplicate URL" } },
            { web: { uri: "javascript:alert(1)", title: "Unsafe" } },
            { web: { uri: "https://www.bad.org.uk/melasma" } },
          ],
        },
      },
    ],
  });

  assert.equal(sources.length, 2);
  assert.deepEqual(sources[0], {
    title: "AAD Atopic Dermatitis",
    url: "https://www.aad.org/guidelines/atopic",
  });
  assert.deepEqual(sources[1], {
    title: "bad.org.uk",
    url: "https://www.bad.org.uk/melasma",
  });
});

test("supportsThinkingLevel enables thinking only for Gemini 3 and Gemini 4 models", () => {
  assert.equal(supportsThinkingLevel("gemini-4-hydrogen"), true);
  assert.equal(supportsThinkingLevel("gemini-3.1-flash-lite"), true);
  assert.equal(supportsThinkingLevel("gemini-2.5-flash"), false);
});

test("shouldRetryWithoutSearchGrounding catches tool-unsupported rejections safely", () => {
  assert.equal(
    shouldRetryWithoutSearchGrounding({ status: 400, message: "google_search tool is not supported" }),
    true
  );
  assert.equal(
    shouldRetryWithoutSearchGrounding({ status: 429, message: "RESOURCE_EXHAUSTED" }),
    false
  );
});

test("buildResearchRetrievalQuery enriches short follow-ups with recent user context", () => {
  const expanded = buildResearchRetrievalQuery("Is it safe in pregnancy?", [
    { role: "user", content: "First-line treatment for tinea corporis" },
    { role: "assistant", content: "Topical terbinafine..." },
  ]);
  assert.match(expanded, /tinea corporis/i);
  assert.match(expanded, /pregnancy/i);
});

test("buildResearchSystemInstruction embeds KB context, image protocol, and Fitzpatrick guidance", () => {
  const prompt = buildResearchSystemInstruction({
    kbContext: "- **[Contact Dermatitis]**: Barrier creams protect skin.",
    hasImage: true,
    searchGrounded: true,
  });
  assert.match(prompt, /Fitzpatrick IV-VI/i);
  assert.match(prompt, /Barrier creams protect skin/i);
  assert.match(prompt, /Clinical Image Analysis Protocol/i);
});

test("prepareTextForSpeech cleans markdown and expands Nigerian clinical abbreviations", () => {
  const spoken = prepareTextForSpeech(
    "### Plan\n- Give **Prednisolone 20mg PO OD** for 5 days (₦5,000). See [BAD](https://bad.org.uk)."
  );
  assert.ok(!spoken.includes("#"));
  assert.ok(!spoken.includes("**"));
  assert.ok(!spoken.includes("https://"));
  assert.match(spoken, /20 milligrams/);
  assert.match(spoken, /by mouth/);
  assert.match(spoken, /once daily/);
  assert.match(spoken, /5,000 Naira/);
});

test("Nigerian voice profiles and browser fallback prioritize Nigerian/deep English voices", () => {
  const defaultProfile = getNigerianVoiceProfile();
  assert.equal(defaultProfile.id, "nigerian_bold_male");
  assert.equal(defaultProfile.voiceName, "Charon");
  assert.match(defaultProfile.stylePrompt, /Nigerian/i);

  const female = getNigerianVoiceProfile("nigerian_bold_female");
  assert.equal(female.voiceName, "Kore");

  const picked = pickBestBrowserNigerianVoice([
    { lang: "en-US", name: "Generic US" },
    { lang: "en-GB", name: "Google UK English Male" },
    { lang: "en-NG", name: "Microsoft Abeo Online (Natural) - English (Nigeria)" },
  ]);
  assert.equal(picked?.lang, "en-NG");
});

test("enhanced rag scoring retrieves melasma or eczema guidance accurately", () => {
  const eczema = getKeywordFallbackContext("latest management guidelines for contact dermatitis", 3);
  assert.match(eczema, /Contact Dermatitis/i);
});
