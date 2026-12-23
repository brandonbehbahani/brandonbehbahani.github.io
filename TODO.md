# TODO — Interactive Project Demo Pages

**Goal:** a visitor who clicks a project on the portfolio can _use_ it — the project's UI or a workable interactive demo, inside the portfolio — not just read about it.

- **BYO API key apps** → UI loads, shows a small "No API key" warning, asks for the visitor's own key (client-side only), and offers an offline/sample mode.
- **Local-software apps** → UI loads as an interactive browser preview and prompts the visitor to download/install the required software, with steps.
- **Pure web / simulator demos** → run fully in the browser (simulators are fine for infra, contracts, and mobile apps).

This file is the work queue for bots and humans. It was written on 2026-12-22 from files read in this repo plus the verified repo facts Brandon supplied (some source repos are private).

---

## 0. Bot workflow rules (verification-first)

Read and follow these every run. If a rule conflicts with a task, the rule wins — stop and ask.

1. **Read this file first**, then `AGENTS.md`. `AGENTS.md` says this Next.js version has breaking changes: read the matching guide in `node_modules/next/dist/docs/` before writing routing/config code (dynamic routes, `generateStaticParams`, static export, `next/dynamic`, `typedRoutes`).
2. **Pick exactly one unchecked task** — the one you were asked for, or else the first unchecked task whose dependencies are done (Shared Foundation before project sections).
3. **Restate the task and write a short plan** (files to read, files to touch, how you'll verify) in your PR description / run notes _before_ editing.
4. **Base every claim on files you actually read.** Don't invent repos, URLs, endpoints, or features. If a fact is missing (e.g. a private repo you can't reach), stop and record it under Open decisions / Run log instead of guessing.
5. **Small diffs.** One task per branch/PR. Don't refactor unrelated code.
6. **Run `npm run verify` after each step** (typecheck + lint + build). If `node_modules/` is missing, run `npm ci` first. It must pass before you check anything off.
7. **Browser-check the built `./out`**: serve it statically (e.g. `npx serve out` or `python3 -m http.server -d out`), open each affected route **directly by URL** (with trailing slash, e.g. `/projects/tidepool-hub/`), **refresh** it, click through it, and check the console for errors. Check light + dark theme and a ~375px mobile width.
8. **Mark `[x]` only with date + evidence** — e.g. `- [x] … — 2026-12-23, verify passed (log excerpt), screenshot docs/demo-screens/tidepool-desktop.png, PR #12`. No evidence → leave it unchecked.
9. **Update the Run log** (section 9) at the end of every run, including failed/blocked runs.
10. **Work on a branch and open a PR.** Never commit to `main`/`master`, **never merge, never deploy** (pushing to main/master triggers the Pages deploy).
11. **No new dependencies** (`package.json`), **no changes to `.github/workflows/deploy.yml`**, and no changes to `next.config.mjs` without Brandon's explicit approval. Record the request under Open decisions.
12. **Never commit secrets** (API keys, `.env`, Firebase/Stripe config with secrets). Never copy content from a **private** repo (Idea Forge, paint-the-planet) into this public repo until Brandon approves it (see Open decisions).

---

## 1. Repo facts (read from this repo on 2026-12-22)

| Fact | Source |
| --- | --- |
| Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4; deps: `clsx`, `lucide-react`, `tailwind-merge` only | `package.json` |
| `output: "export"`, `trailingSlash: true`, `images.unoptimized: true`, `typedRoutes: true`, `reactStrictMode: true` → **static export to `./out`**. No server, API routes, middleware, route handlers with runtime logic, or server actions. Dynamic routes need `generateStaticParams`. `typedRoutes` means `<Link href>` values are type-checked. | `next.config.mjs` |
| `npm run verify` = `npm run typecheck && npm run lint && npm run build` | `package.json` |
| Deploy: on push to `master`/`main` (or manual dispatch) → Node 22, `npm ci`, typecheck + lint, `npm run build`, `touch ./out/.nojekyll`, upload `./out` to GitHub Pages | `.github/workflows/deploy.yml` |
| Only route today: `/` (`src/app/page.tsx`). `src/app/layout.tsx` wraps every route in `EngineProvider` + `EngineCanvas` (WebGL background) + `UnderTheHoodInspector`, sets theme via inline script (`bb-portfolio-theme` in localStorage), metadataBase `https://brandonbehbahani.github.io` | `src/app/` |
| `page.tsx` renders `SiteHeader`, `HeroSection`, `CapabilitiesSection`, `ExperienceSection`, `CaseStudiesSection`, `ContactSection`, `SiteFooter`. Header/footer/hero links are hash anchors (`#work`, `#hero`, …) — on a sub-route these must become `/#work` etc. | `src/app/page.tsx`, `src/components/layout/SiteHeader.tsx`, `SiteFooter.tsx`, `src/components/sections/HeroSection.tsx` |
| **Single project list:** `CASE_STUDIES` in `src/data/projects.ts` (type `CaseStudy`, optional `links.live / repo / writeup`). No other project list exists (other sections only hold capabilities, experience, profile, contact). | `src/data/projects.ts`, grep of `src/` |
| `CaseStudiesSection.tsx` shows all `CASE_STUDIES` in a domain-filtered slideshow (`#work`), with "Source"/"Live" links from `links`, a "Read More" details panel, and a lazy `WALKTHROUGH_REGISTRY` (`next/dynamic`, `ssr: false`) that holds only `"tidepool-hub"` → "Launch Interactive Simulator" button + cyan dot in the slide rail | `src/components/sections/CaseStudiesSection.tsx` |
| `ProjectVisualPreview({ slug })` renders an animated SVG preview for each of the 6 slugs | `src/components/walkthroughs/ProjectVisuals.tsx` |
| Tidepool walkthrough: `TidepoolWalkthrough` (4 scenes: Back Project, Early Conviction, 5% Exit Tax, Real-World Loop), math in `src/lib/tidepoolMath.ts` (affine curve, `quoteAffineBuy`, `quoteAffineSell`, `CURVE_PRESETS`, `EXIT_TAX_RATE`) | `src/components/walkthroughs/TidepoolWalkthrough.tsx`, `src/lib/tidepoolMath.ts` |
| Shared UI: `Badge` (tones neutral/cyan/magenta/amber), `Button` (primary/secondary/ghost; sm/md/lg), `GlassPanel`, `SectionHeading`, `TelemetryTag`; `cn()` in `src/lib/cn.ts`; light + dark themes | `src/components/ui/`, `src/lib/` |

