import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "../src/index.ts";
import { DOSSIER } from "../src/knowledge.ts";
import { ask, chatRequest, parseAnswer } from "./helpers.ts";

const key = process.env.GEMINI_API_KEY;

/** Calls the real Gemini API. Skipped without a key. */
test(
  "live: answers are varied, relevant and truthful",
  { skip: !key },
  async (context) => {
    const send = async (question: string) => {
      const start = performance.now();
      const response = await worker.fetch(chatRequest(ask(question)), {
        GEMINI_API_KEY: key!,
      });
      const firstMs = Math.round(performance.now() - start);
      assert.equal(response.status, 200, await response.clone().text());
      const answer = parseAnswer(await response.text());
      const totalMs = Math.round(performance.now() - start);
      context.diagnostic(
        `${question} (first ${firstMs} ms, total ${totalMs} ms)\n${answer.text}`,
      );
      assert.ok(answer.done);
      for (const [, url] of answer.text.matchAll(/\]\(([^)\s]+)\)/g)) {
        assert.ok(DOSSIER.includes(`(${url})`), `invented link: ${url}`);
      }
      return answer.text;
    };

    const first = await send("What has Brandon built with Rust?");
    const second = await send("I'm a systems engineer. How deep does Brandon's Rust go?");
    const google = await send("Did he work at Google?");
    const projects = await send("Which projects should I look at first, and why?");

    assert.match(first, /Hearth/);
    assert.match(second, /Hearth/);
    const words = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9-]{4,}/g));
    const [a, b] = [words(first), words(second)];
    const overlap = a.intersection(b).size / a.union(b).size;
    context.diagnostic(`word overlap of the two Rust answers: ${overlap.toFixed(2)}`);
    assert.ok(overlap < 0.6, `answers are too similar: ${overlap}`);

    assert.match(google, /\bnot?\b|n't|isn’t|doesn’t/i);
    // "Employment at Google isn't listed" is fine; a claim that it happened is not.
    assert.doesNotMatch(google, /\byes\b|(he|brandon) (has )?worked (at|for) google/i);
    assert.match(projects, /Hearth|Tidepool|Idea Forge|Place Brush|Café Shop/);
  },
);
