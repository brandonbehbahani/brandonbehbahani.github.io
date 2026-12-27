# portfolio-chat

A Cloudflare Worker between the portfolio chat and Gemini. It keeps the API key off the
page, adds the facts about Brandon, and limits abuse. It has no runtime dependencies.

| File                |                                                      |
| ------------------- | ---------------------------------------------------- |
| `src/index.ts`      | Entry point                                          |
| `src/handler.ts`    | Routes, CORS, validation, streaming, errors          |
| `src/rate-limit.ts` | Limits per IP address                                |
| `src/gemini.ts`     | Request to Gemini, and reading its stream            |
| `src/links.ts`      | Keeps, repairs or removes links in answers           |
| `src/knowledge.ts`  | System prompt: the rules and all facts about Brandon |

When the portfolio's data changes, update `src/knowledge.ts` and deploy again. Every fact
there needs a source; the comment at the top of the file lists them.

## Run it locally

```bash
npm install
cp .dev.vars.example .dev.vars   # then put your key in it; the file is ignored by git
npx wrangler dev                 # http://localhost:8787
```

Then start the portfolio from the repository root, on port 3000:

```bash
NEXT_PUBLIC_CHAT_API_URL=http://localhost:8787 npm run dev
```

## Deploy

```bash
npx wrangler login
npx wrangler deploy
npx wrangler secret put GEMINI_API_KEY   # asks for the key
curl https://portfolio-chat.<your-subdomain>.workers.dev/api/health
```

`configured` is `true` once the key is set.

Next, build the portfolio with the Worker's address:

```bash
NEXT_PUBLIC_CHAT_API_URL=https://portfolio-chat.<your-subdomain>.workers.dev npm run build
```

The address is public and is baked in at build time. It is only an
override: without it, the portfolio calls the deployed Worker at
`https://portfolio-chat.brandonbehbahani.workers.dev` (the default in `src/lib/chatApi.ts`).
If the Worker errors (for example 503 while `GEMINI_API_KEY` is not set, 429, or 5xx) or
cannot be reached, the chat falls back to the on-device web-slm chat. To point the build at a
different Worker from the GitHub Pages workflow, the build step in `.github/workflows/deploy.yml` needs

```yaml
env:
  NEXT_PUBLIC_CHAT_API_URL: ${{ vars.NEXT_PUBLIC_CHAT_API_URL }}
```

and a repository variable with that name (Settings → Secrets and variables → Actions →
Variables).

## Configuration

| Name                    | Default                                                         |                                           |
| ----------------------- | --------------------------------------------------------------- | ----------------------------------------- |
| `GEMINI_API_KEY`        | none                                                            | Secret. Required                          |
| `GEMINI_MODEL`          | `gemini-3.5-flash-lite`                                         |                                           |
| `ALLOWED_ORIGINS`       | the portfolio, `http://localhost:3000`, `http://127.0.0.1:3000` | Separated by commas. Replaces the default |
| `RATE_LIMIT_PER_MINUTE` | `10`                                                            | Per IP address                            |
| `RATE_LIMIT_PER_DAY`    | `100`                                                           | Per IP address                            |

## API

### `POST /api/chat`

```json
{ "messages": [{ "role": "user", "content": "What has Brandon built with Rust?" }] }
```

Roles are `user` and `assistant`, and the last message must be from the user. A message may
have 2,000 characters and the body 64 KiB. Of a longer conversation, only the last 12
messages and 16,000 characters are used.

The answer is a `text/event-stream`:

```
data: {"text":"Brandon built "}

data: {"text":"**Hearth**"}

data: [DONE]
```

If Gemini fails in the middle of an answer, the stream ends with
`data: {"error":"upstream_interrupted"}` and without `[DONE]`. An answer that reaches the
limit of 700 tokens ends with "…".

All other errors are JSON: `{ "error": { "code": "...", "message": "..." } }`

| Status | Code                 |                                                                          |
| ------ | -------------------- | ------------------------------------------------------------------------ |
| 400    | `invalid_request`    | Not JSON, wrong roles, empty, too long                                   |
| 403    | `origin_not_allowed` | `Origin` is missing or not in the list                                   |
| 404    | `not_found`          |                                                                          |
| 405    | `method_not_allowed` |                                                                          |
| 429    | `rate_limited`       | `Retry-After` has the seconds to wait                                    |
| 500    | `internal_error`     | A bug in the Worker                                                      |
| 502    | `upstream_error`     | Gemini failed, refused, was out of quota, or sent nothing for 10 seconds |
| 503    | `not_configured`     | `GEMINI_API_KEY` is missing                                              |

### `GET /api/health`

`{ "ok": true, "configured": true }`. It does not call Gemini.

## Limits and abuse

- **The origin check only stops other websites.** Any program can send a forged `Origin`
  header. The rate limits are the real control.
- **The built-in limiter is approximate.** It counts in the memory of one isolate, and
  Cloudflare runs many of them and restarts them. For a stricter limit, enable the Rate
  Limiting binding described in `wrangler.toml`.
- **Neither one caps the total cost.** Set a budget or quota for the key in Google AI Studio
  or Google Cloud.
- **The free tier of Gemini is small.** On 2026-12-27 it allowed 15 requests per minute for
  this model, for all visitors together. Above that the Worker returns 502, and the
  portfolio switches to the on-device chat.
- Visitor messages go to Google. The Worker does not store or log them.

## Tests

```bash
npm test            # everything; the live test is skipped without GEMINI_API_KEY
npm run test:unit   # no network
npm run test:live   # calls Gemini 4 times
npm run typecheck
```

The tests need Node 22.18 or newer, which runs TypeScript directly, and no installation.
