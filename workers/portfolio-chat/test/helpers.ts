export const ORIGIN = "https://brandonbehbahani.github.io";

export function chatRequest(
  body: unknown,
  { headers = {}, ip = "203.0.113.1" }: { headers?: HeadersInit; ip?: string } = {},
): Request {
  const merged = new Headers({
    "Content-Type": "application/json",
    "CF-Connecting-IP": ip,
    Origin: ORIGIN,
  });
  new Headers(headers).forEach((value, name) => merged.set(name, value));
  return new Request("https://chat.example/api/chat", {
    method: "POST",
    headers: merged,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

export const ask = (content: string) => ({ messages: [{ role: "user", content }] });

/** A stream that delivers exactly these chunks. */
export function streamOf(...chunks: (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
      }
      controller.close();
    },
  });
}

export function geminiEvent(text: string, finishReason?: string): string {
  const candidate = { content: { role: "model", parts: [{ text }] }, finishReason };
  return `data: ${JSON.stringify({ candidates: [candidate] })}\r\n\r\n`;
}

export interface Answer {
  text: string;
  done: boolean;
  error: string | undefined;
}

export function parseAnswer(sse: string): Answer {
  const answer: Answer = { text: "", done: false, error: undefined };
  for (const line of sse.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    const data = line.slice(6);
    if (data === "[DONE]") {
      answer.done = true;
      continue;
    }
    const event = JSON.parse(data) as { text?: string; error?: string };
    answer.text += event.text ?? "";
    answer.error ??= event.error;
  }
  return answer;
}
