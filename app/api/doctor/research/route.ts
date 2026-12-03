import mongoose from "mongoose";
import { ThinkingLevel } from "@google/genai";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { User, ChatHistory } from "@/models";
import {
  FALLBACK_GEMINI_TEXT_MODELS,
  deduplicateModels,
  formatGeminiUserError,
  getGeminiClient,
  getGeminiModel,
  isGeminiConfigured,
  runWithGeminiModelFallback,
} from "@/lib/ai/gemini";
import { getRelevantKnowledgeContext } from "@/lib/ai/rag";
import {
  type ResearchSource,
  buildResearchRetrievalQuery,
  buildResearchSystemInstruction,
  extractGroundingSources,
  shouldRetryWithoutSearchGrounding,
  supportsThinkingLevel,
} from "@/lib/ai/researchGrounding";

export const maxDuration = 60;

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_CONTEXT_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 5000;

type ResearchMessage = { role: "user" | "assistant"; content: string; sources?: ResearchSource[] };
type ResearchImage = { mimeType: "image/jpeg" | "image/png" | "image/webp"; data: string };

function parseImage(value: unknown): ResearchImage | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new Error("Upload a JPEG, PNG, or WebP image.");
  const match = value.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/i);
  if (!match) throw new Error("Upload a JPEG, PNG, or WebP image.");
  const bytes = Buffer.from(match[2], "base64");
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new Error("Image must be 3 MB or smaller.");
  }
  return { mimeType: match[1].toLowerCase() as ResearchImage["mimeType"], data: match[2] };
}

async function generateGeminiAnswer(
  messages: ResearchMessage[],
  image: ResearchImage | null,
  kbContext: string,
  candidateModels: string[]
): Promise<{ text: string; model: string; sources: ResearchSource[]; searchGrounded: boolean }> {
  const ai = getGeminiClient(35_000);
  const historyContents = messages.slice(0, -1).map((message) => ({
    role: message.role === "assistant" ? ("model" as const) : ("user" as const),
    parts: [{ text: message.content }],
  }));

  const lastMessage = messages[messages.length - 1];
  const latestParts = image
    ? [
        { text: lastMessage.content || "Please analyze observable dermatologic features in this clinical image." },
        { inlineData: { mimeType: image.mimeType, data: image.data } },
      ]
    : [{ text: lastMessage.content }];

  const contents = [
    ...historyContents,
    { role: "user" as const, parts: latestParts },
  ];

  const groundedInstruction = buildResearchSystemInstruction({
    kbContext,
    hasImage: Boolean(image),
    searchGrounded: true,
  });

  try {
    const { result: response, model } = await runWithGeminiModelFallback(candidateModels, (modelName) =>
      ai.models.generateContent({
        model: modelName,
        contents,
        config: {
          systemInstruction: groundedInstruction,
          tools: [{ googleSearch: {} }],
          ...(supportsThinkingLevel(modelName)
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH } }
            : {}),
        },
      })
    );

    const sources = extractGroundingSources(response);
    return {
      text: response.text ?? "",
      model,
      sources,
      searchGrounded: sources.length > 0,
    };
  } catch (error) {
    if (!shouldRetryWithoutSearchGrounding(error)) {
      throw error;
    }

    const fallbackInstruction = buildResearchSystemInstruction({
      kbContext,
      hasImage: Boolean(image),
      searchGrounded: false,
    });

    const { result: response, model } = await runWithGeminiModelFallback(candidateModels, (modelName) =>
      ai.models.generateContent({
        model: modelName,
        contents,
        config: {
          systemInstruction: fallbackInstruction,
          ...(supportsThinkingLevel(modelName)
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH } }
            : {}),
        },
      })
    );

    return {
      text: response.text ?? "",
      model,
      sources: [],
      searchGrounded: false,
    };
  }
}

