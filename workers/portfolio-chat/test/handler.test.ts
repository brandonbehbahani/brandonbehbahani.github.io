import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createHandler,
  MAX_BODY_BYTES,
  parseMessages,
  type Env,
} from "../src/handler.ts";
import {
  ask,
  chatRequest,
  geminiEvent,
  ORIGIN,
  parseAnswer,
  streamOf,
} from "./helpers.ts";

const env: Env = { GEMINI_API_KEY: "test-key" };

interface Call {
  url: string;
  init: RequestInit;
}

/** A handler whose upstream answers with `respond`, and the calls it received. */
function setup(
  respond: (init: RequestInit) => Response | Promise<Response> = () =>
    new Response(streamOf(geminiEvent("Hello"), geminiEvent(" there", "STOP"))),
  options: Omit<Parameters<typeof createHandler>[0], "fetch"> = {},
) {
  const calls: Call[] = [];
  const handle = createHandler({
    ...options,
    fetch: async (input, init = {}) => {
      calls.push({ url: String(input), init });
      return respond(init);
    },
  });
  return { handle, calls };
}

async function assertError(response: Response, status: number, code: string) {
  assert.equal(response.status, status);
  const body = (await response.json()) as { error: { code: string; message: string } };
  assert.equal(body.error.code, code);
  assert.ok(body.error.message);
}

/** Reads the answer to its end, because an open one keeps its timeout running. */
async function finalStatus(pending: Promise<Response>): Promise<number> {
  const response = await pending;
  await response.text();
  return response.status;
}

// The handler logs upstream failures, which would clutter the test report.
console.error = () => {};

test("answers an allowed origin with normalized SSE", async () => {
  const { handle, calls } = setup();
  const response = await handle(chatRequest(ask("Hi")), env);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type")!, /^text\/event-stream/);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.equal(response.headers.get("Vary"), "Origin");
  assert.equal(
    await response.text(),
    'data: {"text":"Hello"}\n\ndata: {"text":" there"}\n\ndata: [DONE]\n\n',
  );

  // The key belongs in the header, because URLs end up in logs.
  assert.match(calls[0]!.url, /gemini-3\.5-flash-lite:streamGenerateContent\?alt=sse$/);
  assert.ok(!calls[0]!.url.includes("test-key"));
  assert.equal(new Headers(calls[0]!.init.headers).get("x-goog-api-key"), "test-key");
});

test("rejects missing, unknown and look-alike origins", async () => {
  const { handle, calls } = setup();
  for (const origin of ["https://evil.example", `${ORIGIN}.evil.example`, "null", ""]) {
    const response = await handle(
      chatRequest(ask("Hi"), { headers: { Origin: origin } }),
      env,
    );
    await assertError(response, 403, "origin_not_allowed");
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
    assert.equal(response.headers.get("Vary"), "Origin");
  }
  const request = chatRequest(ask("Hi"));
  request.headers.delete("Origin");
  await assertError(await handle(request, env), 403, "origin_not_allowed");
  assert.equal(calls.length, 0);
});

test("ALLOWED_ORIGINS replaces the default list", async () => {
  const { handle } = setup();
  const custom = { ...env, ALLOWED_ORIGINS: "https://a.example/, https://b.example" };
  const from = (Origin: string) =>
    finalStatus(handle(chatRequest(ask("Hi"), { headers: { Origin } }), custom));
  assert.equal(await from("https://a.example"), 200);
  assert.equal(await from("https://b.example"), 200);
  assert.equal(await from(ORIGIN), 403);
});

test("handles preflight requests", async () => {
  const { handle } = setup();
  const preflight = (Origin: string) =>
    handle(
      new Request("https://chat.example/api/chat", {
        method: "OPTIONS",
        headers: { Origin, "Access-Control-Request-Method": "POST" },
      }),
      env,
    );
  const allowed = await preflight("http://localhost:3000");
  assert.equal(allowed.status, 204);
  assert.equal(
    allowed.headers.get("Access-Control-Allow-Origin"),
    "http://localhost:3000",
  );
  assert.match(allowed.headers.get("Access-Control-Allow-Methods")!, /POST/);
  assert.equal(allowed.headers.get("Access-Control-Allow-Headers"), "Content-Type");
  await assertError(await preflight("https://evil.example"), 403, "origin_not_allowed");
});