---

## 2. Architecture rules

### 2.1 Shared demo rules
- Every demo lives at `/projects/<slug>/` rendered by `src/app/projects/[slug]/page.tsx`, with params produced by `generateStaticParams` from the demo registry (`src/data/demos.ts`). Unknown slugs must not be generated (read the Next 16 docs for `dynamicParams` under static export).
- Demo pages must work when opened directly and refreshed (trailing-slash URLs, no client-only routing assumptions).
- Each demo component is a client component loaded lazily (`next/dynamic`, `ssr: false`, with a loading placeholder like the existing Tidepool one) so the home page bundle does not grow.
- Each page uses a shared `DemoShell`: project title, category badge, "Back to projects" (`/#work`), repo link if one exists in `CASE_STUDIES`, a visible **"Simulated / Preview / Sample data"** label wherever behavior is not the real system, and a short "What's real vs simulated" note.
- No network calls except: (a) BYO-key calls the visitor explicitly triggers, (b) map tiles / assets only if Brandon approves (see Open decisions). No analytics, no trackers.
- Respect `prefers-reduced-motion`, keyboard navigation, visible focus, and both themes.

### 2.2 BYO API key demos
- **Never commit keys.** No `.env` in the repo, no default key, no key in build output (`grep` `./out` for `sk-`, `AIza`, etc. as a check).
- Key is entered by the visitor in `ApiKeyModal`, stored client-side only (default `sessionStorage`; optional "Remember on this device" → `localStorage`), namespaced per provider (e.g. `bb-demo-key:<provider>`). Never sent anywhere except the chosen provider's API.
- A persistent small `ApiKeyBanner` shows "No API key — running in offline/sample mode" when no key is set, and "Key stored in this browser only · **Forget key**" when set. "Forget key" clears all storage for that provider immediately.
- Clear, distinct error messages for: invalid key (401/403), rate limit / quota (429), CORS blocked (network `TypeError` before a response), provider outage (5xx), and unknown errors — never a silent failure or a fake success.
- An **offline/sample mode** must always be available and must be the default when no key is set.

### 2.3 Local-software demos
- The UI renders as an interactive **preview** with a persistent "Preview — requires local install" label.
- Browsing sample/mock state (read-only) is allowed and must be labeled sample data.
- Any action that needs the real software (network, Tor, database writes, sending, joining, inviting) opens `InstallModal` instead — **never fake a successful action** (no fake "sent", "connected", or "joined" states).
- `InstallModal` has per-OS tabs (macOS / Linux / Windows) with prerequisites, numbered commands copied from the project's README facts, the local URL to open, and a link to the repo.

---

## 3. Project Demo Audit Matrix

| Project | Repo | Current state on portfolio | Demo category | Target route | Priority | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Café Shop — Multi-AZ AWS Infrastructure & SOPs (`cafe-shop-aws-infrastructure`) | none (MDC CTS2960 capstone; no repo/live link) | Card + SVG preview (`CafeShopAwsVisual`) + Read More; no links, no walkthrough | Pure web simulator (interactive AWS architecture & SOP simulator, no AWS calls) | `/projects/cafe-shop-aws-infrastructure/` | P2 | Not started |
| TidepoolHub — ERC-1155 Bonding Curve Protocol (`tidepool-hub`) | `brandonbehbahani/tidepool` (Solidity/Foundry) | Card + SVG preview + `links.repo` + **existing 4-scene interactive walkthrough** (`TidepoolWalkthrough`) | Pure web simulator (existing; audit + optional own page) | `/projects/tidepool-hub/` | P1 | Walkthrough exists; audit not started |
| Hearth — Encrypted Tor Onion Messaging Server (`hearth-tor-messenger`) | `brandonbehbahani/hearth` (Rust/Axum/Arti/OpenMLS) | Card + SVG preview (`HearthTorVisual`) + `links.repo`; no live, no walkthrough | **Local-software app** → browser preview + install prompt | `/projects/hearth-tor-messenger/` | P2 | Not started |
| Place Brush — Geolocation Collaborative Map Canvas (`place-brush-geo-canvas`) | none on card (related private repo `brandonbehbahani/paint-the-planet`) | Card + SVG preview (`PlaceBrushGeoVisual`), "Active Build"; no links, no walkthrough | Pure web (local-only collaborative grid canvas simulator; no Firebase/Stripe) | `/projects/place-brush-geo-canvas/` | P2 | Not started |
| BreadCrumbMiami — GPS Proximity Messaging App (`breadcrumb-miami`, not featured) | `brandonbehbahani/BreadCrumbMiami` (public) | Card + SVG preview (`BreadCrumbMiamiVisual`) + `links.repo`; no live, no walkthrough | Pure web map simulator (Android app = optional install note) | `/projects/breadcrumb-miami/` | P3 | Not started |
| Idea Forge (`ideaforge`, **REPLACES the MavinDAO demo/project** — Brandon, 2026-12-22) | `brandonbehbahani/ideaforge` (**private**, Python/FastAPI) | Not yet in `CASE_STUDIES` on `master`, where the MavinDAO card is still present. Needs a corresponding animation on the projects panel (`#work`) that describes the project (I12) | **BYO API key app** (offline demo mode + optional client-side provider calls; local-run note) | `/projects/ideaforge/` | P1 | In progress — standalone demo + card + animation are in open PR #4 (`feat/ideaforge-standalone-demo`), which added Idea Forge alongside MavinDAO; MavinDAO still needs to be removed (I13). D3 approved; D2 still open for private code/sample |