export async function POST(req: Request) {
  try {
    const { userId } = await auth();
    if (!userId) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    if (!isGeminiConfigured()) {
      return NextResponse.json(
        { ok: false, error: "Gemini is not configured. Add GEMINI_API_KEY to the server environment.", retryable: false },
        { status: 503 }
      );
    }

    const body = await req.json();
    const conversationId = typeof body.conversationId === "string" ? body.conversationId : null;
    const latestContent = typeof body.message === "string"
      ? body.message
      : Array.isArray(body.messages) && body.messages[body.messages.length - 1]?.role === "user"
        ? body.messages[body.messages.length - 1]?.content
        : undefined;

    if (typeof latestContent !== "string") {
      return NextResponse.json({ ok: false, error: "Your latest research message is missing or invalid." }, { status: 400 });
    }
    if (latestContent.length > MAX_MESSAGE_CHARS) {
      return NextResponse.json({ ok: false, error: "Keep each research message under 5,000 characters." }, { status: 400 });
    }

    let image: ResearchImage | null;
    try {
      image = parseImage(body.image);
    } catch (error) {
      return NextResponse.json(
        { ok: false, error: error instanceof Error ? error.message : "Invalid image upload." },
        { status: 400 }
      );
    }

    await connectDB();
    const userDoc = await User.findOne({ clerkId: userId }).lean();
    if (!userDoc || userDoc.role !== "doctor") {
      return NextResponse.json(
        { ok: false, error: "Only doctors can use the research assistant" },
        { status: 403 }
      );
    }

    let savedConversation: any = null;
    if (conversationId) {
      if (!mongoose.Types.ObjectId.isValid(conversationId)) {
        return NextResponse.json({ ok: false, error: "This chat could not be found. Refresh chat history and try again." }, { status: 400 });
      }
      savedConversation = await ChatHistory.findOne({
        _id: new mongoose.Types.ObjectId(conversationId),
        user_id: userDoc._id,
        role: "doctor",
      } as any).lean();
      if (!savedConversation) {
        return NextResponse.json({ ok: false, error: "This chat was not found in your history." }, { status: 404 });
      }
    }

    // Load trusted history from MongoDB. Never rely on the browser to provide
    // or reconstruct the prior conversation context.
    const storedHistory: ResearchMessage[] = (savedConversation?.messages || []).flatMap((message: any) => {
      if (
        (message.role !== "user" && message.role !== "assistant") ||
        typeof message.content !== "string" ||
        message.content.length > MAX_MESSAGE_CHARS
      ) return [];
      return [{ role: message.role as "user" | "assistant", content: message.content }];
    });

    const latestUserMessage: ResearchMessage = { role: "user", content: latestContent };
    const recentHistory = storedHistory.slice(-MAX_CONTEXT_MESSAGES);
    if (recentHistory[0]?.role === "assistant") recentHistory.shift();
    const messages: ResearchMessage[] = [...recentHistory, latestUserMessage];

    const retrievalQuery = buildResearchRetrievalQuery(latestContent, recentHistory);
    const kbContext = await getRelevantKnowledgeContext(retrievalQuery, 5);

    const candidateModels = deduplicateModels(getGeminiModel(), FALLBACK_GEMINI_TEXT_MODELS);
    const {
      text: responseText,
      model: resolvedModel,
      sources,
      searchGrounded,
    } = await generateGeminiAnswer(messages, image, kbContext, candidateModels);

    if (!responseText) {
      return NextResponse.json(
        { ok: false, error: "The research service returned an empty response.", retryable: true },
        { status: 502 }
      );
    }

    const title = (savedConversation?.title || latestContent.slice(0, 60) || "Research conversation").trim();
    const assistantRecord = { role: "assistant", content: responseText, sources };

    if (savedConversation) {
      await ChatHistory.updateOne(
        { _id: savedConversation._id, user_id: userDoc._id, role: "doctor" } as any,
        {
          $push: {
            messages: {
              $each: [
                { role: "user", content: latestContent },
                assistantRecord,
              ],
            },
          },
        }
      );

      return NextResponse.json({
        ok: true,
        response: responseText,
        sources,
        grounded: {
          search: searchGrounded,
          knowledgeBase: Boolean(kbContext),
        },
        conversationId: savedConversation._id.toString(),
        title,
        pinned: Boolean(savedConversation.pinned),
        provider: "gemini",
        model: resolvedModel,
      });
    }

    const newChat = await ChatHistory.create({
      user_id: userDoc._id,
      role: "doctor",
      title,
      messages: [
        { role: "user", content: latestContent },
        assistantRecord,
      ],
    } as any);

    return NextResponse.json({
      ok: true,
      response: responseText,
      sources,
      grounded: {
        search: searchGrounded,
        knowledgeBase: Boolean(kbContext),
      },
      conversationId: newChat._id.toString(),
      title,
      pinned: false,
      provider: "gemini",
      model: resolvedModel,
    });
  } catch (error: any) {
    console.error("[DOCTOR RESEARCH] Error:", error?.message || String(error));
    const formatted = formatGeminiUserError(
      error,
      "The research service could not process your request."
    );
    return NextResponse.json(
      {
        ok: false,
        error: formatted.message,
        retryable: formatted.status === 429 || formatted.status >= 500,
      },
      { status: formatted.status >= 500 ? 502 : formatted.status }
    );
  }
}

