import {
  buildGeminiRequest,
  DEFAULT_MODEL,
  readGeminiEvents,
  type ChatMessage,
  type GeminiEvent,
} from "./gemini.ts";
import { createLinkFilter } from "./links.ts";
import { clientKey, createRateLimiter } from "./rate-limit.ts";

export interface Env {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  /** Comma-separated origins. Replaces the default list. */
  ALLOWED_ORIGINS?: string;
  RATE_LIMIT_PER_MINUTE?: string;
  RATE_LIMIT_PER_DAY?: string;
  /** Optional Cloudflare Rate Limiting binding, see wrangler.toml. */
  RATE_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

interface Dependencies {
  fetch?: typeof fetch;
  now?: () => number;
  firstTokenTimeoutMs?: number;
  totalTimeoutMs?: number;
}

const DEFAULT_ORIGINS =
  "https://brandonbehbahani.github.io,http://localhost:3000,http://127.0.0.1:3000";
export const MAX_BODY_BYTES = 64 * 1024;
export const MAX_MESSAGE_CHARS = 2_000;
export const MAX_MESSAGES = 12;
export const MAX_TOTAL_CHARS = 16_000;

class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly headers: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    headers: Record<string, string> = {},
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

const invalid = (message: string) => new HttpError(400, "invalid_request", message);

function isAllowedOrigin(origin: string | null, env: Env): origin is string {
  const allowed = (env.ALLOWED_ORIGINS?.trim() || DEFAULT_ORIGINS)
    .split(",")
    .map((entry) => entry.trim().replace(/\/$/, ""));
  return !!origin && allowed.includes(origin);
}

function corsHeaders(origin: string | null, env: Env): Record<string, string> {
  return {
    Vary: "Origin",
    ...(isAllowedOrigin(origin, env) && {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Expose-Headers": "Retry-After",
    }),
  };
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** Stops reading at the limit, because Content-Length can be missing or wrong. */
async function readBody(request: Request): Promise<string> {
  const tooLarge = () => invalid(`The body may be at most ${MAX_BODY_BYTES} bytes.`);
  if (Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES) throw tooLarge();
  if (!request.body) throw invalid("The body is empty.");

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Validates every message, then keeps the newest ones that fit the limits. */
export function parseMessages(body: string): ChatMessage[] {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw invalid("The body is not valid JSON.");
  }
  const raw = (json as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(raw) || raw.length === 0) {
    throw invalid("`messages` must be a non-empty array.");
  }

  const messages = raw.map((entry: unknown): ChatMessage => {
    const { role, content } = (entry ?? {}) as Record<string, unknown>;
    if (role !== "user" && role !== "assistant") {
      throw invalid("Every `role` must be `user` or `assistant`.");
    }
    if (typeof content !== "string") throw invalid("Every `content` must be a string.");
    const trimmed = content.trim();
    if (!trimmed) throw invalid("Messages must not be empty.");
    if (trimmed.length > MAX_MESSAGE_CHARS) {
      throw invalid(`Messages may be at most ${MAX_MESSAGE_CHARS} characters long.`);
    }
    return { role, content: trimmed };
  });
  if (messages.at(-1)!.role !== "user") {
    throw invalid("The last message must be from the user.");
  }

  const kept = messages.slice(-MAX_MESSAGES);
  let total = kept.reduce((sum, message) => sum + message.content.length, 0);
  // A conversation starts with the visitor, so a leading answer without its question goes too.
  while (total > MAX_TOTAL_CHARS || kept[0]!.role === "assistant") {
    total -= kept.shift()!.content.length;
  }
  return kept;
}

export function createHandler(dependencies: Dependencies = {}) {
  const {
    fetch: upstreamFetch = (...args: Parameters<typeof fetch>) => fetch(...args),
    now = Date.now,
    firstTokenTimeoutMs = 10_000,
    totalTimeoutMs = 45_000,
  } = dependencies;
  const checkRateLimit = createRateLimiter();

  async function enforceRateLimit(request: Request, env: Env): Promise<void> {
    const key = clientKey(request.headers.get("CF-Connecting-IP"));
    const limits = {
      perMinute: positiveInt(env.RATE_LIMIT_PER_MINUTE, 10),
      perDay: positiveInt(env.RATE_LIMIT_PER_DAY, 100),
    };
    const result = checkRateLimit(key, limits, now());
    let retryAfter = result.allowed ? 0 : result.retryAfterSeconds;
    if (result.allowed && env.RATE_LIMITER) {
      const { success } = await env.RATE_LIMITER.limit({ key });
      if (!success) retryAfter = 60;
    }
    if (retryAfter > 0) {
      throw new HttpError(429, "rate_limited", "Too many messages. Try again later.", {
        "Retry-After": String(retryAfter),
      });
    }
  }

  /**
   * Resolves once the first text has arrived, so that every earlier failure can still
   * become a JSON 502.
   */
  async function startAnswer(
    messages: ChatMessage[],
    env: Env,
    apiKey: string,
  ): Promise<ReadableStream<Uint8Array>> {
    const model = env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
    const abort = new AbortController();
    const firstTokenTimer = setTimeout(() => abort.abort(), firstTokenTimeoutMs);
    const totalTimer = setTimeout(() => abort.abort(), totalTimeoutMs);
    const stop = () => {
      clearTimeout(firstTokenTimer);
      clearTimeout(totalTimer);
      abort.abort();
    };

    let events: AsyncGenerator<GeminiEvent>;
    let firstText: string;
    try {
      const response = await upstreamFetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify(buildGeminiRequest(messages, model)),
          signal: abort.signal,
        },
      );
      if (!response.ok || !response.body) {
        throw new Error(`Gemini responded with status ${response.status}`);
      }
      events = readGeminiEvents(response.body);
      const first = await events.next();
      if (first.done || first.value.type !== "text") {
        throw new Error("Gemini sent no text");
      }
      firstText = first.value.text;
      clearTimeout(firstTokenTimer);
    } catch (error) {
      stop();
      console.error("Upstream failure:", error instanceof Error ? error.message : "?");
      throw new HttpError(502, "upstream_error", "The language model is unavailable.");
    }

    const encoder = new TextEncoder();
    const encode = (data: string) => encoder.encode(`data: ${data}\n\n`);
    const links = createLinkFilter();
    let cancelled = false;

    return new ReadableStream<Uint8Array>({
      start(controller) {
        const text = links.push(firstText);
        if (text) controller.enqueue(encode(JSON.stringify({ text })));
      },
      async pull(controller) {
        try {
          let reason = "";
          while (!reason) {
            const next = await events.next();
            if (next.done) throw new Error("Gemini closed the connection early");
            if (next.value.type === "finish") {
              reason = next.value.reason;
              break;
            }
            // Empty while a link is open. A pull has to enqueue something to be called again.
            const text = links.push(next.value.text);
            if (!text) continue;
            controller.enqueue(encode(JSON.stringify({ text })));
            return;
          }
          if (reason !== "STOP" && reason !== "MAX_TOKENS") {
            throw new Error(`Gemini stopped early: ${reason}`);
          }
          const rest = links.flush() + (reason === "MAX_TOKENS" ? "…" : "");
          if (rest) controller.enqueue(encode(JSON.stringify({ text: rest })));
          controller.enqueue(encode("[DONE]"));
        } catch (error) {
          if (cancelled) return;
          console.error(
            "Interrupted answer:",
            error instanceof Error ? error.message : "?",
          );
          controller.enqueue(encode(JSON.stringify({ error: "upstream_interrupted" })));
        }
        stop();
        controller.close();
      },
      cancel() {
        cancelled = true;
        stop();
      },
    });
  }