Later / optional (not on the page, no tasks yet): `wizardwars` (Godot 4.3, no web export), `peeritan` (Svelte + PeerJS), `stream-caster` (React + Vite).

---

## 4. Shared Foundation Tasks

Do these first, in order. Each is one bot run.

- [ ] **F1 · Read the Next 16 docs needed for demo routes.** Run `npm ci` if needed; read the guides in `node_modules/next/dist/docs/` for dynamic routes, `generateStaticParams`, `dynamicParams`, static exports, `next/dynamic`, and `typedRoutes`; write a ≤15-line summary of what applies under `output: "export"` + `trailingSlash: true` into the PR description. No code changes. **Verify:** PR description cites the doc file paths read.
- [ ] **F2 · Demo registry `src/data/demos.ts`.** Export a typed `DemoEntry` (`slug`, `title`, `category: "byo-key" | "local-software" | "simulator"`, `status: "planned" | "preview" | "live"`, `published: boolean`, `repo?`, `summary`, `realVsSimulated: string[]`) and `DEMOS` with one entry per row of the matrix (all 6; `ideaforge` with `published: false`; no MavinDAO entry once I13 is done). Titles/repos must match `CASE_STUDIES` for every project listed there. Add a helper `getPublishedDemos()`. **Verify:** `npm run verify` passes; a type-level or simple assertion that every `CASE_STUDIES` slug has a `DEMOS` entry (e.g. a `satisfies Record<...>` mapping) fails typecheck if one is missing.
- [ ] **F3 · Route `src/app/projects/[slug]/page.tsx`.** Server component with `generateStaticParams()` returning only `getPublishedDemos()` slugs, unknown slugs not generated, `generateMetadata` with title/description from the registry. Renders a placeholder ("Demo coming soon") for now. Include a back link to `/#work`. **Verify:** `npm run verify` passes; `ls out/projects/*/index.html` lists exactly the published slugs; open each `/projects/<slug>/` directly + refresh in the served `./out`; `/projects/ideaforge/` is **not** generated.
- [ ] **F4 · `DemoShell` (`src/components/demos/DemoShell.tsx`).** Header (title, category `Badge`, status label, repo link if present), "What's real vs simulated" list, back link `/#work`, a slot for the demo body, built from `GlassPanel`/`Badge`/`Button`. Use it in the route placeholder. **Verify:** verify passes; screenshots of one demo route in light + dark at desktop and 375px width.
- [ ] **F5 · Lazy demo loader.** Add `src/components/demos/DemoLoader.tsx` (client) mapping slug → `next/dynamic(..., { ssr: false, loading })` components, mirroring `WALKTHROUGH_REGISTRY`. Slugs without a demo yet render the placeholder. **Verify:** verify passes; in the browser Network tab, the home page `/` does not load demo chunks; a demo route loads only its own chunk.
- [ ] **F6 · `useApiKey` hook (`src/lib/useApiKey.ts`).** Per-provider get/set/forget; `sessionStorage` by default, opt-in `localStorage` "remember"; SSR-safe (no `window` during build); exposes `hasKey`. **Verify:** verify passes; manual browser test: set key → reload (session persists) → "Forget key" → storage entry gone (screenshot of DevTools Application tab with no key).
- [ ] **F7 · `ApiKeyBanner` + `ApiKeyModal` (`src/components/demos/`).** Banner states: "No API key — offline/sample mode" / "Key stored in this browser only · Forget key". Modal: provider select, password-type input, remember checkbox, explanation that the key never leaves the browser except to the chosen provider, links to provider key pages only if listed in the project facts. Accessible dialog (focus trap, Esc closes, labelled). **Verify:** verify passes; keyboard-only walkthrough; screenshots of both banner states + modal in both themes.
- [ ] **F8 · `ApiError` helper.** Map fetch outcomes to user messages: 401/403 invalid key, 429 rate limit, CORS/network `TypeError`, 5xx outage, unknown. Pure function in `src/lib/apiErrors.ts`. **Verify:** verify passes; PR lists each status → message mapping; no fake-success path exists.
- [ ] **F9 · `LocalSoftwarePreview` + `InstallModal` (`src/components/demos/`).** Wrapper that shows the persistent "Preview — requires local install" label and exposes `requireInstall(actionName)` to open `InstallModal`. Modal props: prerequisites, per-OS steps (macOS/Linux/Windows tabs), local URL, repo link. Accessible dialog. **Verify:** verify passes; screenshots of label + modal on each OS tab.
- [ ] **F10 · "Open demo" links on project cards.** In `CaseStudiesSection.tsx`, add an "Open demo" / "Try it live" link (next to Source/Live, or in the action bar) for each slug with a published `DEMOS` entry, pointing to `/projects/<slug>/` (typed-route safe). Keep the existing "Launch Interactive Simulator" button. **Verify:** verify passes; click each link from `/` in the served `./out`; browser back returns to `/#work`; screenshot.
- [ ] **F11 · Accessibility & mobile pass for the demo shell.** Check headings order, landmarks, focus order, color contrast in both themes, 375px layout, `prefers-reduced-motion`. Fix only shell/shared components. **Verify:** verify passes; Lighthouse (or axe) accessibility report screenshot for one demo route with no critical issues.
- [ ] **F12 · Secret-leak check script note.** Document in the PR (no new deps) the command `grep -rEn "sk-[A-Za-z0-9]{10,}|AIza[0-9A-Za-z_-]{20,}" out src || echo clean` and run it. **Verify:** output `clean` pasted as evidence.

---

## 5. Project sections

### 5.1 Café Shop — Multi-AZ AWS Infrastructure & SOPs

