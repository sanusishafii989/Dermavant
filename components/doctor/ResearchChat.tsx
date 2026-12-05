"use client";

import { useState, useRef, useEffect } from "react";
import ReactMarkdown from "react-markdown";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import {
  Stethoscope,
  Send,
  Loader2,
  AlertCircle,
  ImagePlus,
  X,
  Mic,
  Square,
  Volume2,
  VolumeX,
  MessageSquarePlus,
  Pin,
  Trash2,
  ExternalLink,
  ShieldCheck,
} from "lucide-react";
import { useVoiceChat } from "@/lib/hooks/useVoiceChat";
import {
  NIGERIAN_VOICE_PROFILES,
  type NigerianVoiceId,
  formatDurationMmSs,
  mergeTranscriptText,
} from "@/lib/ai/voiceUtils";

interface ResearchSource {
  title: string;
  url: string;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sources?: ResearchSource[];
}

interface SavedConversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  updatedAt?: string;
  pinned?: boolean;
}

const SUGGESTED_PROMPTS = [
  "Latest guidelines for managing atopic dermatitis in darker skin types",
  "Differential diagnosis for persistent violaceous or scaly rash on hands",
  "Drug interactions between methotrexate and common NSAIDs",
  "Evidence-based treatments for melasma and steroid-induced tinea incognito",
];

const MAX_RESEARCH_MESSAGE_CHARS = 5000;

