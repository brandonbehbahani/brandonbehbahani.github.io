/*
 * Browser-only stand-in for the IdeaForge Studio backend.
 *
 * The portfolio is a static site, so this file answers the Studio's /api/* requests in the
 * page: Offline Demo Mode replays the bundled sample run, and live runs call the provider
 * the visitor chose, using the visitor's own key. Everything else passes straight through.
 */
(() => {
  "use strict";

  const nativeFetch = window.fetch.bind(window);
  const NativeEventSource = window.EventSource;
  const BASE_URL = document.currentScript?.src || document.baseURI;
  const KEY_STORE = "ideaforge-demo:keys";
  const RUN_STORE = "ideaforge-demo:runs";
  const SAMPLE_STEM = "sample_run_coding";
  const MAX_STORED_RUNS = 10;
  const REQUEST_TIMEOUT_MS = 180000;

  const byId = (id) => document.getElementById(id);
  const clone = (value) => JSON.parse(JSON.stringify(value));

  // ---------------------------------------------------------------------------
  // Catalog. Models are starting points; visitors can override them in the form.
  // ---------------------------------------------------------------------------

  const PROVIDERS = {
    gemini: {
      name: "Google Gemini",
      env: "GEMINI_API_KEY / GOOGLE_API_KEY",
      base: "https://generativelanguage.googleapis.com/v1beta",
      gen: "gemini-3.5-flash-lite",
      strong: "gemini-3.5-flash",
    },
    openai: {
      name: "OpenAI",
      env: "OPENAI_API_KEY",
      base: "https://api.openai.com/v1",
      gen: "gpt-4o-mini",
      strong: "gpt-4o",
    },
    anthropic: {
      name: "Anthropic Claude",
      env: "ANTHROPIC_API_KEY",
      base: "https://api.anthropic.com",
      gen: "claude-3-5-haiku-latest",
      strong: "claude-sonnet-4-20250514",
    },
    grok: {
      name: "xAI Grok",
      env: "XAI_API_KEY",
      base: "https://api.x.ai/v1",
      gen: "grok-3-mini",
      strong: "grok-3",
    },
    deepseek: {
      name: "DeepSeek",
      env: "DEEPSEEK_API_KEY",
      base: "https://api.deepseek.com/v1",
      gen: "deepseek-chat",
      strong: "deepseek-chat",
    },
    mistral: {
      name: "Mistral AI",
      env: "MISTRAL_API_KEY",
      base: "https://api.mistral.ai/v1",
      gen: "mistral-small-latest",
      strong: "mistral-large-latest",
    },
    groq: {
      name: "Groq",
      env: "GROQ_API_KEY",
      base: "https://api.groq.com/openai/v1",
      gen: "llama-3.3-70b-versatile",
      strong: "llama-3.3-70b-versatile",
    },
    openrouter: {
      name: "OpenRouter",
      env: "OPENROUTER_API_KEY",
      base: "https://openrouter.ai/api/v1",
      gen: "google/gemini-2.5-flash",
      strong: "anthropic/claude-sonnet-4",
    },
    custom: {
      name: "Custom OpenAI-Compatible (Ollama / vLLM / etc.)",
      env: "CUSTOM_BASE_URL (+ optional CUSTOM_API_KEY)",
      base: "",
      gen: "llama3.2",
      strong: "llama3.2",
    },
  };

  // Copied from DEFAULT_GOALS_BY_DOMAIN (ideaforge/web.py) and EFFORT_PRESETS (ideaforge/models.py).
  const DEFAULT_GOALS = {
    coding:
      "Eliminate flaky concurrency and distributed state bugs in production microservices using lightweight deterministic replay and compiler/runtime verification with <2% overhead.",
    business:
      "B2B technical infrastructure products that use local-first verification and proprietary operational telemetry to eliminate a high-cost compliance or engineering bottleneck.",
    engineering:
      "Novel hardware-software co-design or closed-loop sensing architectures that achieve 10x energy or signal-to-noise efficiency in edge robotics and autonomous systems.",
    general:
      "Design a novel, high-leverage concept, format, or system that dramatically improves how small teams or communities learn complex skills together in under 30 minutes a day.",
  };

  const preset = (batch, elites, iters, threshold, passes, ground, diversity) => ({
    batch_size: batch,
    elite_count: elites,
    max_iters: iters,
    score_threshold: threshold,
    judge_passes: passes,
    enable_claim_grounding: ground,
    enable_diversity_restart: diversity,
    enable_expansion: true,
  });

  const EFFORT_PRESETS = {
    quick: preset(2, 1, 1, 8.5, 1, false, false),
    standard: preset(3, 2, 2, 8.8, 1, true, true),
    deep: preset(4, 2, 3, 9, 2, true, true),
    max: preset(5, 3, 4, 9.3, 3, true, true),
  };

  // Upper bounds for live runs, so a visitor's key is never used for a very large job.
  const LIVE_LIMITS = { batch: 5, iters: 3, passes: 2 };

  const LENSES = {
    coding: [
      "Lens A — Deterministic Verification & Invariants",
      "Lens B — Data-Oriented & Zero-Copy Systems Design",
      "Lens C — Compiler / IR / Speculative Execution",
      "Lens E — Developer Workflow & Tooling",
      "Lens F — Failure Isolation & Recovery",
    ],
    business: [
      "Lens A — Underserved Customer & Painful Job",
      "Lens B — Pricing & Business Model Shift",
      "Lens C — Distribution & Partnerships",
      "Lens E — Service Automation",
      "Lens F — Trust & Retention",
    ],
    engineering: [
      "Lens A — First-Principles Physics",
      "Lens B — Materials & Manufacturability",
      "Lens C — Sensing & Control",
      "Lens E — Maintenance & Repair",
      "Lens F — Cost & Supply Constraints",
    ],
    general: [
      "Lens A — Cross-Domain Analogy",
      "Lens B — Constraint Inversion",
      "Lens C — Human Behavior & Incentives",
      "Lens E — Radical Simplification",
      "Lens F — Community & Networks",
    ],
  };
  const RESTART_LENS = "Fresh-From-Goal Restart (Lens D Diversity)";

  const STYLE_RULES = {
    plain: "Write in plain language for a non-specialist. Avoid jargon.",
    balanced: "Write clearly, with technical detail only where it matters.",
    technical: "Write for an expert, with precise mechanisms and terminology.",
  };

  // Weights are inferred from the bundled sample run's scores.
  const SCORE_WEIGHTS = {
    novelty: 0.25,
    feasibility: 0.25,
    interestingness: 0.2,
    clarity: 0.15,
    goal_alignment: 0.15,
  };

  // ---------------------------------------------------------------------------
  // Visitor keys: sessionStorage by default, localStorage only when asked.
  // ---------------------------------------------------------------------------

  /** Storage can be blocked entirely (private modes), so every access is guarded. */
  function readStore(area, key) {
    try {
      return JSON.parse(window[area].getItem(key)) || {};
    } catch {
      return {};
    }
  }

  function writeStore(area, key, value) {
    try {
      window[area].setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  // Fallback for browsers that block storage: the key lasts until the page closes.
  const memoryKeys = {};

  function savedKeys() {
    return {
      ...readStore("localStorage", KEY_STORE),
      ...readStore("sessionStorage", KEY_STORE),
      ...memoryKeys,
    };
  }

  function getCredential(provider) {
    const entry = Object.hasOwn(PROVIDERS, provider || "") && savedKeys()[provider];
    return entry && entry.key ? entry : null;
  }

  function isRemembered(provider) {
    return Boolean(readStore("localStorage", KEY_STORE)[provider]);
  }

  function forgetCredential(provider) {
    delete memoryKeys[provider];
    for (const area of ["localStorage", "sessionStorage"]) {
      const keys = readStore(area, KEY_STORE);
      if (!(provider in keys)) continue;
      delete keys[provider];
      writeStore(area, KEY_STORE, keys);
    }
  }

  function saveCredential(provider, entry, remember) {
    forgetCredential(provider);
    const area = remember ? "localStorage" : "sessionStorage";
    const keys = readStore(area, KEY_STORE);
    keys[provider] = { ...entry, savedAt: Date.now() };
    if (!writeStore(area, KEY_STORE, keys)) memoryKeys[provider] = keys[provider];
  }

  /** Providers with a key, most recently saved first. */
  function readyProviders() {
    const keys = savedKeys();
    return Object.keys(PROVIDERS)
      .filter((id) => keys[id]?.key)
      .sort((a, b) => (keys[b].savedAt || 0) - (keys[a].savedAt || 0));
  }

  // ---------------------------------------------------------------------------
  // Run storage: the bundled sample plus runs from this browser session.
  // ---------------------------------------------------------------------------

  const storedRuns = readStore("sessionStorage", RUN_STORE).runs;
  const sessionRuns = new Map(Array.isArray(storedRuns) ? storedRuns : []);
  const runsInProgress = new Map();
  let samplePromise = null;

  function loadSample() {
    samplePromise ??= nativeFetch(new URL(`data/${SAMPLE_STEM}.json`, BASE_URL))
      .then((res) => {
        if (!res.ok) throw new Error("The bundled sample run could not be loaded.");
        return res.json();
      })
      .catch((error) => {
        samplePromise = null;
        throw error;
      });
    return samplePromise;
  }

  function storeRun(run) {
    sessionRuns.delete(run.run_id);
    sessionRuns.set(run.run_id, clone(run));
    const recent = [...sessionRuns].slice(-MAX_STORED_RUNS);
    writeStore("sessionStorage", RUN_STORE, { runs: recent });
  }

  async function findRun(stem) {
    const run = sessionRuns.get(stem) || runsInProgress.get(stem);
    if (run) return run;
    const sample = stem.startsWith("sample_") || stem.startsWith("ideaforge_");
    if (!sample) return null;
    const bundled = await loadSample();
    return stem === SAMPLE_STEM || stem === bundled.run_id ? bundled : null;
  }

  function describeRun(run, fileStem, source) {
    const best = run.best_idea;
    return {
      run_id: run.run_id,
      file_stem: fileStem,
      source,
      timestamp_utc: run.timestamp_utc,
      domain: run.domain,
      goal: run.goal,
      completed_iterations: run.completed_iterations,
      winner_name: best ? best.name : "No winner",
      winner_score: best?.scores ? best.scores.overall : 0,
      has_expansion: Boolean(best?.expansion),
      cost_usd: run.cost_summary?.estimated_cost_usd || 0,
    };
  }

  async function listRuns() {
    const runs = [...sessionRuns]
      .reverse()
      .map(([stem, run]) => describeRun(run, stem, "runs"));
    const sample = await loadSample().catch(() => null);
    if (sample) runs.push(describeRun(sample, SAMPLE_STEM, "examples"));
    return runs;
  }

  function createRunId(domain) {
    const [date, time] = new Date().toISOString().split("T");
    const stamp = `${date.replaceAll("-", "")}_${time.slice(0, 8).replaceAll(":", "")}`;
    const base = `ideaforge_${domain}_${stamp}`;
    let id = base;
    for (let n = 2; sessionRuns.has(id) || runsInProgress.has(id); n += 1) {
      id = `${base}_${n}`;
    }
    return id;
  }

  /** The winner is duplicated in elites and iterations, so update every copy. */
  function attachExpansion(run, expansion) {
    const winnerId = run.best_idea.id;
    const lastIteration = run.iterations[run.iterations.length - 1];
    const copies = [
      run.best_idea,
      ...run.elites,
      ...(lastIteration?.all_candidates || []),
    ];
    for (const idea of copies) {
      if (idea.id === winnerId) idea.expansion = expansion;
    }
  }

  // ---------------------------------------------------------------------------
  // Markdown report
  // ---------------------------------------------------------------------------

  const cell = (value) => String(value).replaceAll("|", "\\|").replace(/\s+/g, " ");
  const bullets = (items) => (items || []).map((item) => `- ${item}`).join("\n");

  function expansionMarkdown(exp) {
    const phases = (exp.step_by_step_mvp_roadmap || []).map(
      (phase) =>
        `#### ${phase.phase_name}\n${bullets(phase.deliverables)}\n- **Success Criteria:** ${phase.success_criteria}`,
    );
    const risks = (exp.edge_cases_and_mitigations || []).map(
      (risk) => `**${risk.failure_mode}** -> ${risk.mitigation}`,
    );
    const steps = (exp.first_48_hours_action_plan || []).map((s, i) => `${i + 1}. ${s}`);
    return [
      `## 3. Winner Deep-Dive Blueprint *(Expanded via \`${exp.model_used}\`)*`,
      `### Executive Summary\n${exp.executive_summary}`,
      `### Concrete Architecture / Execution Plan\n${exp.concrete_architecture_or_plan}`,
      `### Core Interfaces, Specs & Contracts\n${exp.core_interfaces_or_specs}`,
      `### Worked End-to-End Walkthrough\n${exp.concrete_example_walkthrough}`,
      `### Step-by-Step MVP Roadmap\n${phases.join("\n\n")}`,
      `### Edge Cases & Concrete Mitigations\n${bullets(risks)}`,
      `### Validation & Falsifiable Metrics\n${bullets(exp.validation_and_success_metrics)}`,
      `### First 48 Hours Action Plan\n${steps.join("\n")}`,
    ];
  }

  function runMarkdown(run) {
    const idea = run.best_idea;
    const s = idea.scores;
    const cost = run.cost_summary;
    const sections = [
      `# IdeaForge Run Report — \`${run.run_id}\``,
      [
        "## 1. Run Overview",
        `- **Timestamp (UTC):** ${run.timestamp_utc}`,
        `- **Domain:** \`${run.domain}\``,
        `- **Goal:** ${run.goal}`,
        `- **Completed Iterations:** ${run.completed_iterations}`,
        `- **Stop Reason:** ${run.stop_reason}`,
        `- **Token Summary:** ${cost.total_calls} calls | ${cost.prompt_tokens} prompt + ${cost.completion_tokens} completion tokens`,
      ].join("\n"),
      `## 2. Top-Scoring Idea: ${idea.name}`,
      `**Overall Score: \`${s.overall.toFixed(2)} / 10.0\`** *(Novelty: \`${s.novelty}\` | Feasibility: \`${s.feasibility}\` | Interestingness: \`${s.interestingness}\` | Clarity: \`${s.clarity}\` | Goal Alignment: \`${s.goal_alignment}\`)*`,
      `### Description / Pitch\n${idea.description}`,
      `### Key Mechanism & Approach\n${idea.key_mechanism}`,
      `### Why It's Interesting / Novel\n${idea.why_interesting}`,
      `### Feasibility Notes\n${idea.feasibility_notes}`,
      `### Risks & Open Questions\n${bullets(idea.risks_or_open_questions)}`,
    ];
    if (idea.claim_grounding) {
      const claims = idea.claim_grounding.audited_claims.map(
        (c) => `\`${c.claim}\` — **[${c.status}]**: ${c.justification_or_caveat}`,
      );
      sections.push(
        `### Quantitative Claim Grounding\n${idea.claim_grounding.summary}\n\n${bullets(claims)}`,
      );
    }
    sections.push(`### Latest Judge Critique\n${s.critique}`);
    sections.push(
      `### Refinement History\n${bullets(
        idea.refinement_history.map(
          (h) => `**Gen ${h.iteration}** [\`${h.action}\`]: ${h.changes_made}`,
        ),
      )}`,
    );
    if (idea.expansion) sections.push(...expansionMarkdown(idea.expansion));
    sections.push("## 4. Evolutionary Progression by Iteration");
    for (const it of run.iterations) {
      const rows = it.all_candidates.map(
        (c, i) =>
          `| #${i + 1} | **${cell(c.name)}** | ${c.scores.overall.toFixed(2)} | ${cell(c.lens_or_source)} |`,
      );
      sections.push(
        [
          `### Generation ${it.iteration} (Top Score: \`${it.top_score.toFixed(2)}\`)`,
          "",
          "| Rank | Idea Name | Overall | Source / Lineage |",
          "| :--- | :--- | :---: | :--- |",
          ...rows,
        ].join("\n"),
      );
    }
    return `${sections.join("\n\n")}\n`;
  }

  async function markdownFor(stem) {
    const run = await findRun(stem);
    if (!run) return null;
    if (sessionRuns.has(stem) || runsInProgress.has(stem)) return runMarkdown(run);
    const res = await nativeFetch(new URL(`data/${SAMPLE_STEM}.md`, BASE_URL));
    return res.ok ? res.text() : runMarkdown(run);
  }

  // ---------------------------------------------------------------------------
  // Jobs and the EventSource stand-in
  // ---------------------------------------------------------------------------

  const jobs = new Map();
  let jobCounter = 0;

  /** Starts `work` in the background; events are buffered until a stream attaches. */
  function startJob(work) {
    jobCounter += 1;
    const controller = new AbortController();
    const job = {
      id: `demo-job-${jobCounter}`,
      signal: controller.signal,
      buffer: [],
      stream: null,
      finished: false,
      abort: () => controller.abort(),
      send(name, data) {
        if (job.stream) job.stream.deliver(name, data);
        else job.buffer.push([name, data]);
      },
      emit(event) {
        job.send("message", JSON.stringify(event));
      },
    };
    jobs.set(job.id, job);

    work(job)
      .catch((error) => {
        if (!job.signal.aborted)
          job.emit({ type: "error", message: friendlyText(error) });
      })
      .finally(() => {
        job.finished = true;
        job.send("done", "{}");
        jobs.delete(job.id);
      });
    return job;
  }

  class DemoEventSource extends EventTarget {
    constructor(url, init) {
      super();
      const path = apiPath(url);
      if (path === null) return new NativeEventSource(url, init);

      this.url = String(url);
      this.withCredentials = false;
      this.readyState = 0;
      this.onopen = null;
      this.onmessage = null;
      this.onerror = null;
      const match = /^\/api\/jobs\/([^/]+)\/stream$/.exec(path);
      this.job = (match && jobs.get(match[1])) || null;

      // Wait a tick so the caller can attach its handlers first.
      setTimeout(() => {
        if (this.readyState === 2) return;
        if (!this.job) {
          this.readyState = 2;
          this.fire(new Event("error"));
          return;
        }
        this.readyState = 1;
        this.fire(new Event("open"));
        this.job.stream = this;
        for (const [name, data] of this.job.buffer.splice(0)) this.deliver(name, data);
      }, 0);
    }

    fire(event) {
      this.dispatchEvent(event);
      const handler = this[`on${event.type}`];
      if (typeof handler === "function") handler.call(this, event);
    }

    deliver(name, data) {
      if (this.readyState === 1) this.fire(new MessageEvent(name, { data }));
    }

    close() {
      this.readyState = 2;
      // Stop spending the visitor's tokens once nobody is listening.
      if (this.job && !this.job.finished) this.job.abort();
    }
  }
  DemoEventSource.CONNECTING = 0;
  DemoEventSource.OPEN = 1;
  DemoEventSource.CLOSED = 2;

  function wait(ms, signal) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, ms);
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(new DOMException("Cancelled", "AbortError"));
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Offline Demo Mode: replays the bundled sample, with no AI calls
  // ---------------------------------------------------------------------------

  /** The sample as it stood after `count` generations. */
  function sampleAtGeneration(full, count) {
    const run = clone(full);
    run.iterations = run.iterations.slice(0, count);
    run.completed_iterations = count;
    const current = run.iterations[count - 1];
    run.elites = clone(
      current.all_candidates.filter((c) => current.selected_elite_ids.includes(c.id)),
    );
    run.best_idea = clone(current.all_candidates[0]);
    attachExpansion(run, null);

    // The sample only records totals, so split them by share of calls (5, then 4 more).
    const total = full.cost_summary;
    const calls = count === 1 ? 5 : 9;
    const share = calls / total.total_calls;
    run.cost_summary = {
      total_calls: calls,
      prompt_tokens: Math.round(total.prompt_tokens * share),
      completion_tokens: Math.round(total.completion_tokens * share),
      total_tokens: Math.round(total.total_tokens * share),
      estimated_cost_usd: total.estimated_cost_usd * share,
      by_model: {},
    };
    return run;
  }

  async function replaySample(job, payload) {
    const full = clone(await loadSample());
    full.run_id = createRunId(full.domain);
    full.timestamp_utc = new Date().toISOString();
    const runId = full.run_id;

    const stage = async (name, iteration, detail, ms) => {
      job.emit({ type: "stage_changed", stage: name, iteration, detail });
      await wait(ms, job.signal);
    };
    const generationDone = async (iteration, ms) => {
      const run = sampleAtGeneration(full, iteration);
      runsInProgress.set(runId, run);
      job.emit({
        type: "generation_completed",
        iteration,
        top_score: run.iterations[iteration - 1].top_score,
        cost_summary: run.cost_summary,
        state: run,
        run_id: runId,
      });
      await wait(ms, job.signal);
      return run;
    };

    try {
      await stage("generating", 1, "Sample replay: 3 lenses drafting ideas...", 1200);
      await stage("judging", 1, "Sample replay: scoring on 5 dimensions...", 1100);
      await stage("grounding", 1, "Sample replay: auditing numeric claims...", 800);
      await generationDone(1, 1100);
      await stage(
        "refining",
        2,
        "Sample replay: refining elites + fresh restart...",
        1300,
      );
      await stage("judging", 2, "Sample replay: re-scoring the new pool...", 1000);
      await stage("grounding", 2, "Sample replay: auditing refined claims...", 700);
      let finalRun = await generationDone(2, 900);

      if (payload.enable_expansion !== false) {
        await stage(
          "expanding",
          2,
          "Sample replay: writing the winner blueprint...",
          1400,
        );
        finalRun = full;
        job.emit({ type: "expansion_completed", winner_name: full.best_idea.name });
        await wait(400, job.signal);
      }
      storeRun(finalRun);
      job.emit({ type: "run_completed", run_id: runId, state: finalRun });
    } finally {
      runsInProgress.delete(runId);
    }
  }

  // ---------------------------------------------------------------------------
  // Provider calls (visitor's own key, straight from the browser)
  // ---------------------------------------------------------------------------

  const ALTERNATIVES =
    "You can try another provider (OpenRouter and Gemini tend to allow browser requests), switch on Offline Demo Mode, or run Idea Forge locally with python web_ui.py.";

  /** An error whose message was written here and is safe to show to the visitor. */
  class FriendlyError extends Error {}

  function friendlyText(error) {
    if (error instanceof FriendlyError) return error.message;
    return `Something went wrong during this run. ${ALTERNATIVES}`;
  }

  // Provider error bodies can echo part of a key, so they are never shown.
  function httpError(name, status, body) {
    const badKey = status === 400 && /api[ _-]?key/i.test(body);
    if (status === 401 || status === 403 || badKey) {
      return new FriendlyError(
        `${name} rejected the API key (HTTP ${status}). Check the key and its permissions. ${ALTERNATIVES}`,
      );
    }
    if (status === 402 || status === 429) {
      return new FriendlyError(
        `${name} reported a rate limit or insufficient credit (HTTP ${status}). Wait a moment or check your account. ${ALTERNATIVES}`,
      );
    }
    if (status === 400 || status === 404 || status === 422) {
      return new FriendlyError(
        `${name} did not accept the request (HTTP ${status}). The model may be unavailable to your account; set another under "API keys" or in the model override fields. ${ALTERNATIVES}`,
      );
    }
    return new FriendlyError(
      `${name} is having trouble right now (HTTP ${status}). ${ALTERNATIVES}`,
    );
  }

  function buildRequest(role, system, user, minimal) {
    const { provider, model, credential } = role;
    const base = (credential.baseUrl || PROVIDERS[provider].base).replace(/\/+$/, "");

    if (provider === "gemini") {
      return {
        url: `${base}/models/${encodeURIComponent(model)}:generateContent`,
        headers: { "x-goog-api-key": credential.key },
        body: {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: { responseMimeType: "application/json" },
        },
      };
    }
    if (provider === "anthropic") {
      return {
        url: `${base}/messages`,
        headers: {
          "x-api-key": credential.key,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: {
          model,
          max_tokens: 8192,
          system,
          messages: [{ role: "user", content: user }],
        },
      };
    }
    return {
      url: `${base}/chat/completions`,
      headers: { Authorization: `Bearer ${credential.key}` },
      body: {
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        ...(minimal ? {} : { response_format: { type: "json_object" } }),
      },
    };
  }

  function readReply(provider, data) {
    if (provider === "gemini") {
      const parts = data.candidates?.[0]?.content?.parts || [];
      const usage = data.usageMetadata || {};
      return {
        text: parts
          .filter((part) => !part.thought)
          .map((part) => part.text || "")
          .join(""),
        input: usage.promptTokenCount,
        output: usage.candidatesTokenCount,
      };
    }
    if (provider === "anthropic") {
      const blocks = data.content || [];
      return {
        text: blocks
          .filter((block) => block.type === "text")
          .map((block) => block.text)
          .join(""),
        input: data.usage?.input_tokens,
        output: data.usage?.output_tokens,
      };
    }
    const content = data.choices?.[0]?.message?.content;
    return {
      text: Array.isArray(content)
        ? content.map((part) => part.text || "").join("")
        : content || "",
      input: data.usage?.prompt_tokens,
      output: data.usage?.completion_tokens,
    };
  }

  function parseJsonObject(text) {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  }

  /** Counts calls and tokens, and enforces the visitor's "Max API Calls" setting. */
  function createMeter(maxCalls) {
    const summary = {
      total_calls: 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      estimated_cost_usd: 0,
      by_model: {},
    };
    return {
      summary,
      remaining: () => (maxCalls ? maxCalls - summary.total_calls : Infinity),
      beginCall(model) {
        summary.total_calls += 1;
        summary.by_model[model] ??= {
          calls: 0,
          prompt_tokens: 0,
          completion_tokens: 0,
          cost_usd: 0,
        };
        summary.by_model[model].calls += 1;
      },
      addTokens(model, input, output) {
        const prompt = Number(input) || 0;
        const completion = Number(output) || 0;
        summary.prompt_tokens += prompt;
        summary.completion_tokens += completion;
        summary.total_tokens += prompt + completion;
        summary.by_model[model].prompt_tokens += prompt;
        summary.by_model[model].completion_tokens += completion;
      },
    };
  }

  async function sendRequest(ctx, role, system, user, minimal) {
    const { name } = PROVIDERS[role.provider];
    const request = buildRequest(role, system, user, minimal);
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timer = setTimeout(cancel, REQUEST_TIMEOUT_MS);
    ctx.signal?.addEventListener("abort", cancel);
    if (ctx.signal?.aborted) cancel();
    ctx.meter.beginCall(role.model);

    try {
      const res = await nativeFetch(request.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...request.headers },
        body: JSON.stringify(request.body),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
      });
      const body = await res.text();
      if (!res.ok) return { status: res.status, body };
      const reply = readReply(role.provider, JSON.parse(body));
      ctx.meter.addTokens(role.model, reply.input, reply.output);
      return { status: res.status, reply };
    } catch (error) {
      if (ctx.signal?.aborted) throw error;
      if (error instanceof SyntaxError) {
        throw new FriendlyError(`${name} sent an unreadable response. ${ALTERNATIVES}`);
      }
      const reason = controller.signal.aborted
        ? `${name} took too long to answer.`
        : `Your browser could not reach ${name}. The provider may block direct browser requests (CORS), or the network may be down.`;
      throw new FriendlyError(`${reason} ${ALTERNATIVES}`);
    } finally {
      clearTimeout(timer);
      ctx.signal?.removeEventListener("abort", cancel);
    }
  }

  /** Asks for JSON, retrying once if JSON mode is refused or the reply does not parse. */
  async function askForJson(ctx, role, system, user, isUsable) {
    const { name } = PROVIDERS[role.provider];
    let minimal = false;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const result = await sendRequest(ctx, role, system, user, minimal);
      const canRetry = attempt === 1 && ctx.meter.remaining() > ctx.reserve;
      if (result.reply) {
        const data = parseJsonObject(result.reply.text);
        if (data && isUsable(data)) return data;
        if (!canRetry) break;
      } else {
        const error = httpError(name, result.status, result.body);
        const jsonModeRefused =
          result.status === 400 && /response_format|json/i.test(result.body);
        if (!canRetry || !jsonModeRefused) throw error;
        minimal = true;
      }
    }
    throw new FriendlyError(
      `${name} did not return the structured answer this run needs. A stronger model usually helps. ${ALTERNATIVES}`,
    );
  }

  // ---------------------------------------------------------------------------
  // Prompts and reply cleanup. Field names match the bundled sample run.
  // ---------------------------------------------------------------------------

  const IDEA_FIELDS = `"name": "Short name: subtitle", "description": "...", "key_mechanism": "...", "why_interesting": "...", "feasibility_notes": "...", "risks_or_open_questions": ["..."]`;

  function systemPrompt(role, payload) {
    const style = STYLE_RULES[payload.style] || STYLE_RULES.balanced;
    return `You are ${role} in IdeaForge, a multi-agent evolutionary idea harness. ${style} Mark estimates as estimates and never present an invented number as measured. Reply with one JSON object only, with no markdown fences.`;
  }

  function goalBlock(payload) {
    const seed = payload.seed_context
      ? `\nSeed context / constraints: ${payload.seed_context}`
      : "";
    return `Domain: ${payload.domain}\nGoal: ${payload.goal}${seed}`;
  }

  const text = (value, fallback = "") => {
    if (typeof value === "string") return value.trim() || fallback;
    if (value === null || value === undefined) return fallback;
    return typeof value === "object" ? JSON.stringify(value, null, 2) : String(value);
  };
  const list = (value) => (Array.isArray(value) ? value : value ? [value] : []);
  const texts = (value) =>
    list(value)
      .map((item) => text(item))
      .filter(Boolean);
  const round2 = (value) => Math.round(value * 100) / 100;
  const clampInt = (value, min, max) =>
    Math.min(max, Math.max(min, Math.trunc(Number(value)) || min));

  function makeIdea(raw, { id, generation, source, step }) {
    return {
      id,
      name: text(raw.name, "Untitled idea"),
      description: text(raw.description),
      key_mechanism: text(raw.key_mechanism),
      why_interesting: text(raw.why_interesting),
      feasibility_notes: text(raw.feasibility_notes),
      risks_or_open_questions: texts(raw.risks_or_open_questions),
      scores: null,
      claim_grounding: null,
      expansion: null,
      refinement_history: [step],
      generation_created: generation,
      lens_or_source: source,
    };
  }

  const ideaId = (generation, index) =>
    `idea-gen${generation}-${String(index + 1).padStart(2, "0")}`;

  async function draftIdea(ctx, role, lens, generation, avoid) {
    const avoidText = avoid.length
      ? `\nTake a fundamentally different direction from these ideas: ${avoid.join("; ")}`
      : "";
    const data = await askForJson(
      ctx,
      role,
      systemPrompt("an idea generation agent", ctx.payload),
      `${goalBlock(ctx.payload)}\n\nWork through this lens: ${lens}${avoidText}\n\nPropose one specific, non-obvious idea that could really be built. Return {${IDEA_FIELDS}}`,
      (reply) => Boolean(reply.name && reply.description),
    );
    const isRestart = avoid.length > 0;
    return (index) =>
      makeIdea(data, {
        id: ideaId(generation, index),
        generation,
        source: lens,
        step: {
          iteration: generation,
          action: isRestart ? "goal_restart" : "initial_seed",
          model_used: role.model,
          critique_addressed: "N/A (fresh generation from goal)",
          changes_made: isRestart
            ? "Fresh-from-goal restart to keep the pool diverse."
            : `Initial seed generation (${lens}).`,
          previous_score: null,
          new_score: null,
        },
      });
  }

  /** Keeps every draft that worked, and fails only when none did. */
  async function draftBatch(ctx, count) {
    const lenses = LENSES[ctx.payload.domain] || LENSES.general;
    const results = await Promise.allSettled(
      lenses.slice(0, count).map((lens, i) => {
        const role = ctx.generators[i % ctx.generators.length];
        return draftIdea(ctx, role, lens, 1, []);
      }),
    );
    const drafts = results.filter((r) => r.status === "fulfilled").map((r) => r.value);
    if (!drafts.length) throw results[0].reason;
    return drafts.map((build, index) => build(index));
  }

  const DIMENSIONS = Object.keys(SCORE_WEIGHTS);

  async function judgeOnce(ctx, role, ideas) {
    const pool = ideas.map((idea) => ({
      id: idea.id,
      name: idea.name,
      description: idea.description,
      key_mechanism: idea.key_mechanism,
      why_interesting: idea.why_interesting,
      feasibility_notes: idea.feasibility_notes,
      risks_or_open_questions: idea.risks_or_open_questions,
    }));
    const data = await askForJson(
      ctx,
      role,
      systemPrompt("a strict, comparative judge", ctx.payload),
      `${goalBlock(ctx.payload)}\n\nCompare these candidates and score each from 1 to 10 (decimals allowed) on novelty, feasibility, interestingness, clarity, and goal_alignment. Use the full range; reserve 9+ for exceptional work.\n\n${JSON.stringify(pool)}\n\nReturn {"evaluations": [{"id": "...", "novelty": 0, "feasibility": 0, "interestingness": 0, "clarity": 0, "goal_alignment": 0, "critique": "...", "improvement_directive": "..."}]} with one entry per candidate.`,
      (reply) => Array.isArray(reply.evaluations) && reply.evaluations.length > 0,
    );
    return new Map(data.evaluations.filter(Boolean).map((e) => [String(e.id), e]));
  }

  async function judgeIdeas(ctx, ideas) {
    // The first pass is required; extra opinions are dropped if they fail or exceed the cap.
    const passes = [await judgeOnce(ctx, ctx.judges[0], ideas)];
    for (const role of ctx.judges.slice(1)) {
      if (ctx.meter.remaining() <= ctx.reserve) break;
      try {
        passes.push(await judgeOnce(ctx, role, ideas));
      } catch (error) {
        if (ctx.signal?.aborted) throw error;
      }
    }

    const scored = [];
    for (const idea of ideas) {
      const reviews = passes.map((pass) => pass.get(idea.id)).filter(Boolean);
      if (!reviews.length) continue;
      const scores = {};
      for (const dimension of DIMENSIONS) {
        const values = reviews.map((review) =>
          Math.min(10, Math.max(1, Number(review[dimension]) || 1)),
        );
        scores[dimension] = round2(values.reduce((a, b) => a + b, 0) / values.length);
      }
      scores.overall = round2(
        DIMENSIONS.reduce((sum, d) => sum + scores[d] * SCORE_WEIGHTS[d], 0),
      );
      scores.critique = text(reviews[0].critique, "No critique returned.");
      scores.improvement_directive = text(reviews[0].improvement_directive);
      idea.scores = scores;
      idea.refinement_history[idea.refinement_history.length - 1].new_score =
        scores.overall;
      scored.push(idea);
    }
    if (!scored.length) {
      throw new FriendlyError(
        `The judge did not score any of the ideas. A stronger model usually helps. ${ALTERNATIVES}`,
      );
    }
    return scored.sort((a, b) => b.scores.overall - a.scores.overall);
  }

  async function groundClaims(ctx, ideas) {
    const pool = ideas.map(
      ({ id, name, description, key_mechanism, feasibility_notes }) => ({
        id,
        name,
        description,
        key_mechanism,
        feasibility_notes,
      }),
    );
    const data = await askForJson(
      ctx,
      ctx.judges[0],
      systemPrompt("a claim-grounding auditor", ctx.payload),
      `Audit the quantitative and strong factual claims in these ideas. You have no web access, so judge only from reasoning.\n\n${JSON.stringify(pool)}\n\nReturn {"audits": [{"id": "...", "summary": "...", "audited_claims": [{"claim": "...", "status": "grounded bound" | "plausible with caveat" | "estimated / unverified", "justification_or_caveat": "..."}]}]}`,
      (reply) => Array.isArray(reply.audits),
    );
    for (const audit of data.audits.filter(Boolean)) {
      const idea = ideas.find((candidate) => candidate.id === String(audit.id));
      if (!idea) continue;
      idea.claim_grounding = {
        summary: text(audit.summary, "No summary returned."),
        audited_claims: list(audit.audited_claims)
          .filter((claim) => claim && typeof claim === "object")
          .map((claim) => ({
            claim: text(claim.claim),
            status: text(claim.status, "estimated / unverified"),
            justification_or_caveat: text(claim.justification_or_caveat),
          })),
      };
    }
  }

  async function refineElites(ctx, elites, generation) {
    const pool = elites.map((elite) => ({
      id: elite.id,
      name: elite.name,
      description: elite.description,
      key_mechanism: elite.key_mechanism,
      feasibility_notes: elite.feasibility_notes,
      critique: elite.scores.critique,
      improvement_directive: elite.scores.improvement_directive,
    }));
    const data = await askForJson(
      ctx,
      ctx.refiner,
      systemPrompt("a refinement agent", ctx.payload),
      `${goalBlock(ctx.payload)}\n\nImprove each idea by resolving its critique with a concrete change of mechanism, not a rewording. You may borrow a mechanism from another idea; if you do, set action to "hybridization".\n\n${JSON.stringify(pool)}\n\nReturn {"refined": [{"parent_id": "...", "action": "stress_test_refinement" | "hybridization", "changes_made": "...", ${IDEA_FIELDS}}]} with one entry per idea.`,
      (reply) => Array.isArray(reply.refined) && reply.refined.some((r) => r?.name),
    );
    return data.refined
      .filter((raw) => raw?.name)
      .slice(0, elites.length)
      .map((raw, index) => {
        const parent =
          elites.find((elite) => elite.id === String(raw.parent_id)) || elites[index];
        const action =
          raw.action === "hybridization" ? "hybridization" : "stress_test_refinement";
        const idea = makeIdea(raw, {
          id: ideaId(generation, index),
          generation,
          source: `Refined from ${parent.id} (${action})`,
          step: {
            iteration: generation,
            action,
            model_used: ctx.refiner.model,
            critique_addressed: parent.scores.critique,
            changes_made: text(raw.changes_made, "Refined to address the critique."),
            previous_score: parent.scores.overall,
            new_score: null,
          },
        });
        idea.refinement_history.unshift(...clone(parent.refinement_history));
        return idea;
      });
  }

  async function writeExpansion(ctx, role, run) {
    const { name, description, key_mechanism, feasibility_notes, scores } = run.best_idea;
    const idea = { name, description, key_mechanism, feasibility_notes, scores };
    const raw = await askForJson(
      ctx,
      role,
      systemPrompt("a principal architect writing an execution blueprint", ctx.payload),
      `${goalBlock(ctx.payload)}\n\nExpand this winning idea into a concrete blueprint. Address the judge's critique directly.\n\n${JSON.stringify(idea)}\n\nReturn {"executive_summary": "...", "concrete_architecture_or_plan": "numbered plain-text steps", "core_interfaces_or_specs": "plain text", "concrete_example_walkthrough": "plain text", "step_by_step_mvp_roadmap": [{"phase_name": "...", "deliverables": ["..."], "success_criteria": "..."}], "edge_cases_and_mitigations": [{"failure_mode": "...", "mitigation": "..."}], "validation_and_success_metrics": ["..."], "first_48_hours_action_plan": ["..."]}`,
      (reply) => Boolean(reply.executive_summary),
    );
    const objects = (value) => list(value).filter((x) => x && typeof x === "object");
    return {
      executive_summary: text(raw.executive_summary),
      concrete_architecture_or_plan: text(raw.concrete_architecture_or_plan),
      core_interfaces_or_specs: text(raw.core_interfaces_or_specs),
      concrete_example_walkthrough: text(raw.concrete_example_walkthrough),
      step_by_step_mvp_roadmap: objects(raw.step_by_step_mvp_roadmap).map((phase) => ({
        phase_name: text(phase.phase_name, "Phase"),
        deliverables: texts(phase.deliverables),
        success_criteria: text(phase.success_criteria),
      })),
      edge_cases_and_mitigations: objects(raw.edge_cases_and_mitigations).map((risk) => ({
        failure_mode: text(risk.failure_mode),
        mitigation: text(risk.mitigation),
      })),
      validation_and_success_metrics: texts(raw.validation_and_success_metrics),
      first_48_hours_action_plan: texts(raw.first_48_hours_action_plan),
      model_used: `${role.provider}/${role.model}`,
    };
  }

  // ---------------------------------------------------------------------------
  // Live runs
  // ---------------------------------------------------------------------------

  function makeRole(provider, tier, modelOverride) {
    const credential = getCredential(provider);
    const model = modelOverride || credential.model || PROVIDERS[provider][tier];
    return { provider, credential, model };
  }

  function createLiveContext(payload, signal) {
    const primary = payload.primary_provider;
    const generator = payload.gen_provider || primary;
    const alternates = list(payload.alt_providers).includes("all")
      ? readyProviders()
      : list(payload.alt_providers);
    const extraGenerators = alternates.filter(
      (id) => id !== generator && getCredential(id),
    );
    const judge = makeRole(
      payload.judge_provider || primary,
      "strong",
      payload.judge_model,
    );
    const judges = Array(clampInt(payload.judge_passes, 1, LIVE_LIMITS.passes)).fill(
      judge,
    );
    if (payload.second_opinion_provider) {
      judges.push(makeRole(payload.second_opinion_provider, "strong", null));
    }
    return {
      payload,
      signal,
      meter: createMeter(payload.max_calls),
      reserve: 0,
      generators: [
        makeRole(generator, "gen", payload.gen_model),
        ...extraGenerators.map((id) => makeRole(id, "gen", null)),
      ],
      judges,
      refiner: makeRole(
        payload.refine_provider || primary,
        "strong",
        payload.refine_model,
      ),
    };
  }

  async function runLive(job, payload) {
    const ctx = createLiveContext(payload, job.signal);
    const { meter } = ctx;
    const wantsExpansion = payload.enable_expansion !== false;
    const maxIters = clampInt(payload.max_iters, 1, LIVE_LIMITS.iters);
    const batch = Math.min(
      clampInt(payload.batch_size, 2, LIVE_LIMITS.batch),
      meter.remaining() - 1,
    );
    const eliteCount = clampInt(payload.elite_count, 1, 5);
    const threshold = Number(payload.score_threshold) || 8.8;
    const expansionReserve = wantsExpansion && meter.remaining() > batch + 1 ? 1 : 0;

    const { max_calls: maxCalls, ...config } = payload;
    const run = {
      run_id: createRunId(payload.domain),
      timestamp_utc: new Date().toISOString(),
      domain: payload.domain,
      goal: payload.goal,
      seed_context: payload.seed_context || null,
      config: { ...config, max_calls: maxCalls || null, demo_mode: false },
      completed_iterations: 0,
      stop_reason: `Maximum iterations reached (${maxIters}).`,
      best_idea: null,
      elites: [],
      iterations: [],
      cost_summary: meter.summary,
    };
    const stage = (name, iteration, detail) =>
      job.emit({ type: "stage_changed", stage: name, iteration, detail });
    const finish = () => {
      storeRun(run);
      job.emit({ type: "run_completed", run_id: run.run_id, state: clone(run) });
    };

    try {
      let pool = [];
      for (let iteration = 1; iteration <= maxIters; iteration += 1) {
        // While drafting, also hold back the call that will judge this generation.
        ctx.reserve = expansionReserve + 1;
        if (iteration === 1) {
          stage("generating", 1, `Drafting ${batch} ideas through different lenses...`);
          pool = await draftBatch(ctx, batch);
        } else {
          stage("refining", iteration, `Refining ${run.elites.length} elite idea(s)...`);
          pool = await refineElites(ctx, run.elites, iteration);
          if (payload.enable_diversity_restart && meter.remaining() > ctx.reserve) {
            stage("refining", iteration, "Adding a fresh idea for diversity...");
            const avoid = run.elites.map((elite) => elite.name);
            try {
              const build = await draftIdea(
                ctx,
                ctx.generators[0],
                RESTART_LENS,
                iteration,
                avoid,
              );
              pool.push(build(pool.length));
            } catch (error) {
              if (job.signal.aborted) throw error;
            }
          }
          pool.push(clone(run.elites[0]));
        }

        ctx.reserve = expansionReserve;
        stage("judging", iteration, `Scoring ${pool.length} ideas on 5 dimensions...`);
        pool = await judgeIdeas(ctx, pool);
        const elites = pool.slice(0, eliteCount);

        if (payload.enable_claim_grounding && meter.remaining() > ctx.reserve) {
          stage("grounding", iteration, "Auditing the claims in the top ideas...");
          try {
            await groundClaims(ctx, elites);
          } catch (error) {
            // The audit is optional, so the run continues without it.
            if (job.signal.aborted) throw error;
          }
        }

        const total = pool.reduce((sum, idea) => sum + idea.scores.overall, 0);
        run.iterations.push({
          iteration,
          candidates_evaluated: pool.length,
          top_score: pool[0].scores.overall,
          mean_score: round2(total / pool.length),
          selected_elite_ids: elites.map((elite) => elite.id),
          all_candidates: clone(pool),
        });
        run.elites = clone(elites);
        run.best_idea = clone(elites[0]);
        run.completed_iterations = iteration;
        runsInProgress.set(run.run_id, clone(run));
        job.emit({
          type: "generation_completed",
          iteration,
          top_score: pool[0].scores.overall,
          cost_summary: clone(meter.summary),
          state: clone(run),
          run_id: run.run_id,
        });

        if (pool[0].scores.overall >= threshold) {
          run.stop_reason = `Score threshold reached (${pool[0].scores.overall.toFixed(2)} >= ${threshold.toFixed(2)}) at Generation ${iteration}.`;
          break;
        }
        // Another generation needs at least a refine call and a judge call.
        if (iteration < maxIters && meter.remaining() < ctx.reserve + 2) {
          run.stop_reason = `API call limit reached (${maxCalls}) at Generation ${iteration}.`;
          break;
        }
      }

      if (wantsExpansion && meter.remaining() > 0) {
        ctx.reserve = 0;
        stage("expanding", run.completed_iterations, "Writing the winner's blueprint...");
        attachExpansion(run, await writeExpansion(ctx, ctx.refiner, run));
        job.emit({ type: "expansion_completed", winner_name: run.best_idea.name });
      }
      finish();
    } catch (error) {
      // Keep whatever the visitor already paid for, then report the problem.
      if (!job.signal.aborted && run.best_idea) {
        run.stop_reason = "Stopped early because a provider call failed.";
        finish();
      }
      throw error;
    } finally {
      runsInProgress.delete(run.run_id);
    }
  }

  /** Used when a run other than the sample is expanded without a key. */
  function templateExpansion(run) {
    const idea = run.best_idea;
    const risks = idea.risks_or_open_questions || [];
    return {
      executive_summary: `${idea.description}\n\nThis is an offline outline assembled from the idea's own fields. Add an API key to generate a full blueprint.`,
      concrete_architecture_or_plan: `1. Core mechanism: ${idea.key_mechanism}\n2. Build approach: ${idea.feasibility_notes}`,
      core_interfaces_or_specs:
        "Not generated offline. Start by writing down the inputs, outputs, and failure behavior of the core mechanism.",
      concrete_example_walkthrough:
        "Not generated offline. Pick one realistic case for the goal and trace it through the core mechanism by hand.",
      step_by_step_mvp_roadmap: [
        {
          phase_name: "Phase 1: Prove the core mechanism",
          deliverables: [
            "A minimal prototype of the key mechanism on one realistic case.",
          ],
          success_criteria: "The prototype shows the claimed behavior on that case.",
        },
        {
          phase_name: "Phase 2: Test the open risks",
          deliverables: risks.length
            ? risks
            : ["List and test the riskiest assumptions."],
          success_criteria: "Each risk is resolved, bounded, or accepted in writing.",
        },
      ],
      edge_cases_and_mitigations: risks.map((risk) => ({
        failure_mode: risk,
        mitigation:
          idea.scores?.improvement_directive ||
          "Test this early with a small experiment.",
      })),
      validation_and_success_metrics: [
        "Compare the prototype against the current way of solving the goal.",
      ],
      first_48_hours_action_plan: [
        "Write a one-page description of the core mechanism.",
        "Build the smallest possible test of its riskiest assumption.",
        "Decide whether to continue based on the result.",
      ],
      model_used: "offline outline (no AI call)",
    };
  }

  // ---------------------------------------------------------------------------
  // Routes
  // ---------------------------------------------------------------------------

  function apiPath(url) {
    const parsed = new URL(String(url), window.location.href);
    const isApi =
      parsed.origin === window.location.origin && parsed.pathname.startsWith("/api/");
    return isApi ? parsed.pathname : null;
  }

  const json = (data, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  const failure = (status, detail) => json({ detail }, status);

  function getProviders() {
    const ready = readyProviders();
    const keys = savedKeys();
    return {
      primary_provider: ready[0] || "gemini",
      available_providers: ready,
      providers: Object.entries(PROVIDERS).map(([provider, info]) => ({
        provider,
        name: info.name,
        status: ready.includes(provider) ? "ready" : "missing key",
        env: info.env,
        gen_model: keys[provider]?.model || info.gen,
        strong_model: keys[provider]?.model || info.strong,
      })),
      default_goals: DEFAULT_GOALS,
      effort_presets: EFFORT_PRESETS,
    };
  }

  function startRunRequest(payload) {
    if (payload.demo_mode) {
      return json({ job_id: startJob((job) => replaySample(job, payload)).id });
    }

    const wanted = [
      payload.primary_provider,
      payload.gen_provider,
      payload.judge_provider,
      payload.refine_provider,
      payload.second_opinion_provider,
    ];
    const missing = wanted.find((id, i) => (i === 0 || id) && !getCredential(id));
    if (missing !== undefined) {
      const name = PROVIDERS[missing]?.name || "that provider";
      const message = `A live run needs your own API key for ${name}. Add one under "API keys", or turn on Offline Demo Mode (under Advanced) to run without a key.`;
      openKeyDialog(missing, message);
      return failure(400, message);
    }
    if (!payload.goal) {
      return failure(400, "Please describe a goal before starting a live run.");
    }
    if (payload.max_calls && payload.max_calls < 3) {
      return failure(400, "A live run needs a Max API Calls value of at least 3 (or 0).");
    }
    return json({ job_id: startJob((job) => runLive(job, payload)).id });
  }

  async function expandRunRequest(stem, payload) {
    if (runsInProgress.has(stem)) {
      return failure(409, "This run is still in progress. Try again when it finishes.");
    }
    const found = await findRun(stem);
    if (!found) return failure(404, "Run not found.");
    const run = clone(found);
    if (!run.best_idea) return failure(400, "This run has no winning idea to expand.");

    if (payload.demo_mode || !getCredential(payload.provider)) {
      const sample = await loadSample().catch(() => null);
      const isSample = sample?.best_idea.name === run.best_idea.name;
      attachExpansion(
        run,
        isSample ? clone(sample.best_idea.expansion) : templateExpansion(run),
      );
    } else {
      const meter = createMeter(null);
      const ctx = {
        payload: { ...run, style: payload.style },
        signal: null,
        meter,
        reserve: 0,
      };
      const role = makeRole(payload.provider, "strong", payload.model);
      try {
        attachExpansion(run, await writeExpansion(ctx, role, run));
      } catch (error) {
        return failure(502, friendlyText(error));
      }
      const cost = run.cost_summary;
      for (const field of [
        "total_calls",
        "prompt_tokens",
        "completion_tokens",
        "total_tokens",
      ]) {
        cost[field] = (cost[field] || 0) + meter.summary[field];
      }
    }
    // The bundled sample is read-only and already has its blueprint.
    if (sessionRuns.has(stem)) storeRun(run);
    return json(run);
  }

  async function handleApi(path, method, body) {
    if (path === "/api/providers") return json(getProviders());
    if (path === "/api/runs") return json({ runs: await listRuns() });
    if (path === "/api/runs/start" && method === "POST") {
      return startRunRequest(JSON.parse(body));
    }

    const match = /^\/api\/runs\/([^/]+)(?:\/(markdown|expand))?$/.exec(path);
    if (!match) return failure(404, "Not found.");
    const stem = decodeURIComponent(match[1]);
    if (match[2] === "expand" && method === "POST") {
      return expandRunRequest(stem, JSON.parse(body || "{}"));
    }
    if (match[2] === "markdown") {
      const markdown = await markdownFor(stem);
      if (markdown === null) return failure(404, "Run not found.");
      return new Response(markdown, {
        headers: { "Content-Type": "text/markdown; charset=utf-8" },
      });
    }
    const run = await findRun(stem);
    return run ? json(run) : failure(404, "Run not found.");
  }

  window.fetch = async (input, init) => {
    const isRequest = input instanceof Request;
    const path = apiPath(isRequest ? input.url : input);
    if (path === null) return nativeFetch(input, init);
    const method = init?.method || (isRequest ? input.method : "GET");
    const body = init?.body ?? (isRequest ? await input.text() : undefined);
    try {
      return await handleApi(path, method.toUpperCase(), body);
    } catch (error) {
      return failure(500, friendlyText(error));
    }
  };
  window.EventSource = DemoEventSource;

  // The Studio's download and raw JSON controls are plain links, which fetch never sees.
  async function handleApiLink(event) {
    if (event.type === "auxclick" && event.button !== 1) return;
    const link = event.target instanceof Element && event.target.closest("a[href]");
    const path = link && apiPath(link.href);
    if (!path) return;
    event.preventDefault();

    const isDownload = link.hasAttribute("download");
    // Open the tab before awaiting, or popup blockers will stop it.
    const tab = isDownload ? null : window.open("", "_blank");
    const res = await window.fetch(path);
    const content = isDownload
      ? await res.text()
      : JSON.stringify(await res.json(), null, 2);
    const type = isDownload ? "text/markdown" : "application/json";
    const url = URL.createObjectURL(new Blob([content], { type }));
    if (tab) {
      tab.location.href = url;
    } else if (isDownload && res.ok) {
      const temporary = document.createElement("a");
      temporary.href = url;
      temporary.download = `${decodeURIComponent(path.split("/")[3])}.md`;
      document.body.append(temporary);
      temporary.click();
      temporary.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  document.addEventListener("click", handleApiLink, true);
  document.addEventListener("auxclick", handleApiLink, true);

  // ---------------------------------------------------------------------------
  // Key dialog and notice
  // ---------------------------------------------------------------------------

  const dialog = document.createElement("dialog");
  dialog.className = "demo-dialog";
  dialog.setAttribute("aria-labelledby", "demoKeyTitle");
  dialog.innerHTML = `
    <h2 id="demoKeyTitle">Use your own API key</h2>
    <p>
      Your key is stored only in this browser and sent only to the provider you choose.
      It is cleared when you close this tab unless you ask to remember it. Your provider
      bills you for live runs; this demo does not estimate the cost.
    </p>
    <form novalidate>
      <div class="field">
        <label for="demoProvider">Provider</label>
        <select id="demoProvider"></select>
      </div>
      <div class="field" id="demoBaseField">
        <label for="demoBaseUrl">Base URL</label>
        <input type="url" id="demoBaseUrl" placeholder="https://example.com/v1" />
      </div>
      <div class="field">
        <label for="demoKey">API key</label>
        <input type="password" id="demoKey" autocomplete="off" spellcheck="false" />
      </div>
      <div class="field">
        <label for="demoModel" id="demoModelLabel">Model (optional)</label>
        <input type="text" id="demoModel" autocomplete="off" spellcheck="false" />
      </div>
      <label class="demo-check">
        <input type="checkbox" id="demoRemember" />
        <span>Remember on this device</span>
      </label>
      <p class="demo-status" id="demoKeyStatus" role="status"></p>
      <div class="demo-actions">
        <button type="submit" class="btn-primary">Save</button>
        <button type="button" class="btn-secondary" id="demoForget">Forget key</button>
        <button type="button" class="btn-secondary" id="demoClose">Close</button>
      </div>
    </form>`;
  document.body.append(dialog);
  for (const [id, info] of Object.entries(PROVIDERS)) {
    byId("demoProvider").add(new Option(info.name, id));
  }

  const setStatus = (message) => {
    byId("demoKeyStatus").textContent = message;
  };

  function syncDialog() {
    const provider = byId("demoProvider").value;
    const credential = getCredential(provider);
    const isCustom = provider === "custom";
    byId("demoBaseField").hidden = !isCustom;
    byId("demoBaseUrl").value = credential?.baseUrl || "";
    byId("demoKey").value = "";
    byId("demoKey").placeholder = credential
      ? "Saved. Enter a new key to replace it."
      : "Paste your key";
    byId("demoModelLabel").textContent = isCustom ? "Model" : "Model (optional)";
    byId("demoModel").value = credential?.model || "";
    byId("demoModel").placeholder = PROVIDERS[provider].strong || "Model name";
    byId("demoRemember").checked = isRemembered(provider);
    byId("demoForget").disabled = !credential;
  }

  function openKeyDialog(provider, message = "") {
    const fallback = readyProviders()[0] || "gemini";
    byId("demoProvider").value = Object.hasOwn(PROVIDERS, provider || "")
      ? provider
      : fallback;
    syncDialog();
    setStatus(message);
    if (!dialog.open) dialog.showModal();
    byId("demoKey").focus();
  }

  function syncNotice() {
    byId("demoNotice").hidden = readyProviders().length > 0;
  }

  /** Refreshes the Studio's own provider list, then matches the demo toggle to it. */
  async function refreshStudio() {
    syncNotice();
    if (typeof window.loadProviders !== "function") return;
    await window.loadProviders();
    byId("optDemo").checked = readyProviders().length === 0;
  }

  /** Keys must travel encrypted, except to a model server on the visitor's machine. */
  function isAllowedBaseUrl(value) {
    try {
      const { protocol, hostname } = new URL(value);
      const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
      return protocol === "https:" || (protocol === "http:" && isLocal);
    } catch {
      return false;
    }
  }

  dialog.querySelector("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const provider = byId("demoProvider").value;
    const key = byId("demoKey").value.trim() || getCredential(provider)?.key;
    const model = byId("demoModel").value.trim();
    const baseUrl = provider === "custom" ? byId("demoBaseUrl").value.trim() : "";
    if (!key) {
      setStatus("Enter an API key first.");
      byId("demoKey").focus();
      return;
    }
    if (provider === "custom" && !isAllowedBaseUrl(baseUrl)) {
      setStatus(
        "Enter a base URL that starts with https:// (http:// for localhost only).",
      );
      byId("demoBaseUrl").focus();
      return;
    }
    if (provider === "custom" && !model) {
      setStatus("Enter the model name your server expects.");
      byId("demoModel").focus();
      return;
    }
    saveCredential(provider, { key, model, baseUrl }, byId("demoRemember").checked);
    byId("demoKey").value = "";
    dialog.close();
    await refreshStudio();
  });

  byId("demoForget").addEventListener("click", async () => {
    const provider = byId("demoProvider").value;
    forgetCredential(provider);
    syncDialog();
    setStatus(`${PROVIDERS[provider].name} key removed from this browser.`);
    byId("demoKey").focus();
    await refreshStudio();
  });
  byId("demoProvider").addEventListener("change", () => {
    syncDialog();
    setStatus("");
  });
  byId("demoClose").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    byId("demoKey").value = "";
  });

  byId("demoKeyBtn").addEventListener("click", () => openKeyDialog());
  byId("demoNoticeKey").addEventListener("click", () => openKeyDialog());
  byId("demoNoticeRun").addEventListener("click", () => {
    // The Studio disables its start button while a run is active.
    if (byId("startBtn").disabled) return;
    byId("quickDemoBtn").click();
    byId("progressBanner").scrollIntoView({ block: "nearest" });
  });
  syncNotice();
})();