**Demo plan:** No repo or live system exists, so build a **pure web simulator** that makes the card's architecture tangible: a clickable multi-AZ VPC diagram (public ALB subnets, private EC2 Amazon Linux 2023 LAMP, private RDS MariaDB/MySQL, Security Groups/NACLs, WAF) where visitors can trigger scenarios — fail an AZ, raise load, try SSH vs SSM Session Manager, rotate a secret, roll back a release — and watch the documented SOP response. Every element is labeled "Simulated — no AWS resources". Content must come only from `CASE_STUDIES` (architecture, buildLog, stack) and the facts above.

- [ ] **C1 · Facts sheet.** Read the `cafe-shop-aws-infrastructure` entry in `src/data/projects.ts` and `CafeShopAwsVisual` in `ProjectVisuals.tsx`; list (in the PR) every component and behavior the demo may show, each with its source line. **Verify:** PR list; no items without a source.
- [ ] **C2 · Route + shell.** Mark the demo published in `DEMOS`, render `DemoShell` with "Simulated" label and real-vs-simulated notes. **Verify:** verify passes; `/projects/cafe-shop-aws-infrastructure/` opens directly + refresh.
- [ ] **C3 · Interactive architecture diagram.** `src/components/demos/cafe-shop/ArchitectureDiagram.tsx`: SVG of 2 AZs × (public / private app / private DB subnets), ALB, ASG instances, RDS primary/standby, WAF, SSM, Secrets Manager, CloudWatch; click a node → side panel with its role and SG/NACL rules from C1. **Verify:** verify passes; keyboard-focusable nodes; screenshot.
- [ ] **C4 · Scenario: AZ failure.** Button "Fail AZ-a" → ALB health checks mark targets unhealthy, traffic shifts to AZ-b, ASG launches replacement from Launch Template/AMI; event log shows steps. Reset button. **Verify:** deterministic state machine (pure function in `src/lib/cafeShopSim.ts`), screenshot before/after.
- [ ] **C5 · Scenario: load spike / Auto Scaling.** Load slider → CloudWatch metric → ASG scale-out/in with simulated instance count. **Verify:** screenshot at low/high load; `prefers-reduced-motion` disables animation.
- [ ] **C6 · Scenario: access & secrets.** "Try SSH :22" → blocked by Security Group (shown in log); "Open SSM Session" → allowed via IAM instance profile; "Rotate DB secret" → Secrets Manager rotation step shown. **Verify:** screenshot of log for each action.
- [ ] **C7 · Scenario: deploy & rollback + automation.** Simulated CodePipeline/CloudFormation release that fails a health check and rolls back; EventBridge → Lambda → SNS notification shown in log. **Verify:** screenshot.
- [ ] **C8 · SOP checklist panel.** Interactive checklist grouped by the 6 Well-Architected pillars, items taken from the card's buildLog/outcome only (provisioning, backup/recovery, change control, handover). **Verify:** every item traceable to C1; screenshot.
- [ ] **C9 · Card link + final verification.** Confirm F10 link appears on the Café Shop card; run full Verification criteria (section 6). **Verify:** verify output, screenshots light/dark/mobile saved and linked in PR.

- [ ] **T7 · Remake TidepoolHub demo to match the `tidepool` repo's look (Brandon, 2026-12-22).** Replace the portfolio-skinned `/projects/tidepool-hub/` page with a standalone demo (`/demos/tidepool-hub/`) that copies and preserves the real look, styling, layout, and effects of the `brandonbehbahani/tidepool` repository verbatim (per the Source-repo visual fidelity rule in `AGENTS.md`). **Verify:** `npm run verify` passes; headless Chrome confirms zero 404s/console errors on desktop and 375px mobile; screenshots attached.

### 5.2 TidepoolHub — ERC-1155 Bonding Curve Protocol

**Demo plan:** A working 4-scene simulator already exists (`TidepoolWalkthrough`, opened from the card). **Do not rewrite it.** Audit it against the demo standard, label simulated parts honestly (the scenes cover patronage, warmup/staking, 5% exit tax and royalties, which go beyond the `TidepoolHub.sol` / `CurveMath.sol` slice in the repo), and decide whether to also mount it on its own page `/projects/tidepool-hub/` reusing the same component.

- [ ] **T1 · Audit the existing walkthrough.** Read `TidepoolWalkthrough.tsx`, `tidepoolMath.ts`, the `tidepool-hub` entry in `projects.ts`, and the repo facts (src/TidepoolHub.sol, src/libraries/CurveMath.sol, src/mocks/MockUSDC.sol, test/TidepoolHub.t.sol). Produce a table in the PR: each scene/feature → "in repo contract slice" / "simulated design concept". No code changes. **Verify:** table in PR with file/line citations.
- [ ] **T2 · Check against demo standard.** Using the served `./out`, check: loads lazily, works on 375px, keyboard operable, reduced-motion respected, both themes, no console errors, has a "Simulated" label. Record pass/fail per item. **Verify:** checklist + screenshots in PR.
- [ ] **T3 · Add honest labeling (minimal diff).** If T1/T2 found missing labels, add a small "Simulated — not on-chain; some mechanics are design concepts beyond the current Hub contract" note (via `DemoShell` notes or a one-line caption). Don't change math or scenes. **Verify:** verify passes; diff limited to labels; screenshot.
- [ ] **T4 · Decide own page (Open decision).** Write the recommendation (own page vs card-only) in Open decisions; wait for Brandon. **Verify:** entry exists in section 8.
- [ ] **T5 · Mount on `/projects/tidepool-hub/` (only if approved in T4).** Reuse `TidepoolWalkthrough` via `DemoLoader` inside `DemoShell` with repo link `https://github.com/brandonbehbahani/tidepool`; keep the card's existing simulator button. **Verify:** verify passes; route opens directly + refresh; walkthrough still works on `/`.
- [ ] **T6 · Final verification.** Run section 6 criteria on both the card simulator and (if made) the route. **Verify:** evidence in PR.

