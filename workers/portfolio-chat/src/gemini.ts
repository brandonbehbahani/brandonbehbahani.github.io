import { SYSTEM_PROMPT } from "./knowledge.ts";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export const DEFAULT_MODEL = "gemini-3.5-flash-lite";
export const MAX_OUTPUT_TOKENS = 700;

export function buildGeminiRequest(messages: readonly ChatMessage[], model: string) {
  return {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: messages.map(({ role, content }) => ({
      role: role === "assistant" ? "model" : "user",
      parts: [{ text: content }],
    })),
    generationConfig: {
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      temperature: 0.7,
      // Thinking tokens delay the first word and count towards maxOutputTokens.
      // Models before Gemini 3 do not know thinkingLevel and would reject the request.
      ...(model.startsWith("gemini-3") && {
        thinkingConfig: { thinkingLevel: "minimal" },
      }),
    },
  };
}

export type GeminiEvent =
  { type: "text"; text: string } | { type: "finish"; reason: string };

interface GeminiChunk {
  error?: unknown;
  promptFeedback?: { blockReason?: string };
  candidates?: {
    content?: { parts?: { text?: string; thought?: boolean }[] };
    finishReason?: string;
  }[];
}

/** Yields the payload of every `data:` line, however the bytes are split into chunks. */
export async function* readSseData(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = done ? "" : lines.pop()!;
      for (const line of lines) {
        if (line.startsWith("data:")) yield line.slice(5).trim();
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

/** Turns Gemini's SSE stream into text and finish events. Throws on an error payload. */
export async function* readGeminiEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<GeminiEvent> {
  for await (const data of readSseData(body)) {
    if (!data) continue;
    const chunk = JSON.parse(data) as GeminiChunk;
    if (chunk.error) throw new Error("Gemini sent an error in the stream");
    if (chunk.promptFeedback?.blockReason) {
      yield { type: "finish", reason: chunk.promptFeedback.blockReason };
      return;
    }
    const candidate = chunk.candidates?.[0];
    const text = (candidate?.content?.parts ?? [])
      .filter((part) => !part.thought)
      .map((part) => part.text ?? "")
      .join("");
    if (text) yield { type: "text", text };
    if (candidate?.finishReason) {
      yield { type: "finish", reason: candidate.finishReason };
      return;
    }
  }
}