async function postResearchMessage(payload: object) {
  const response = await fetch("/api/doctor/research", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  let data: any = {};
  try {
    data = await response.json();
  } catch {
    data = { ok: false, error: "Invalid response from research service." };
  }
  return { response, data };
}

export function ResearchChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<SavedConversation[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [speakingMessageIdx, setSpeakingMessageIdx] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const preVoiceTextRef = useRef("");

  const {
    isListening,
    isTranscribing,
    isSpeaking,
    ttsLoading,
    ttsEnabled,
    voiceProfile,
    setVoiceProfile,
    recordingSeconds,
    audioLevel,
    voiceError,
    clearVoiceError,
    startListening,
    stopListening,
    cancelListening,
    speak,
    stopSpeaking,
    toggleTts,
    speechSupported,
    ttsSupported,
  } = useVoiceChat({
    onTranscript: (liveText) => {
      setInput(mergeTranscriptText(preVoiceTextRef.current, liveText));
    },
    onFinalTranscript: (finalText) => {
      setInput(mergeTranscriptText(preVoiceTextRef.current, finalText));
    },
  });

  useEffect(() => {
    if (!isSpeaking && !ttsLoading) {
      setSpeakingMessageIdx(null);
    }
  }, [isSpeaking, ttsLoading]);

  useEffect(() => {
    const loadHistory = async () => {
      try {
        const res = await fetch("/api/doctor/research");
        const data = await res.json();
        if (data.ok) {
          const saved: SavedConversation[] = (Array.isArray(data.conversations) ? data.conversations : []).flatMap((conversation: any) => {
            if (!conversation || typeof conversation.id !== "string") return [];
            const history: ChatMessage[] = Array.isArray(conversation.messages)
              ? conversation.messages.flatMap((message: any) => {
                if (!message || !["user", "assistant"].includes(message.role) || typeof message.content !== "string") return [];
                const sources: ResearchSource[] = Array.isArray(message.sources)
                  ? message.sources.filter(
                      (s: any) => s && typeof s.title === "string" && typeof s.url === "string"
                    )
                  : [];
                return [{ role: message.role as ChatMessage["role"], content: message.content, sources }];
              })
              : [];
            return [{
              id: conversation.id,
              title: typeof conversation.title === "string" ? conversation.title : "Research conversation",
              messages: history,
              updatedAt: conversation.updatedAt,
              pinned: Boolean(conversation.pinned),
            }];
          });
          setConversations(saved);
          if (saved.length === 0) return;
          const latest = saved[0];
          setConversationId(latest.id);
          setMessages(latest.messages);
        }
      } catch {
        // silent — start fresh
      } finally {
        setHistoryLoading(false);
      }
    };
    void loadHistory();
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  const sendMessage = async (text?: string, image?: string) => {
    const content = (text || input).trim();
    if ((!content && !image) || loading) return;
    if (content.length > MAX_RESEARCH_MESSAGE_CHARS) {
      setError("Keep each research message under 5,000 characters.");
      return;
    }

    const userMsg: ChatMessage = { role: "user", content: content || "Please analyze this image." };
    const newMessages: ChatMessage[] = [...messages, userMsg];
    setMessages(newMessages);
    setInput("");
    setSelectedImage(null);
    setLoading(true);
    setError("");
    clearVoiceError();

    try {
      const { data } = await postResearchMessage({
        message: userMsg.content,
        image: image || undefined,
        conversationId: conversationId || undefined,
      });

      if (data.ok) {
        const responseText = data.response;
        const responseSources: ResearchSource[] = Array.isArray(data.sources) ? data.sources : [];
        const savedId = typeof data.conversationId === "string" ? data.conversationId : conversationId;
        const savedTitle = typeof data.title === "string" ? data.title : userMsg.content.slice(0, 60);
        const completedMessages = [
          ...newMessages,
          { role: "assistant" as const, content: responseText, sources: responseSources },
        ];
        if (savedId) {
          setConversationId(savedId);
          setConversations((current) => {
            const updated = current.filter((item) => item.id !== savedId);
            return [
              { id: savedId, title: savedTitle, messages: completedMessages, updatedAt: new Date().toISOString() },
              ...updated,
            ];
          });
        }
        setMessages(completedMessages);
        if (ttsEnabled) {
          setSpeakingMessageIdx(completedMessages.length - 1);
          void speak(responseText);
        }
      } else {
        const errMsg = typeof data.error === "string" ? data.error : "Failed to get response";
        setError(errMsg);
      }
    } catch {
      setError("Failed to connect to research assistant");
    } finally {
      setLoading(false);
    }
  };

  const startNewConversation = () => {
    if (loading) return;
    stopSpeaking();
    setConversationId(null);
    setMessages([]);
    setInput("");
    setSelectedImage(null);
    setError("");
    clearVoiceError();
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const openConversation = (conversation: SavedConversation) => {
    if (loading) return;
    stopSpeaking();
    setConversationId(conversation.id);
    setMessages(conversation.messages);
    setInput("");
    setSelectedImage(null);
    setError("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const togglePinned = async (conversation: SavedConversation) => {
    const pinned = !conversation.pinned;
    const response = await fetch("/api/doctor/research", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: conversation.id, pinned }),
    });
    const data = await response.json();
    if (!response.ok || !data.ok) {
      setError(data.error || "Could not update this chat.");
      return;
    }
    setConversations((items) =>
      items
        .map((item) => (item.id === conversation.id ? { ...item, pinned } : item))
        .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
    );
  };

  const deleteConversation = async (conversation: SavedConversation) => {
    const response = await fetch(`/api/doctor/research?id=${encodeURIComponent(conversation.id)}`, { method: "DELETE" });
    const data = await response.json();
    if (!response.ok || !data.ok) {
      setError(data.error || "Could not delete this chat.");
      return;
    }
    setConversations((items) => items.filter((item) => item.id !== conversation.id));
    if (conversationId === conversation.id) startNewConversation();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(undefined, selectedImage || undefined);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Please upload a JPEG, PNG, or WebP image.");
      e.target.value = "";
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setError("Please choose an image that is 3 MB or smaller.");
      e.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setError("");
      setSelectedImage(reader.result as string);
    };
    reader.onerror = () => setError("The image could not be opened. Please choose another file.");
    reader.readAsDataURL(file);
  };

  const handleMicClick = () => {
    if (isListening) {
      stopListening();
    } else if (!isTranscribing) {
      preVoiceTextRef.current = input;
      clearVoiceError();
      void startListening();
    }
  };

  const handleMessageSpeak = (idx: number, content: string) => {
    if (speakingMessageIdx === idx && (isSpeaking || ttsLoading)) {
      stopSpeaking();
      setSpeakingMessageIdx(null);
      return;
    }
    setSpeakingMessageIdx(idx);
    void speak(content, { force: true });
  };

  const meterBars = [0.45, 0.75, 1.0, 0.8, 0.5];

  return (
    <div className="flex min-h-[68dvh] h-[calc(100dvh-13.5rem)] lg:h-[calc(100dvh-11rem)] flex-col gap-3 sm:gap-4">
      <Card className="shrink-0 p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-500/10 text-accent-cyan">
              <Stethoscope className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold text-primary">AI Medical Research Assistant</h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-teal-500/10 px-2 py-0.5 text-[11px] font-medium text-accent-cyan">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  Live Search + Derm KB
                </span>
              </div>
              <p className="truncate text-xs text-secondary">
                Clinical literature, Fitzpatrick IV-VI dermatology &amp; Nigerian voice briefing
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {ttsSupported ? (
              <label className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface-elevated px-2.5 py-1.5 text-xs text-secondary">
                <Volume2 className="h-3.5 w-3.5 shrink-0 text-accent-cyan" aria-hidden="true" />
                <select
                  aria-label="Select Nigerian AI voice persona"
                  value={voiceProfile}
                  onChange={(e) => setVoiceProfile(e.target.value as NigerianVoiceId)}
                  className="bg-transparent text-xs font-medium text-primary focus:outline-none"
                >
                  {Object.values(NIGERIAN_VOICE_PROFILES).map((profile) => (
                    <option key={profile.id} value={profile.id} className="bg-[var(--bg-card)] text-primary">
                      {profile.shortLabel}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {isSpeaking || ttsLoading ? (
              <button
                type="button"
                onClick={stopSpeaking}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/15 px-2.5 py-1.5 text-xs font-medium text-rose-500 hover:bg-rose-500/20"
              >
                {ttsLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                )}
                {ttsLoading ? "Preparing voice…" : "Stop voice"}
              </button>
            ) : null}
          </div>
        </div>
      </Card>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleImageUpload}
        className="hidden"
      />

      <Card className="shrink-0 p-3">
        <div className="mb-2 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-primary">Chat history</h3>
            <p className="text-xs text-secondary">Separate saved conversations</p>
          </div>
          <Button size="sm" onClick={startNewConversation} disabled={loading}>
            <MessageSquarePlus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            New chat
          </Button>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {historyLoading ? (
            <span className="px-1 py-2 text-xs text-secondary">Loading saved chats…</span>
          ) : conversations.length === 0 ? (
            <span className="px-1 py-2 text-xs text-secondary">Your saved conversations will appear here.</span>
          ) : conversations.map((conversation) => (
            <div
              key={conversation.id}
              className={`flex max-w-72 shrink-0 items-center gap-1 rounded-xl border px-2 py-1 ${
                conversation.id === conversationId
                  ? "border-accent-cyan bg-teal-500/10"
                  : "border-border bg-surface-elevated"
              }`}
            >
              <button
                type="button"
                onClick={() => openConversation(conversation)}
                disabled={loading}
                aria-current={conversation.id === conversationId ? "true" : undefined}
                title={conversation.title}
                className="flex min-w-0 items-center gap-1.5 py-1 text-left text-xs text-primary"
              >
                {conversation.pinned ? <Pin className="h-3 w-3 shrink-0 text-accent-cyan" aria-label="Pinned" /> : null}
                <span className="truncate">{conversation.title}</span>
              </button>
              <button
                type="button"
                onClick={() => void togglePinned(conversation)}
                aria-label={conversation.pinned ? "Unpin chat" : "Pin chat"}
                title={conversation.pinned ? "Unpin chat" : "Pin chat"}
                className="rounded p-1 text-secondary hover:text-accent-cyan"
              >
                <Pin className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void deleteConversation(conversation)}
                aria-label="Delete chat"
                title="Delete chat"
                className="rounded p-1 text-secondary hover:text-rose-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </Card>

      <Card className="flex-1 overflow-hidden p-0">
        <div ref={scrollRef} className="h-full overflow-y-auto p-4 sm:p-6">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-6">
              <div className="text-center">
                <Stethoscope className="mx-auto h-12 w-12 text-accent-cyan/40" aria-hidden="true" />
                <p className="mt-4 text-sm text-secondary">
                  Ask about clinical guidelines, darker skin presentation, drug interactions, or treatment protocols.
                </p>
              </div>
              <div className="grid w-full max-w-2xl gap-2 sm:grid-cols-2">
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendMessage(prompt)}
                    className="rounded-xl border border-border bg-surface-elevated p-3 text-left text-sm text-secondary transition-colors hover:border-accent-cyan/50 hover:text-primary"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {messages.map((msg, index) => {
                const isMsgSpeaking = speakingMessageIdx === index && isSpeaking;
                const isMsgLoadingVoice = speakingMessageIdx === index && ttsLoading;

                return (
                  <div key={index} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[92%] sm:max-w-[82%] rounded-2xl px-4 py-3 ${
                        msg.role === "user"
                          ? "bg-[var(--accent-primary)] text-white"
                          : "border border-border bg-surface-elevated text-primary"
                      }`}
                    >
                      {msg.role === "assistant" ? (
                        <div>
                          <div className="prose prose-sm dark:prose-invert max-w-none">
                            <ReactMarkdown
                              components={{
                                h1: ({ children }) => <h1 className="mb-2 mt-4 text-lg font-bold text-primary">{children}</h1>,
                                h2: ({ children }) => <h2 className="mb-2 mt-4 text-base font-semibold text-primary">{children}</h2>,
                                h3: ({ children }) => <h3 className="mb-1 mt-3 text-sm font-semibold text-accent-cyan">{children}</h3>,
                                p: ({ children }) => <p className="mb-2 text-sm leading-relaxed text-primary">{children}</p>,
                                ul: ({ children }) => <ul className="mb-2 list-inside list-disc space-y-1 text-sm text-primary">{children}</ul>,
                                ol: ({ children }) => <ol className="mb-2 list-inside list-decimal space-y-1 text-sm text-primary">{children}</ol>,
                                li: ({ children }) => <li className="text-sm text-primary">{children}</li>,
                                strong: ({ children }) => <strong className="font-semibold text-primary">{children}</strong>,
                                a: ({ href, children }) => (
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-accent-cyan underline hover:opacity-80"
                                  >
                                    {children}
                                  </a>
                                ),
                                code: ({ children }) => (
                                  <code className="rounded bg-[var(--bg-input)] px-1 py-0.5 text-xs text-accent-cyan">{children}</code>
                                ),
                                blockquote: ({ children }) => (
                                  <blockquote className="border-l-2 border-accent-cyan/40 pl-3 text-sm italic text-secondary">{children}</blockquote>
                                ),
                              }}
                            >
                              {msg.content}
                            </ReactMarkdown>
                          </div>

                          {msg.sources && msg.sources.length > 0 ? (
                            <div className="mt-3 border-t border-border/70 pt-2.5">
                              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-secondary">
                                Verified Clinical Sources
                              </p>
                              <div className="flex flex-wrap gap-1.5">
                                {msg.sources.map((src, sIdx) => (
                                  <a
                                    key={`${src.url}-${sIdx}`}
                                    href={src.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex max-w-full items-center gap-1 rounded-lg border border-border bg-surface px-2 py-1 text-[11px] font-medium text-accent-cyan transition-colors hover:border-accent-cyan/60"
                                  >
                                    <span className="truncate max-w-[200px] sm:max-w-[260px]">{src.title}</span>
                                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  </a>
                                ))}
                              </div>
                            </div>
                          ) : null}

                          {ttsSupported ? (
                            <div className="mt-2.5 flex items-center justify-end border-t border-border/50 pt-2">
                              <button
                                type="button"
                                onClick={() => handleMessageSpeak(index, msg.content)}
                                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                                  isMsgSpeaking || isMsgLoadingVoice
                                    ? "bg-teal-500/15 text-accent-cyan"
                                    : "text-secondary hover:bg-surface hover:text-accent-cyan"
                                }`}
                              >
                                {isMsgLoadingVoice ? (
                                  <>
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                    Synthesizing Nigerian voice…
                                  </>
                                ) : isMsgSpeaking ? (
                                  <>
                                    <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                                    Stop audio
                                  </>
                                ) : (
                                  <>
                                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    Listen ({NIGERIAN_VOICE_PROFILES[voiceProfile].shortLabel})
                                  </>
                                )}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <p className="text-sm">{msg.content}</p>
                      )}
                    </div>
                  </div>
                );
              })}
              {loading ? (
                <div className="flex justify-start">
                  <div className="rounded-2xl border border-border bg-surface-elevated px-4 py-3">
                    <div className="flex items-center gap-2 text-xs text-secondary">
                      <Loader2 className="h-4 w-4 animate-spin text-accent-cyan" aria-hidden="true" />
                      <span>Searching clinical guidelines &amp; Dermatology KB…</span>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </Card>

      {voiceError || error ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-danger-bg px-4 py-3 text-sm text-danger-text"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{voiceError || error}</span>
        </div>
      ) : null}

      {/* Unified In-Box Composer */}
      <div className="shrink-0">
        <div className="overflow-hidden rounded-2xl border border-border bg-[var(--bg-input)] transition-colors focus-within:border-[var(--accent-primary)] focus-within:ring-2 focus-within:ring-teal-500/20">
          {selectedImage ? (
            <div className="flex items-center gap-3 border-b border-border bg-surface px-4 py-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={selectedImage} alt="Selected" className="h-12 w-12 rounded-xl object-cover" />
              <span className="flex-1 text-xs text-secondary">Clinical image attached · up to 3 MB</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedImage(null);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
                className="text-muted hover:text-danger"
                aria-label="Remove uploaded image"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : null}

          {isListening || isTranscribing ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface-elevated px-4 py-2">
              <div className="flex items-center gap-2.5 min-w-0">
                {isTranscribing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-accent-cyan" aria-hidden="true" />
                    <span className="text-xs font-medium text-primary">Transcribing speech…</span>
                  </>
                ) : (
                  <>
                    <div className="flex h-4 items-center gap-0.5" aria-hidden="true">
                      {meterBars.map((weight, idx) => {
                        const scale = Math.max(0.28, Math.min(1, audioLevel * weight + 0.25));
                        return (
                          <span
                            key={idx}
                            style={{ transform: `scaleY(${scale})` }}
                            className="h-3.5 w-1 origin-center rounded-full bg-rose-500 transition-transform duration-75"
                          />
                        );
                      })}
                    </div>
                    <span className="font-mono text-xs font-semibold tabular-nums text-rose-500">
                      {formatDurationMmSs(recordingSeconds)}
                    </span>
                    <span className="truncate text-xs text-secondary">
                      Listening — speak freely, click Done when finished
                    </span>
                  </>
                )}
              </div>
              {isListening ? (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={cancelListening}
                    className="rounded-lg px-2 py-1 text-xs text-secondary hover:bg-surface hover:text-primary"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={stopListening}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent-primary)] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[var(--accent-primary-hover)]"
                  >
                    <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                    Done
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          <textarea
            className="block w-full resize-none border-0 bg-transparent px-4 pb-2 pt-3 text-sm text-primary placeholder:text-muted focus:outline-none focus:ring-0"
            rows={2}
            placeholder="Ask a medical research question…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={loading}
          />
          <div className="flex items-center justify-between border-t border-border px-3 py-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={loading}
                aria-label="Upload clinical image"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-secondary transition-colors hover:bg-surface hover:text-accent-cyan disabled:opacity-50"
              >
                <ImagePlus className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Photo</span>
              </button>
              {speechSupported ? (
                <button
                  type="button"
                  onClick={handleMicClick}
                  disabled={loading || isTranscribing}
                  aria-label={isListening ? "Stop voice dictation" : "Start voice dictation"}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors disabled:opacity-50 ${
                    isListening
                      ? "bg-rose-500/15 text-rose-500"
                      : "text-secondary hover:bg-surface hover:text-accent-cyan"
                  }`}
                >
                  {isTranscribing ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : isListening ? (
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  ) : (
                    <Mic className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span className="hidden sm:inline">
                    {isTranscribing ? "Transcribing" : isListening ? "Stop" : "Voice"}
                  </span>
                </button>
              ) : null}
              {ttsSupported ? (
                <button
                  type="button"
                  onClick={toggleTts}
                  title={ttsEnabled ? "Disable auto voice readout" : "Enable auto Nigerian voice readout"}
                  aria-label={ttsEnabled ? "Disable auto voice readout" : "Enable auto voice readout"}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors ${
                    ttsEnabled
                      ? "bg-teal-500/15 text-accent-cyan"
                      : "text-secondary hover:bg-surface hover:text-accent-cyan"
                  }`}
                >
                  {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                  <span className="hidden sm:inline">{ttsEnabled ? "Auto-Voice On" : "Auto-Voice"}</span>
                </button>
              ) : null}
            </div>
            <Button
              onClick={() => void sendMessage(undefined, selectedImage || undefined)}
              disabled={loading || isTranscribing || (!input.trim() && !selectedImage)}
              size="sm"
              className="whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
        <p className="mt-1.5 px-2 text-xs text-muted">
          Grounded with Google Search &amp; Aetheris Health Dermatology KB. Verify dosing against primary prescribing references.
        </p>
      </div>
    </div>
  );
}