  async function route(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    const origin = request.headers.get("Origin");

    if (pathname === "/api/health") {
      if (request.method !== "GET") {
        throw new HttpError(405, "method_not_allowed", "Use GET.", { Allow: "GET" });
      }
      return Response.json({ ok: true, configured: Boolean(env.GEMINI_API_KEY) });
    }
    if (pathname !== "/api/chat") {
      throw new HttpError(404, "not_found", "Unknown route.");
    }
    if (request.method !== "POST" && request.method !== "OPTIONS") {
      throw new HttpError(405, "method_not_allowed", "Use POST.", {
        Allow: "POST, OPTIONS",
      });
    }
    if (!isAllowedOrigin(origin, env)) {
      throw new HttpError(403, "origin_not_allowed", "This origin is not allowed.");
    }
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
        },
      });
    }

    const mediaType = request.headers.get("Content-Type")?.split(";")[0]?.trim();
    if (mediaType?.toLowerCase() !== "application/json") {
      throw invalid("Content-Type must be application/json.");
    }
    const messages = parseMessages(await readBody(request));
    if (!env.GEMINI_API_KEY) {
      throw new HttpError(503, "not_configured", "The chat is not configured.");
    }
    await enforceRateLimit(request, env);

    return new Response(await startAnswer(messages, env, env.GEMINI_API_KEY), {
      headers: { "Content-Type": "text/event-stream; charset=utf-8" },
    });
  }

  return async function handle(request: Request, env: Env): Promise<Response> {
    let response: Response;
    try {
      response = await route(request, env);
    } catch (error) {
      const known =
        error instanceof HttpError
          ? error
          : new HttpError(500, "internal_error", "Something went wrong.");
      if (known !== error) console.error("Unexpected error", error);
      response = Response.json(
        { error: { code: known.code, message: known.message } },
        { status: known.status, headers: known.headers },
      );
    }
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Content-Type-Options", "nosniff");
    for (const [name, value] of Object.entries(
      corsHeaders(request.headers.get("Origin"), env),
    )) {
      response.headers.set(name, value);
    }
    return response;
  };
}
