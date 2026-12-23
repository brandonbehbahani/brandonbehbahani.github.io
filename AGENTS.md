<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Portfolio live demo rules

- **Live demos must reflect their source project repo's real look.** Every standalone project demo (e.g. under `public/demos/<slug>/`) must copy and preserve the visual design of its corresponding project repository verbatim — including its own stylesheets, layout, typography, canvases, sprites, animations, themes, and background effects — rather than re-skinning or simplifying it inside the portfolio's layout, so visitors see each project's authentic interface.
- Keep portfolio chrome strictly minimal (a small unobtrusive `← Back to portfolio` link and preview/API-key/install dialog when needed) so it never alters or obscures the project's own UI.
