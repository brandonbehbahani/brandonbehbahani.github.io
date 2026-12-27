# FEATURE_MAP — brandonbehbahani.github.io

## 1. Overview & Architecture

A single-page personal portfolio built with Next.js 16 (App Router), React 19, TypeScript and Tailwind CSS 4, exported as static files and deployed to GitHub Pages. The site itself has no backend, API route or database: all content comes from typed modules in `src/data/`. The optional Gemini chat calls a separate Cloudflare Worker in `workers/portfolio-chat/`. Behind the page runs a dependency-free WebGL2/WebGL1 engine (`src/engine/`) that renders fluid, particles and discs outside React. `EngineProvider` is the only bridge between the two.

```
src/data/*.ts ──> src/components/sections/* ──> src/app/page.tsx ──> next build ──> out/ ──> GitHub Pages

src/app/layout.tsx
  ├─ inline THEME_INIT_SCRIPT ──> <html data-theme> (before paint)
  └─ EngineProvider (React context, useEngine())
       ├─ EngineCanvas ── mountCanvas ──> dynamic import ──> PortfolioEngine
       │                                    ├─ FluidSimulation  (at mount)
       │                                    ├─ ParticleField    (boot frame 2)
       │                                    └─ SphereField      (boot frame 5)
       ├─ commands:  EngineDock / SiteHeader / inspector ──> EngineController methods
       └─ telemetry: PortfolioEngine ──(~4 Hz while running, plus state changes)──> React state
```

## 2. Feature Map

Only the chat Worker has **automated tests**; the site has none. "Static checks" below means `npm run typecheck && npm run lint && npm run build`; the manual steps are suggestions derived from the code, to be done under `npm run dev`.