export async function GET() {
  try {
    const { userId } = await auth();
    if (!userId) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    await connectDB();
    const userDoc = await User.findOne({ clerkId: userId }).lean();
    if (!userDoc || userDoc.role !== "doctor") {
      return NextResponse.json({ ok: false, error: "Only doctors can access research history" }, { status: 403 });
    }

    const conversations = await ChatHistory.find({ user_id: userDoc._id, role: "doctor" } as any)
      .sort({ pinned: -1, updated_at: -1 })
      .limit(50)
      .lean();

    return NextResponse.json({
      ok: true,
      conversations: conversations.map((c) => ({
        id: c._id.toString(),
        title: c.title,
        pinned: Boolean((c as any).pinned),
        messages: c.messages || [],
        updatedAt: c.updated_at,
      })),
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Failed to load chat history" },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const { userId } = await auth();
    if (!userId) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    const body = await req.json();
    if (typeof body.id !== "string" || !mongoose.Types.ObjectId.isValid(body.id) || typeof body.pinned !== "boolean") {
      return NextResponse.json({ ok: false, error: "A valid chat id and pinned value are required." }, { status: 400 });
    }
    await connectDB();
    const userDoc = await User.findOne({ clerkId: userId }).lean();
    if (!userDoc || userDoc.role !== "doctor") return NextResponse.json({ ok: false, error: "Only doctors can manage research chats." }, { status: 403 });
    const result = await ChatHistory.updateOne({ _id: body.id, user_id: userDoc._id, role: "doctor" } as any, { $set: { pinned: body.pinned } });
    if (!result.matchedCount) return NextResponse.json({ ok: false, error: "Chat not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not update this chat." }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { userId } = await auth();
    if (!userId) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    const id = new URL(req.url).searchParams.get("id");
    if (!id || !mongoose.Types.ObjectId.isValid(id)) return NextResponse.json({ ok: false, error: "A valid chat id is required." }, { status: 400 });
    await connectDB();
    const userDoc = await User.findOne({ clerkId: userId }).lean();
    if (!userDoc || userDoc.role !== "doctor") return NextResponse.json({ ok: false, error: "Only doctors can manage research chats." }, { status: 403 });
    const result = await ChatHistory.deleteOne({ _id: id, user_id: userDoc._id, role: "doctor" } as any);
    if (!result.deletedCount) return NextResponse.json({ ok: false, error: "Chat not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not delete this chat." }, { status: 500 });
  }
}