test("routes: 404, 405 and health", async () => {
  const { handle } = setup();
  const get = (path: string) => handle(new Request(`https://chat.example${path}`), env);
  await assertError(await get("/nope"), 404, "not_found");
  const wrongMethod = await get("/api/chat");
  assert.equal(wrongMethod.headers.get("Allow"), "POST, OPTIONS");
  await assertError(wrongMethod, 405, "method_not_allowed");
  const health = await (await get("/api/health")).text();
  assert.deepEqual(JSON.parse(health), { ok: true, configured: true });
});

test("rejects invalid input with 400 and never calls Gemini", async () => {
  const { handle, calls } = setup();
  const user = { role: "user", content: "Hi" };
  const bodies: unknown[] = [
    "{not json",
    "",
    "null",
    [],
    {},
    { messages: "Hi" },
    { messages: [] },
    { messages: [null] },
    { messages: [{ role: "system", content: "Hi" }] },
    { messages: [{ role: "model", content: "Hi" }] },
    { messages: [{ role: "user", content: 42 }] },
    { messages: [{ role: "user", content: "   \n" }] },
    { messages: [{ role: "user", content: "x".repeat(2001) }] },
    { messages: [{ role: "system", content: "Hi" }, ...Array(12).fill(user)] },
    { messages: [user, { role: "assistant", content: "Hello" }] },
    { messages: [user], padding: "x".repeat(MAX_BODY_BYTES) },
  ];
  for (const body of bodies) {
    await assertError(await handle(chatRequest(body), env), 400, "invalid_request");
  }
  const text = chatRequest(ask("Hi"), { headers: { "Content-Type": "text/plain" } });
  await assertError(await handle(text, env), 400, "invalid_request");
  assert.equal(calls.length, 0);
});

test("stops reading an oversized body that does not declare its size", async () => {
  const { handle } = setup();
  let pulled = 0;
  const request = new Request("https://chat.example/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: new ReadableStream({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(16 * 1024).fill(32));
        if (pulled === 1000) controller.close();
      },
    }),
    duplex: "half",
  } as RequestInit);
  await assertError(await handle(request, env), 400, "invalid_request");
  assert.ok(pulled < 10, `read ${pulled} chunks`);
});

test("trims text and keeps the newest messages, starting with the visitor", () => {
  const conversation = Array.from({ length: 31 }, (_, index) => ({
    role: index % 2 === 0 ? "user" : "assistant",
    content: `  message ${index}  `,
  }));
  const kept = parseMessages(JSON.stringify({ messages: conversation }));
  // The last 12 start with an answer (19), which is dropped with its missing question.
  assert.equal(kept.length, 11);
  assert.deepEqual(kept[0], { role: "user", content: "message 20" });
  assert.deepEqual(kept.at(-1), { role: "user", content: "message 30" });
});

test("drops the oldest messages when the total is too large", () => {
  const conversation = Array.from({ length: 11 }, (_, index) => ({
    role: index % 2 === 0 ? "user" : "assistant",
    content: String(index % 10).repeat(2000),
  }));
  const kept = parseMessages(JSON.stringify({ messages: conversation }));
  const total = kept.reduce((sum, { content }) => sum + content.length, 0);
  assert.ok(total <= 16_000);
  assert.equal(kept[0]!.role, "user");
  assert.equal(kept.at(-1)!.content[0], "0");
});

test("limits each IP per minute and per day", async () => {
  let time = 1_000_000;
  const { handle, calls } = setup(undefined, { now: () => time });
  const limited = { ...env, RATE_LIMIT_PER_MINUTE: "2", RATE_LIMIT_PER_DAY: "3" };
  const send = async (ip: string) => {
    const response = await handle(chatRequest(ask("Hi"), { ip }), limited);
    if (response.ok) await response.text();
    return response;
  };

  assert.equal((await send("198.51.100.1")).status, 200);
  time += 10_000;
  assert.equal((await send("198.51.100.1")).status, 200);
  const minute = await send("198.51.100.1");
  assert.equal(minute.headers.get("Retry-After"), "50");
  assert.match(minute.headers.get("Access-Control-Expose-Headers")!, /Retry-After/);
  await assertError(minute, 429, "rate_limited");
  assert.equal((await send("198.51.100.2")).status, 200, "other visitors are unaffected");

  time += 50_000;
  assert.equal((await send("198.51.100.1")).status, 200);
  time += 60_000;
  const day = await send("198.51.100.1");
  assert.equal(day.headers.get("Retry-After"), String(24 * 60 * 60 - 120));
  await assertError(day, 429, "rate_limited");
  assert.equal(calls.length, 4);
});