| Feature                                    | Entry Point (Route / CLI / Contract / UI)                                                                                                             | Key Files & Symbols                                                                                                                                                               | State / Data / External Deps                                                                                                                         | Verification                                                                              |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Single-page shell and metadata             | Route `/`                                                                                                                                             | `src/app/layout.tsx` (`RootLayout`, `metadata`, `viewport`), `src/app/page.tsx` (`HomePage`)                                                                                      | `PROFILE`; Google fonts via `next/font/google`                                                                                                       | Static checks; load `/`                                                                   |
| Header, footer and anchor navigation       | `#hero`, `#capabilities`, `#experience`, `#work`, `#contact`                                                                                          | `src/components/layout/SiteHeader.tsx` (`NAV_ITEMS`), `src/components/layout/SiteFooter.tsx`                                                                                      | `PROFILE`; header uses `useEngine()`                                                                                                                 | Static checks; click each nav link                                                        |
| Hero and engine dock                       | `#hero`                                                                                                                                               | `src/components/sections/HeroSection.tsx`, `src/components/engine/Phase2Controls.tsx` (`EngineDock`)                                                                              | `PROFILE`; topology, reseed and theme actions from context                                                                                           | Static checks; use each dock button                                                       |
| Capabilities grid                          | `#capabilities`                                                                                                                                       | `src/components/sections/CapabilitiesSection.tsx`                                                                                                                                 | `CAPABILITY_PILLARS` in `src/data/capabilities.ts`                                                                                                   | Static checks                                                                             |
| Experience scroll-snap timeline            | `#experience`                                                                                                                                         | `src/components/sections/ExperienceSection.tsx`, `src/components/sections/ExperienceTimeline.tsx` (`scrollToChapter`)                                                             | `EXPERIENCE`, `EDUCATION` in `src/data/experience.ts`; `IntersectionObserver`                                                                        | Static checks; scroll and use the spine buttons                                           |
| Projects slideshow and domain filter       | `#work`; Left/Right keys when focused, swipe, rail, dots, play/pause                                                                                  | `src/components/sections/CaseStudiesSection.tsx` (`CaseStudiesSection`, `SLIDESHOW_INTERVAL_MS`)                                                                                  | `CASE_STUDIES`, `PROJECT_DOMAINS` in `src/data/projects.ts`; local React state                                                                       | Static checks; confirm it pauses on hover, expansion and offscreen                        |
| Project details (architecture / build log) | "Read More" on a slide                                                                                                                                | `CaseStudySlide` in `src/components/sections/CaseStudiesSection.tsx`                                                                                                              | `CaseStudy` fields: `problem`, `architecture`, `outcome`, `buildLog`, `stack`                                                                        | Static checks; switch both tabs                                                           |
| Animated project previews (7)              | Shown inside each slide                                                                                                                               | `src/components/walkthroughs/ProjectVisuals.tsx` (`ProjectVisualPreview`)                                                                                                         | Inline SVG and CSS keyframes, selected by project `slug`                                                                                             | Static checks; view all seven slides                                                      |
| Idea Forge standalone demo                 | `/demos/ideaforge/`; "Open demo" on the `ideaforge` slide                                                                                             | `public/demos/ideaforge/index.html` (Studio copy, excluded from Prettier), `public/demos/ideaforge/demo-shim.js`, `public/demos/ideaforge/demo-overlay.css`                       | Bundled sample run; optional visitor API key in `sessionStorage` or `localStorage`, sent only to the chosen provider                                 | Static checks; run the offline demo and download the Markdown                             |
| Tidepool protocol simulator                | "Launch Interactive Simulator" on the `tidepool-hub` slide                                                                                            | `src/components/walkthroughs/TidepoolWalkthrough.tsx` (`SCENES`, `createInitialSim`), `src/lib/tidepoolMath.ts` (`quoteAffineBuy`, `quoteAffineSell`)                             | In-memory simulation only: no wallet, chain or network calls                                                                                         | Static checks; run the 4-scene demo, then reset                                           |
| Contact actions                            | `#contact`                                                                                                                                            | `src/components/sections/ContactSection.tsx` (`handleCopyEmail`)                                                                                                                  | `PROFILE`; Clipboard API with `mailto:` fallback; no form                                                                                            | Static checks; click Copy Email                                                           |
| Light/dark theme                           | Header and dock toggles; automatic on first visit                                                                                                     | `src/lib/theme.ts` (`resolveInitialTheme`), `THEME_INIT_SCRIPT` in `src/app/layout.tsx`, `src/app/globals.css`                                                                    | `localStorage` key `bb-portfolio-theme`, then local hour, then OS preference                                                                         | Static checks; toggle and reload                                                          |
| WebGL background engine                    | Mounted on every page load by `EngineCanvas`                                                                                                          | `src/engine/PortfolioEngine.ts`, `src/engine/FluidSimulation.ts`, `src/engine/ParticleField.ts`, `src/engine/SphereField.ts`, `src/engine/gl.ts`, `src/engine/shaders/`           | WebGL2, then WebGL1, then the CSS backdrop                                                                                                           | Static checks; inspector pill shows FPS                                                   |
| Adaptive quality and fallback              | Automatic; can be overridden in the inspector                                                                                                         | `src/engine/capabilities.ts` (`detectRecommendedTier`), `src/engine/types.ts` (`QUALITY_TIER_*`), `applyQualityTier` in `src/engine/PortfolioEngine.ts`                           | GPU renderer name, CPU cores, device memory, viewport, pointer type, reduced motion                                                                  | Static checks; select each tier                                                           |
| "Under the Hood" inspector                 | Floating pill, header HUD button, or the `I` / backtick key                                                                                           | `src/components/engine/UnderTheHoodInspector.tsx`, `src/components/engine/UnderTheHoodDrawer.tsx` (`UNIFORM_CONTROLS`), key handler in `src/components/engine/EngineProvider.tsx` | `telemetry`, `fpsHistory`, `uniforms` from context                                                                                                   | Static checks; open it, move sliders, pause                                               |
| Portfolio chat (Gemini)                    | Floating launcher, bottom left, on `/` only, if the build had `NEXT_PUBLIC_CHAT_API_URL`                                                              | `src/components/layout/PortfolioChat.tsx` (`GeminiChat`), `src/components/layout/ChatMarkdown.tsx`, `src/lib/chatApi.ts` (`streamAnswer`)                                         | Sends the question and up to 5 earlier turns to the Worker; conversation only in React state                                                         | Static checks; run the Worker locally, ask a question and a follow-up                     |
| Chat Worker                                | `POST /api/chat`, `GET /api/health` on Cloudflare; not part of the Pages deployment                                                                   | `workers/portfolio-chat/src/` (`handler.ts`, `gemini.ts`, `links.ts`, `rate-limit.ts`, `knowledge.ts`)                                                                            | Secret `GEMINI_API_KEY`; Gemini API; see its README                                                                                                  | `npm test` in `workers/portfolio-chat`                                                    |
| web-slm chat widget                        | The only chat without `NEXT_PUBLIC_CHAT_API_URL`. Otherwise the fallback when Gemini fails before the first text, or by choice ("Use on-device chat") | `src/components/layout/WebSLMChat.tsx` (`ChatHandoff`), `[data-web-slm]` tokens in `src/app/globals.css`, `public/web-slm/`                                                       | Prebuilt files copied verbatim from the web-slm repo `dist/` (without `sw.js`); instant answers need no model, "Load" downloads it from Hugging Face | Static checks; serve `out/`, ask a question in both themes; stop the Worker and ask again |
| Static deployment                          | Push to `master` or `main`, or manual `workflow_dispatch`                                                                                             | `.github/workflows/deploy.yml`, `next.config.mjs` (`output: "export"`)                                                                                                            | GitHub Pages, Node 22, `npm ci`                                                                                                                      | CI runs typecheck, lint and build before deploying                                        |