### 5.3 Hearth — Encrypted Tor Onion Messaging Server

**Demo plan:** **Local-software app.** Hearth is a Rust server (Axum, SQLite/sqlx, embedded Arti Tor, OpenMLS) whose UI is served locally at `http://127.0.0.1:3000` from `templates/index.html` (Askama), `assets/style.css`, `assets/app.js`, `assets/flyover*.js`, `assets/sprites/*.webp`. On the portfolio, render the Hearth UI as a **browser preview** backed by a read-only in-memory mock of its routes (`/circles`, `/circles/join`, `/circles/{id}/messages`, `/circles/{id}/invite`, `/bridges/...`) with sample circles/messages, labeled "Preview — sample data". Every write/network action (create/join circle, send, invite, bridges) opens `InstallModal` with: Rust 1.91+, internet for Tor bootstrap, `cargo run`, open `http://127.0.0.1:3000`. Never show a fake "sent"/"connected".

- [ ] **H1 · Source access check.** Try to read `brandonbehbahani/hearth` (`templates/index.html`, `assets/app.js`, `assets/style.css`, README). Record in the PR which files were reachable and every route/fetch call `app.js` makes. If unreachable, stop and log "blocked: source access" in the Run log. **Verify:** PR lists files + routes with line references.
- [ ] **H2 · Choose port strategy.** Based on H1, propose: (a) React re-implementation of the UI in `src/components/demos/hearth/`, or (b) static copy under `public/demos/hearth/` in an iframe with a fetch shim. Add to Open decisions; don't implement before approval. **Verify:** entry in section 8.
- [ ] **H3 · Route + shell.** Publish the demo entry; `DemoShell` + `LocalSoftwarePreview` with label "Preview — requires local install". **Verify:** verify passes; route opens directly + refresh.
- [ ] **H4 · Install modal content.** Configure `InstallModal` for Hearth: prerequisites (Rust 1.91+ via rustup, internet for Tor bootstrap), steps (`git clone https://github.com/brandonbehbahani/hearth`, `cd hearth`, `cargo run`, open `http://127.0.0.1:3000`) per OS tab. Only include steps confirmed by the README/facts. **Verify:** screenshot of each OS tab; PR cites README lines.
- [ ] **H5 · Mock data layer.** `src/components/demos/hearth/mockApi.ts`: read-only sample circles and messages shaped like the real route responses found in H1. **Verify:** typecheck; shapes cited against `app.js` lines.
- [ ] **H6 · UI port (per H2 decision).** Render circle list, message view, and composer using the Hearth styling (port `style.css` rules/sprites only if approved). Sample data is browsable. **Verify:** verify passes; side-by-side screenshot vs a real local Hearth screenshot if available.
- [ ] **H7 · Gate write actions.** Send, create/join circle, invite, and bridge actions call `requireInstall()` → `InstallModal`; composer text is not "delivered". **Verify:** click each action in the browser; screenshot shows modal and no fake success; grep for any "sent"/"delivered" success strings in demo code.
- [ ] **H8 · Flyover/sprites (optional).** Port `assets/flyover*.js` visuals only if lightweight and approved; respect reduced motion. **Verify:** bundle size note in PR; reduced-motion screenshot.
- [ ] **H9 · Card link + final verification.** Section 6 criteria; link from card via F10. **Verify:** evidence in PR.

### 5.4 Place Brush — Geolocation Collaborative Map Canvas

**Demo plan:** **Pure web.** No repo is linked on the card; the related `paint-the-planet` repo is private and its `index.html` is unfinished, so do **not** port it. Build a local-only simulator from the card description: a map-like canvas divided into the 0.0009° quantized geo grid, a simulated "you are here" GPS position (Haversine distance used to decide which cells you may paint), a color palette, and simulated other painters to show realtime collaboration. Firebase Auth/Firestore/App Check and Stripe are **simulated or omitted** and labeled so. Leaflet is a new dependency → only with approval; default to a plain SVG/canvas grid.

- [ ] **P1 · Facts sheet.** Read the `place-brush-geo-canvas` entry in `projects.ts` and `PlaceBrushGeoVisual` in `ProjectVisuals.tsx`; list features the demo may show (grid size 0.0009°, Haversine GPS check, realtime, auth, App Check, Stripe) with source lines; mark each "build", "simulate", or "omit". **Verify:** PR table.
- [ ] **P2 · Route + shell.** Publish entry; `DemoShell` with "Simulated — local only, nothing is saved or shared" label. **Verify:** verify passes; direct URL + refresh.
- [ ] **P3 · Grid math lib.** `src/lib/placeBrushGrid.ts`: `quantize(lat, lng, step = 0.0009)`, `cellId`, `haversineMeters(a, b)`, `canPaint(user, cell, radius)`. Pure functions. **Verify:** typecheck; PR lists worked examples (input → expected output, e.g. two points ~111 m apart, quantized cell ids) and the bot confirms them in the browser console on the demo page.
- [ ] **P4 · Canvas UI.** `src/components/demos/place-brush/PlaceBrushCanvas.tsx`: render grid around a fixed sample center, click/tap to paint allowed cells, palette, zoom/pan with buttons and keyboard. **Verify:** screenshot desktop + 375px; keyboard painting works.
- [ ] **P5 · Simulated GPS.** "Use sample location" (default) and optional "Use my location" (browser Geolocation, permission prompt, never sent anywhere); out-of-range cells show a clear message. **Verify:** test both paths; denied permission handled with a message (screenshot).
- [ ] **P6 · Simulated collaborators.** Timer-driven fake painters labeled "Simulated users"; pause button; reduced motion disables. **Verify:** screenshot; label visible.
- [ ] **P7 · Auth/payments placeholders.** Show where Firebase Auth / Stripe would appear as disabled controls with "Not available in demo" (no fake sign-in, no fake payment). **Verify:** screenshot; no network requests in DevTools.
- [ ] **P8 · Map tiles decision.** Record in Open decisions whether to add Leaflet + a tile provider (new dependency + external requests). Don't add without approval. **Verify:** entry in section 8.
- [ ] **P9 · Card link + final verification.** Section 6 criteria. **Verify:** evidence in PR.

