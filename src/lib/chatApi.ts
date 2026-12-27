/** Client for the Worker in workers/portfolio-chat. Its README describes the format. */

export interface ChatTurn {
  question: string;
  answer: string;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/** Limits of the Worker. It answers longer messages with an error. */
export const MAX_MESSAGE_CHARS = 2_000;
const MAX_HISTORY_TURNS = 5;

/** Slightly longer than the Worker waits for Gemini, so that its own error arrives first. */
const FIRST_TEXT_TIMEOUT_MS = 12_000;
const NEXT_TEXT_TIMEOUT_MS = 20_000;

/** The deployed Worker. Used unless the build sets NEXT_PUBLIC_CHAT_API_URL. */
export const DEFAULT_CHAT_API_URL = "https://portfolio-chat.brandonbehbahani.workers.dev";

const baseUrl = (process.env.NEXT_PUBLIC_CHAT_API_URL?.trim() || DEFAULT_CHAT_API_URL).replace(
  /(\/api\/chat)?\/*$/,
  "",
);

/** The Worker endpoint. Always set, because the deployed Worker is the default. */
export const CHAT_ENDPOINT = `${baseUrl}/api/chat`;

function buildMessages(history: readonly ChatTurn[], question: string): ChatMessage[] {
  const messages = history
    .filter((turn) => turn.answer.trim())
    .slice(-MAX_HISTORY_TURNS)
    .flatMap((turn): ChatMessage[] => [
      { role: "user", content: turn.question },
      { role: "assistant", content: turn.answer },
    ]);
  return [...messages, { role: "user" as const, content: question }].map((message) => ({
    ...message,
    content: message.content.slice(0, MAX_MESSAGE_CHARS),
  }));
}

/**
 * Yields the answer piece by piece. Throws if the Worker cannot be reached, responds with an
 * error, takes too long, or ends before the answer is complete.
 */
export async function* streamAnswer(
  endpoint: string,
  history: readonly ChatTurn[],
  question: string,
  signal: AbortSignal,
): AsyncGenerator<string> {
  const abort = new AbortController();
  const forwardAbort = () => abort.abort();
  signal.addEventListener("abort", forwardAbort);
  let timer = window.setTimeout(forwardAbort, FIRST_TEXT_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: buildMessages(history, question) }),
      signal: abort.signal,
    });
    if (!response.ok || !response.body) {
      throw new Error(`The chat service responded with status ${response.status}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) throw new Error("The answer ended early");
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") return;
        const event = JSON.parse(data) as { text?: string; error?: string };
        if (event.error) throw new Error(event.error);
        if (!event.text) continue;
        window.clearTimeout(timer);
        timer = window.setTimeout(forwardAbort, NEXT_TEXT_TIMEOUT_MS);
        yield event.text;
      }
    }
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener("abort", forwardAbort);
    // Also ends the request when the caller stops reading.
    abort.abort();
  }
}