## 3. Repository Layout

```
.
├── .github/workflows/deploy.yml   # Typecheck, lint, build, deploy to Pages
├── AGENTS.md                      # Agent rules (read the bundled Next.js docs first)
├── next.config.mjs                # Static export, trailing slashes, typed routes
├── eslint.config.mjs              # Next + TypeScript + Prettier rules
├── postcss.config.mjs             # Tailwind 4 PostCSS plugin
├── tsconfig.json                  # Strict TS; "@/*" maps to "src/*"
├── package.json                   # Scripts and dependencies (npm lockfile)
├── public/                        # .nojekyll, robots.txt
├── workers/portfolio-chat/        # Cloudflare Worker for the Gemini chat, with its own package.json
└── src/
    ├── app/                       # layout.tsx, page.tsx, globals.css (theme tokens, animations)
    ├── components/
    │   ├── engine/                # React bridge, canvas host, dock, inspector
    │   ├── layout/                # Header and footer
    │   ├── sections/              # Page sections
    │   ├── ui/                    # Badge, GlassPanel, SectionHeading, Button, TelemetryTag
    │   └── walkthroughs/          # Project SVG previews and Tidepool simulator
    ├── data/                      # All site copy: profile, experience, capabilities, projects
    ├── engine/                    # Framework-free WebGL engine and its types
    │   └── shaders/               # GLSL stored as TypeScript strings (*.glsl.ts)
    ├── lib/                       # cn(), theme resolution, Tidepool math
    └── types/glsl.d.ts            # Ambient declarations for raw shader files
```

## 4. Build, Test & Verification Commands

These come from `package.json` and `.github/workflows/deploy.yml`. They were **not run** while writing this document because dependencies were not installed.

```bash
npm ci                 # Install exact lockfile versions (what CI uses)
npm run dev            # Start the Next.js dev server for manual checks
npm run typecheck      # tsc --noEmit: strict type checking
npm run lint           # eslint .: Next, TypeScript and import-style rules
npm run build          # next build: compiles and writes the static export to out/
npm run verify         # typecheck, then lint, then build (best pre-push check)
npm run format:check   # prettier --check .: formatting only; not in verify or CI
npm run format         # prettier --write .: rewrites files in place
```

There is no `test` script. `npm run start` (`next start`) is defined, but the project uses `output: "export"`; serve `out/` with a static file server to preview the production build.

