# OnCall Local Google Visibility Calculator

Phone web app for in-person Google Business Profile pitches. One Cloudflare Worker serves the page and the API.
Live: https://oncall-calculator.chris-ece.workers.dev (PIN protected).

## Layout
- `src/worker.js`: API (SerpApi + Serper + website checks + KV storage). `src/core.js`: shared logic, also served to the browser.
- `src/page.src.html`: the app UI. `build.mjs` injects the logo/QR/flyer front and bundles everything into `dist/worker.js`.
- `src/flyer.html`: the printed flyer front (copied from the flyer project).
- `tests/`: unit tests, mock SerpApi/Serper server, Playwright end-to-end test.

## Rules
- Deploy = push to `main` (Cloudflare Workers Builds runs `npx wrangler deploy`, which runs `node build.mjs` via `[build]` in wrangler.toml); check the commit at /api/health. Run `npm test` and the e2e test first.
- Never commit secrets. Keys live in Cloudflare: SERPAPI_KEY, SERPER_KEY, OUTSCRAPER_KEY, ACCESS_PIN (and an unused SCRAPINGBEE_API_KEY).
- Keep `wrangler.toml` bindings matching the live Worker (PROSPECTS KV `900abd0b4dc448ea8ea9cef0cfa0ab26`), or a deploy will drop them.
- No em dashes in user-facing copy (build fails on them). Plain, short copy for a busy owner.
- Don't fabricate data: unknown values show "n/a", never a guessed 0 or "No".
- Serper is used first for everything it can do (business lookup, map/web/autocomplete searches, 90-day reviews), with automatic SerpApi fallback.
- Outscraper (OUTSCRAPER_KEY) comes first for claimed, posts, photos and owner replies; then SerpApi; then n/a. Nothing breaks if either is missing or out of credit.
- An owner replying to under 50% of recent reviews (REPLY_MIN) is always a gap and always a to-do on the action plan.
- Review mentions count only reviews from the last 90 days ("X of N"), the same way for every business.