### 5.5 MavinDAO — replaced by Idea Forge

Brandon replaced the MavinDAO demo with Idea Forge on 2026-12-22. Tasks **M1–M8 are cancelled — do not build them.** See section 5.7 for the Idea Forge tasks; removing the existing MavinDAO card is I13.

### 5.6 BreadCrumbMiami — GPS Proximity Messaging App

**Demo plan:** **Pure web map simulator.** The public repo is an Android app (Java + Google Maps: `MainActivity`, `DropCrumb`, `ViewCrumbs`, `ViewContent`, `Crumbs`, `BackgroundWorker`, `CustomInfoWindowAdapter`) with PHP endpoints (`android/connect.php`, `getcrumbs.php`, `insertcrumbs.php`) whose Java URL constants are empty, and no web source. Simulate the README rules in the browser: a Miami map area, a draggable "you" marker, drop a crumb only at your current position, and read crumbs only within a 1-mile radius. Optional install note: building the Android app needs Android tooling (Gradle wrapper in `android/`) and a backend not included.

- [ ] **B1 · Source read.** Read `/workspace/portfolio-audit-src/BreadCrumbMiami/README.md`, the Java files under `android/app/src/main/java/com/example/komron/breadcrumb/`, layouts in `res/layout/`, and the three PHP files; list screens, fields of a crumb, and the radius rule with line refs. **Verify:** PR list.
- [ ] **B2 · Proximity lib.** `src/lib/breadcrumbSim.ts`: Haversine distance, `isReadable(crumb, user, 1 mile)`, `dropCrumb(user, text)` at user's exact position. **Verify:** typecheck; worked examples in PR.
- [ ] **B3 · Route + shell.** Publish entry; `DemoShell` with repo link and "Simulated — no server, no real GPS by default" notes. **Verify:** verify passes; direct URL + refresh.
- [ ] **B4 · Map simulator UI.** SVG/canvas map of a Miami sample area (no tile dependency unless approved), draggable/keyboard-movable "you" marker, 1-mile radius circle, seeded sample crumbs; locked crumbs show as unreadable. **Verify:** screenshots inside/outside radius.
- [ ] **B5 · Drop / view crumb screens.** Mirror `DropCrumb` / `ViewCrumbs` / `ViewContent` flows: compose text → crumb appears at your position; tap readable crumb → content view. **Verify:** browser walkthrough screenshots.
- [ ] **B6 · Optional "Use my location".** Browser Geolocation, never sent anywhere; outside Miami shows a friendly message and keeps sample mode. **Verify:** test allow/deny; screenshot.
- [ ] **B7 · Android install note.** Small `InstallModal`-style note: Android app source is in `android/`, needs Android Studio/Gradle, and the PHP backend URLs are unset in the Java code — so it won't run as-is. **Verify:** text cites file paths; screenshot.
- [ ] **B8 · Card link + final verification.** Section 6 criteria. **Verify:** evidence in PR.

### 5.7 Idea Forge — replaces MavinDAO (BYO API key; private content requires Brandon's approval)

**Decision (Brandon, 2026-12-22):** Idea Forge **replaces the MavinDAO demo and card** in the portfolio projects list, and must have a corresponding animation on the projects panel (`#work`). **Progress:** open, unmerged PR #4 (`feat/ideaforge-standalone-demo`) has a standalone demo, card, and animation, but adds Idea Forge as an extra card while keeping MavinDAO — so the replacement (I13) is still pending. Build on PR #4 rather than redoing its work.

**Demo plan:** **BYO API key app.** Idea Forge (private repo) is a multi-agent evolutionary idea-generation harness with a single-file web UI "IdeaForge Studio" (`ideaforge/static/index.html`, ~1,400 lines) and a FastAPI backend (`ideaforge/web.py`: `GET /api/providers`, `GET /api/runs`, `GET /api/runs/{stem}`, `GET /api/runs/{stem}/markdown`, `POST /api/runs/start`, `GET /api/jobs/{job_id}/stream` (SSE), `POST /api/runs/{stem}/expand`). The Python backend can't run on GitHub Pages, so the portfolio version is: Studio UI ported client-side, **Offline Demo Mode by default** (sample run replay, like "Run Instant Offline Demo"), and an optional live mode where the visitor's own key calls the provider directly from the browser — only for providers that pass a CORS test. Plus a local-run note (`python web_ui.py`, `http://127.0.0.1:8000`). Adding it to the project list in place of MavinDAO is approved (D3, D10); **publishing any private Idea Forge UI/sample content stays blocked until Brandon approves it** (D2).