## 5. Known Gotchas & Invariants

**Build and deployment**

- **Static export only.** Features that need a server at request time (dynamic route handlers, server actions, default image optimization) will not work on Pages.
- **Pushing to `master` or `main` deploys.** Other branches do not trigger the workflow, so run `npm run verify` locally.
- **Building may need network access**, because `next/font/google` fetches fonts at build time.
- **No env vars are required.** `NEXT_PUBLIC_CHAT_API_URL` is optional and baked in at build time. The Pages workflow does not set it, so the deployed site uses the on-device chat until it does. `.env*` files are ignored by git, except `.env.example`, which does not exist here.
- **Generated and ignored:** `node_modules/`, `.next/`, `out/`, `next-env.d.ts`, `*.tsbuildinfo`.
- **`AGENTS.md` contains a block managed by `next dev`**, which re-adds it if removed.

**Values that must change together**

- **Theme logic exists twice:** `THEME_INIT_SCRIPT` in `src/app/layout.tsx` and `resolveInitialTheme` in `src/lib/theme.ts`. Keep the storage key and the 19:00–07:00 dark window in sync.
- **Slideshow timing exists twice:** `SLIDESHOW_INTERVAL_MS` (7500) and the `7500ms` in `.slideshow-bar-fill` in `src/app/globals.css`.
- **Project slugs are lookup keys.** A new `CASE_STUDIES` entry needs a case in `ProjectVisualPreview`, or its preview is blank. A simulator also needs an entry in `WALKTHROUGH_REGISTRY`.
- **A new project domain** must be added to `ProjectDomain`, `PROJECT_DOMAINS` and `DOMAIN_TONE`.
- **Disc grid size:** `GPGPU_GRID` (12) in `src/engine/SphereField.ts` must match `GRID_SIZE` in `src/engine/shaders/spheres.glsl.ts`.
- **Topology lists exist twice:** `TOPOLOGIES` in `src/components/engine/Phase2Controls.tsx` and `TOPOLOGY_OPTIONS` in `src/components/engine/UnderTheHoodDrawer.tsx`.
- **Tier labels are hardcoded** in `TIER_OPTIONS`; update them if `QUALITY_TIER_PARTICLES` changes.

- **Facts about Brandon exist twice:** `src/data/` and `workers/portfolio-chat/src/knowledge.ts`. The chat only knows the second, and it needs its own deployment.
- **Chat limits exist twice:** `MAX_MESSAGE_CHARS` and the history size in `src/lib/chatApi.ts` must stay within the limits in `workers/portfolio-chat/src/handler.ts`.

**Engine behavior**

- **Keep the render loop out of React.** Components should go through `useEngine()`, which throws outside `EngineProvider`. The engine itself is loaded by dynamic import to stay out of the initial bundle.
- **Choosing a tier manually disables automatic downgrades** (`userPinnedTier`). Otherwise the engine steps down after about 3 seconds below 34 FPS, and never steps back up.
- **The low tier is deliberately paced to about 30 FPS**, so 30 FPS there is not a regression.
- **Reduced motion stops the loop.** The engine draws single frames, the slideshow does not auto-advance, and CSS animations are effectively disabled.
- **Small height-only resizes are ignored on narrow screens** (under 160px of change) to prevent flicker when the mobile address bar moves.
- **The `dissipation` default (0.999) is above its slider maximum (0.995).** After moving that slider, only Reset restores the default.

**Stale or unused code**

- **Touch input does not stir the fluid**, although an inspector architecture note says it does; the pointer handlers return early for touch.
- **The engine pauses for hidden tabs, not when scrolled offscreen.** `telemetry.offscreen` is always `false`.
- **A comment in `EngineProvider.tsx` mentions Three.js**, which is not a dependency.
- **`Button.tsx` and `TelemetryTag.tsx` in `src/components/ui/` are not imported anywhere.** `PROFILE.disciplines`, `CaseStudy.featured` and `links.writeup` are not rendered.
