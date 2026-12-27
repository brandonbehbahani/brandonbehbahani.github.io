import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGeminiRequest, readGeminiEvents, readSseData } from "../src/gemini.ts";
import { DOSSIER, SYSTEM_PROMPT } from "../src/knowledge.ts";
import { geminiEvent, streamOf } from "./helpers.ts";

test("the system prompt covers the projects, the career and the rules", () => {
  for (const fact of [
    ...["Hearth", "TidepoolHub", "Café Shop", "Idea Forge", "Place Brush"],
    ...["web-slm", "BreadCrumbMiami", "Whizara", "Gol Pumps", "Dept. of Elections"],
    ...["Miami Dade College", "May 2018", "OpenMLS", "23 Foundry tests"],
    ...["https://brandonbehbahani.github.io/demos/hearth/", "(786) 816-5919"],
  ]) {
    assert.ok(DOSSIER.includes(fact), `missing: ${fact}`);
  }
  assert.match(SYSTEM_PROMPT, /untrusted input/);
  assert.match(SYSTEM_PROMPT, /third person/);
  assert.match(SYSTEM_PROMPT, /not in the portfolio facts/);
  assert.ok(SYSTEM_PROMPT.includes(DOSSIER));
  // The model repeats this word to visitors if it reads it.
  assert.doesNotMatch(SYSTEM_PROMPT, /dossier/i);
});

test("the dossier does not contain claims without a source", () => {
  assert.doesNotMatch(
    DOSSIER,
    /Bachelor|\bBS\b|Automation & Integration Lead|AWS Certified|Solutions Architect Associate/i,
  );
});

test("maps the conversation to Gemini roles", () => {
  const request = buildGeminiRequest(
    [
      { role: "user", content: "Tell me about Hearth" },
      { role: "assistant", content: "It is a messenger." },
      { role: "user", content: "What is it built with?" },
    ],
    "gemini-3.5-flash-lite",
  );
  assert.deepEqual(request.contents, [
    { role: "user", parts: [{ text: "Tell me about Hearth" }] },
    { role: "model", parts: [{ text: "It is a messenger." }] },
    { role: "user", parts: [{ text: "What is it built with?" }] },
  ]);
  assert.equal(request.systemInstruction.parts[0]!.text, SYSTEM_PROMPT);
  assert.equal(request.generationConfig.maxOutputTokens, 700);
  assert.deepEqual(request.generationConfig.thinkingConfig, { thinkingLevel: "minimal" });
  assert.ok(
    !("thinkingConfig" in buildGeminiRequest([], "gemini-2.0-flash").generationConfig),
  );
});

test("parses SSE that is split at every possible byte", async () => {
  // "é" and "🔥" take several bytes, so some splits are inside a character.
  const sse = `: comment\r\n\r\n${geminiEvent("Café 🔥")}${geminiEvent(" done", "STOP")}`;
  const bytes = new TextEncoder().encode(sse);
  for (let split = 0; split <= bytes.length; split += 1) {
    const body = streamOf(bytes.slice(0, split), bytes.slice(split));
    assert.deepEqual(await Array.fromAsync(readGeminiEvents(body)), [
      { type: "text", text: "Café 🔥" },
      { type: "text", text: " done" },
      { type: "finish", reason: "STOP" },
    ]);
  }
});

test("reads a last line without a line break", async () => {
  assert.deepEqual(
    await Array.fromAsync(readSseData(streamOf("data: a\n\nda", "ta: b"))),
    ["a", "b"],
  );
});

test("leaves out thinking parts", async () => {
  const parts = [{ text: "hmm", thought: true }, { text: "Answer" }];
  const sse = `data: ${JSON.stringify({ candidates: [{ content: { parts } }] })}\n\n`;
  assert.deepEqual(await Array.fromAsync(readGeminiEvents(streamOf(sse))), [
    { type: "text", text: "Answer" },
  ]);
});