test("addresses in one IPv6 /64 share a limit", async () => {
  const { handle } = setup();
  const limited = { ...env, RATE_LIMIT_PER_MINUTE: "1" };
  const status = (ip: string) =>
    finalStatus(handle(chatRequest(ask("Hi"), { ip }), limited));
  assert.equal(await status("2001:db8:0:1::1"), 200);
  assert.equal(await status("2001:db8:0:1:aaaa:bbbb:cccc:dddd"), 429);
  assert.equal(await status("2001:db8:0:2::1"), 200);
});

test("uses the Cloudflare rate limiting binding when it is configured", async () => {
  const { handle, calls } = setup();
  const RATE_LIMITER = { limit: async () => ({ success: false }) };
  const response = await handle(chatRequest(ask("Hi")), { ...env, RATE_LIMITER });
  assert.equal(response.headers.get("Retry-After"), "60");
  await assertError(response, 429, "rate_limited");
  assert.equal(calls.length, 0);
});

test("reports a missing key as 503", async () => {
  const { handle, calls } = setup();
  await assertError(await handle(chatRequest(ask("Hi")), {}), 503, "not_configured");
  assert.equal(calls.length, 0);
});

test("turns failures before the first text into 502 without upstream details", async () => {
  const blocked = `data: ${JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } })}\n\n`;
  const failures: (() => Response)[] = [
    () => new Response("secret upstream detail", { status: 500 }),
    () => new Response("quota", { status: 429 }),
    () => new Response(streamOf("")),
    () => new Response(streamOf(geminiEvent("", "STOP"))),
    () => new Response(streamOf(blocked)),
    () => new Response(streamOf('data: {"error":{"code":500}}\n\n')),
    () => new Response(streamOf("data: {broken\n\n")),
    () => {
      throw new TypeError("network down");
    },
  ];
  for (const failure of failures) {
    const response = await setup(failure).handle(chatRequest(ask("Hi")), env);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"), ORIGIN);
    assert.ok(!(await response.clone().text()).includes("secret"));
    await assertError(response, 502, "upstream_error");
  }
});

test("gives up when Gemini does not answer in time", async () => {
  const never = (init: RequestInit) =>
    new Promise<Response>((_, reject) => {
      init.signal!.addEventListener("abort", () => reject(new Error("aborted")));
    });
  const { handle } = setup(never, { firstTokenTimeoutMs: 20 });
  await assertError(await handle(chatRequest(ask("Hi")), env), 502, "upstream_error");
});

test("reports a failure in the middle of an answer without [DONE]", async () => {
  for (const ending of ["", "data: {broken\n\n", geminiEvent("", "SAFETY")]) {
    const { handle } = setup(
      () => new Response(streamOf(geminiEvent("Partial"), ending)),
    );
    const response = await handle(chatRequest(ask("Hi")), env);
    assert.equal(response.status, 200);
    assert.deepEqual(parseAnswer(await response.text()), {
      text: "Partial",
      done: false,
      error: "upstream_interrupted",
    });
  }
});

test("marks an answer that reached the token limit", async () => {
  const { handle } = setup(
    () => new Response(streamOf(geminiEvent("Long", "MAX_TOKENS"))),
  );
  const answer = parseAnswer(await (await handle(chatRequest(ask("Hi")), env)).text());
  assert.deepEqual(answer, { text: "Long…", done: true, error: undefined });
});

test("stops Gemini when the visitor cancels", async () => {
  let signal: AbortSignal | null | undefined;
  const { handle } = setup((init) => {
    signal = init.signal;
    return new Response(streamOf(geminiEvent("One"), geminiEvent("Two")));
  });
  const response = await handle(chatRequest(ask("Hi")), env);
  await response.body!.cancel();
  assert.equal(signal!.aborted, true);
});

test("removes invented links from the stream", async () => {
  const chunks = [
    geminiEvent("[He"),
    geminiEvent("arth](https://bad"),
    geminiEvent(".example) ok", "STOP"),
  ];
  const { handle } = setup(() => new Response(streamOf(...chunks)));
  const answer = parseAnswer(await (await handle(chatRequest(ask("Hi")), env)).text());
  assert.deepEqual(answer, { text: "Hearth ok", done: true, error: undefined });
});