- [ ] **I1 · Approval gate (private repo content).** Adding Idea Forge to `CASE_STUDIES` with an animation is approved (D3, 2026-12-22). Confirm in Open decisions (D2) that Brandon also approves (a) publishing a port of the Studio UI and (b) publishing `examples/sample_run_coding.json/.md` from the private repo. Until D2 is confirmed, only tasks that don't copy private content may run (I2 design notes, I4 shell, I11 card entry, I12 animation, I13 MavinDAO replacement). **Verify:** section 8 D2 entry with Brandon's answer + date.
- [ ] **I2 · Source inventory (private repo, read-only).** Read `ideaforge/static/index.html`, `ideaforge/web.py`, README/.env example, and `examples/sample_run_coding.*`; list UI panels, API calls the UI makes, run JSON shape, and provider list with how each is called. Don't paste private code into this repo. **Verify:** PR notes with file/line refs.
- [ ] **I3 · Client-side API adapter design.** Map each backend route to a browser equivalent: providers → static list; runs → bundled sample(s); start/stream → client-side run loop (offline replay or live provider calls) with an SSE-like event emitter; expand → provider call. Write as a design note in the PR. **Verify:** every route from I2 has a mapping.
- [ ] **I4 · Route + shell (unpublished).** `DEMOS` entry `ideaforge` stays `published: false`; implement the component so it can be checked locally by temporarily toggling the flag (don't commit the toggle). `DemoShell` + `ApiKeyBanner`. **Verify:** verify passes; `out/projects/ideaforge/` absent in committed build; local toggle screenshot.
- [ ] **I5 · Offline demo mode (after approval).** Replay the sample run (generations, agents, scores, final markdown) with "Offline Demo Mode (No API call)" and "Run Instant Offline Demo" controls; default when no key. **Verify:** screenshot; DevTools shows zero network requests during replay.
- [ ] **I6 · Studio UI port (after approval).** Port the Studio layout from `index.html` into `src/components/demos/ideaforge/` (React, Tailwind, portfolio UI components), keeping its sections and labels. **Verify:** side-by-side screenshot vs local Studio; both themes; 375px.
- [ ] **I7 · BYO key flow.** Wire `ApiKeyBanner`/`ApiKeyModal`/`useApiKey` for the providers in the facts (Gemini, OpenAI, Anthropic, xAI Grok, DeepSeek, Mistral, Groq, OpenRouter, custom OpenAI-compatible). With no key, starting a live run shows the banner + modal, not the backend error string. **Verify:** screenshots: no-key state, key set, Forget key clears storage.
- [ ] **I8 · CORS test per provider.** For each provider, make one minimal browser request with a test key (Brandon's or the bot operator's, never committed) and record allowed/blocked + any required browser header in a table in the PR. Providers that block browser calls are shown disabled with "Needs local run or proxy". **Verify:** table with date + result per provider.
- [ ] **I9 · Live run (CORS-allowed providers only).** Client-side run loop calling the chosen provider; streaming progress UI; `ApiError` messages for 401/403/429/CORS/5xx. **Verify:** one real run screenshot with a temporary key; one forced-bad-key screenshot; `grep` of `./out` for key patterns is clean.
- [ ] **I10 · Local-run note.** Collapsible "Run it locally" box: clone (private — only if Brandon makes it public), add a key to `.env`, `python web_ui.py`, open `http://127.0.0.1:8000`. **Verify:** text matches README; screenshot.
- [ ] **I11 · Add Idea Forge to portfolio projects (`CASE_STUDIES`).** Approved 2026-12-22 (D3). Add Idea Forge to `CASE_STUDIES` in `src/data/projects.ts`, taking MavinDAO's place (removal is I13) (slug `ideaforge`, summary, stack/domain, and "Open demo" link to `/projects/ideaforge/` once ready) so it renders in `#work`, and set `published: true` when the demo is ready. **Verify:** `npm run verify` passes; card appears in `#work` and links cleanly; section 6 criteria.
- [ ] **I12 · Idea Forge corresponding animation on the projects panel (`#work`, `ProjectVisualPreview`).** Required by Brandon (2026-12-22): this is the "corresponding animation" for Idea Forge on the projects panel, and it **must describe what Idea Forge does** — not a generic or decorative visual, and not a reused `MavinDaoVisual`. Add a `case "ideaforge":` animated visual in `src/components/walkthroughs/ProjectVisuals.tsx` (matching the portfolio's other project card animations) that clearly illustrates the project — e.g., seed prompt → parallel multi-agent idea generation → evolutionary scoring/selection → refined output. Must respect `prefers-reduced-motion`, work in light and dark themes, and stay legible at 375px width. A version is in open PR #4; review it against this task before checking off. **Verify:** `npm run verify` passes; screenshots of the animated card in `#work` (light, dark, 375px) + reduced-motion check.
- [ ] **I13 · Replace MavinDAO with Idea Forge in the projects list.** Required by Brandon (2026-12-22). Depends on I11 + I12. Remove the MavinDAO entry (slug `mavindao-miami-hack-week`) from `CASE_STUDIES` in `src/data/projects.ts` and put Idea Forge in its place, with its descriptive animation (I12). Leave no orphaned MavinDAO references: remove `MavinDaoVisual` and its `case "mavindao-miami-hack-week":` from `src/components/walkthroughs/ProjectVisuals.tsx`, remove its entry from `src/data/demos.ts`, and check `src/components/sections/CaseStudiesSection.tsx` for slug references. Still pending: PR #4 (open, unmerged) added Idea Forge as an extra card while keeping MavinDAO. **Verify:** `npm run verify` passes; `grep -rni "mavin" src` returns nothing; `#work` shows 6 projects with Idea Forge and its animation, and no MavinDAO card (screenshot).

### 5.8 Browser-native background SLM assistant (new standalone repo + portfolio integration)

**Goal (Brandon, 2026-12-22):** Build a separate open-source project and GitHub repo for a **browser-native Small Language Model (SLM)** that runs in the background of webpages (Web Worker + WebGPU/WASM, no backend or API key required), and integrate it into this developer portfolio so it can talk to potential customers about Brandon's projects, skills, and availability.

- [ ] **S1 · Architecture & standalone repo.** Choose runtime (WebGPU / WebLLM / Transformers.js / ONNX Runtime Web), target model size, IndexedDB/Cache API caching, and graceful fallback when WebGPU is unavailable. Create the standalone GitHub repo with an embeddable widget/SDK and standalone demo page. **Verify:** repo README + working local standalone demo.
- [ ] **S2 · Grounded portfolio knowledge pack.** Author the system prompt and structured facts covering Brandon's projects, stack, experience, and contact/availability so answers stay accurate without fabricating details. **Verify:** test Q&A transcript checked against `src/data/projects.ts` and portfolio copy.
- [ ] **S3 · Background preload & non-blocking portfolio chat widget.** Load the SLM in a Web Worker during browser idle time with download/ready progress, persistent local cache, and a compact, unobtrusive chat widget on `/` that never blocks initial paint or Lighthouse performance. **Verify:** `npm run verify` passes; DevTools confirms worker preload, zero external API calls after model load, light/dark themes, and 375px layout.
- [ ] **S4 · Showcase as a portfolio project.** Add the browser-native SLM project to `CASE_STUDIES` (with a descriptive projects-panel animation and live standalone demo link) once the standalone repo is live. **Verify:** `npm run verify` passes; screenshots on desktop and 375px mobile.

---

## 6. Verification criteria (every demo)

A demo is "done" only when all are true and evidenced in its PR:

- [ ] `npm run verify` passes (paste the final lines of output).
- [ ] `out/projects/<slug>/index.html` exists; route opens **directly by URL** with trailing slash and survives **refresh** in the served `./out`.
- [ ] Linked from its project card on `/` ("Open demo"), and "Back to projects" returns to `/#work`.
- [ ] Category behavior met: BYO key → banner, modal, Forget key, offline/sample mode default, clear errors; Local software → preview label, `InstallModal` per-OS steps, no faked actions; Simulator → visible "Simulated" label.
- [ ] **Source-repo visual fidelity:** The live demo reflects the real look of its corresponding project repo (verbatim styles, layout, canvases, sprites, animations, and background effects — not re-skinned into the portfolio layout).
- [ ] "What's real vs simulated" notes are accurate to the source files/facts (no invented features).
- [ ] No console errors or warnings during a full click-through.
- [ ] No unexpected network requests (DevTools Network); no secrets in `src/` or `out/` (F12 grep is clean).
- [ ] Works in light and dark themes; usable at 375px width; keyboard-only operable with visible focus; `prefers-reduced-motion` respected.
- [ ] Demo code is lazy-loaded; home page `/` does not load it.
- [ ] Screenshots (desktop light, desktop dark, mobile) attached to the PR.
- [ ] No new dependencies, no deploy workflow or `next.config.mjs` changes (unless approved and noted).

---

## 7. Suggested order

F1 → F12, then T1–T6 (Tidepool, cheapest win), I11–I13 (Idea Forge replaces MavinDAO: card, projects-panel animation, MavinDAO removal), I1–I10 (Idea Forge demo; private content gated on D2), C1–C9 (Café Shop), P1–P9 (Place Brush), H1–H9 (Hearth), B1–B8 (BreadCrumb). Brandon may reorder (see Open decisions).

---

## 8. Open decisions for Brandon

| # | Decision | Options / bot recommendation | Answer (date) |
| --- | --- | --- | --- |
| D1 | Embedding strategy for apps with existing web UIs (Hearth, Idea Forge) | (a) Native React port inside `DemoShell` (consistent theme, typed, lazy) — recommended; (b) static copy under `public/demos/<slug>/` in an iframe with a fetch shim (closer to original, separate styling) | |
| D2 | May Idea Forge (private repo) UI and sample run be published on the public portfolio? | Yes / UI only / No | |
| D3 | May Idea Forge be added to the `CASE_STUDIES` project list? | Yes / Demo page only (unlisted) / No | Yes — add to projects with an animation describing the project (2026-12-22) |
| D4 | Live AI calls: direct browser → provider vs a proxy | Direct browser calls only for providers that pass the CORS test (no server needed, keys stay in browser) — recommended; a proxy needs hosting outside GitHub Pages and handles visitor keys | |
| D5 | Project order on the page / which demo gets built first | Current `CASE_STUDIES` order vs demos-first ordering; bot suggests section 7 order | |
| D6 | Tidepool: give the walkthrough its own page `/projects/tidepool-hub/` too? | Yes (same component, shareable URL) — recommended / Card only | |
| D7 | Maps for Place Brush / BreadCrumb: add Leaflet + external tiles? | No new deps — plain SVG/canvas grid (recommended) / Add Leaflet + tile provider (new dependency + third-party requests) | |
| D8 | Hearth UI assets: may `style.css`/sprites/flyover be copied into this repo? | Yes / Re-create look only | |
| D9 | "Open demo" placement on cards | Next to Source/Live links / In the action bar next to "Launch Interactive Simulator" | |
| D10 | Does Idea Forge replace MavinDAO in the portfolio demos/projects list? | Replace / Keep both | Yes — replace MavinDAO with Idea Forge, with a corresponding animation on the projects panel (2026-12-22); see I12, I13 |

---

## 9. Run log

| Date | Bot | Task | Result | Evidence/PR |
| --- | --- | --- | --- | --- |
| 2026-12-22 | Antigravity | Audit project list + write `TODO.md` | Done — 6 page projects (from `CASE_STUDIES`) + Idea Forge audited; only `TODO.md` created | `git status` shows only `TODO.md` untracked; no commit/PR per instructions |
| 2026-12-22 | Codebot | Update Idea Forge tasks in `TODO.md` | Done — recorded D3 approval to add Idea Forge to `CASE_STUDIES` (I11) and added descriptive animation task (I12) | Local `TODO.md` updated (uncommitted; waiting on GitHub push auth) |
| 2026-12-22 | Claude Code (for Codebot) | Replace MavinDAO with Idea Forge in TODO.md + Idea Forge projects-panel animation | Done — matrix now 6 projects, M1–M8 cancelled, I12 strengthened, I13 (replacement) and D10 added, order updated; `TODO.md` only, code change (I13) still pending | branch docs/replace-mavindao-with-ideaforge-todo |
| 2026-12-22 | Codebot | Add browser-native background SLM section (S1–S4) to portfolio TODO.md | Done — added Section 5.8 tracking standalone repo, grounded portfolio knowledge pack, Web Worker background preload widget, and showcase card | PR #7 (`docs/replace-mavindao-with-ideaforge-todo`) |
