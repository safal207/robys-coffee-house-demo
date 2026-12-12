# Roby's Telegram Mini App v1

An isolated mobile-first entry page, reusing the existing same-origin photo feed, list, grid, Smart Choice and order-draft flow. No duplicate catalog or cart is introduced. The personal feed is available through the existing menu control, not a new account. Browser and Telegram WebView storage may be isolated; cross-device synchronization is not promised.

## Pilot setup (after release)
1. Register a bot in @BotFather using /newbot. Keep its token in a private server-side secret store; never commit it.
2. Enable Main Mini App in Bot Settings > Configure Mini App. Point it to the published HTTPS URL ending in /telegram/. Optionally set a bot menu button to the same URL.
3. Test the direct link and menu button on Telegram iOS, Android, and Desktop. The bot username and published URL must be verified before sharing.

## Scope and trust boundary
The only new external script is the official Telegram SDK, explicitly allowed on the new page. Existing pages retain their CSP. Validate SDK behavior under CSP and Trusted Types in actual clients before release. initDataUnsafe is used solely as a language hint, not authentication. No user ID, token, personal profile, bot requests, payment or automatic order transmission is implemented. Existing order drafts remain explicitly drafts.

For phase 2: server-side validation of Telegram initData and auth_date, verified session, server-side menu price calculation, idempotent order submission to existing counter API, permissioned bot notifications, privacy and consent. Never trust client-provided totals or identity. No payments until merchant integration and end-to-end testing.

## Acceptance
- TR/EN/RU language selection, invalid language fallback, and language propagation to internal routes.
- 320px / 390px / desktop layout, dark theme, Telegram safe areas, accessible keyboard and touch targets.
- Browser fallback when SDK is unavailable; actual Telegram menu launch, back navigation and theme change.
- Add/edit/remove cart items in existing menu, refresh and check draft persistence in the same WebView; test isolated storage and offline/error paths.
- Verify CSP, source integrity, npm run check and npm run verify:security before opening PR per AGENTS.md; visual evidence and device testing before merging.

## Phase 2 candidate
Use the existing hosted counter HTTPS origin for /telegram/, not a different static origin. Set TELEGRAM_BOT_TOKEN and TELEGRAM_IDENTITY_KEY (independent 32-byte random hex key, stable across restarts) in the server secret store. Both unset disables all Telegram endpoints; a partial/invalid configuration fails startup. Never send secrets in chat or commit them. Telegram HMAC validation uses a 5-minute freshness window and 30-second future skew. The separate 15-minute signed HttpOnly customer cookie grants no staff privileges. Logout clears the cookie; a copied session remains usable until expiry. Replay of a valid initData within its short validity window is possible, so HTTPS and no request-body logging are required. Rotating the identity key invalidates sessions and access to previous Telegram orders; define a migration before rotation.

POST /api/counter/telegram/session with {initData}; GET /api/counter/telegram/session; POST /api/counter/telegram/logout with {}. The opt-in authenticated order adapter accepts POST /api/counter/telegram/orders?lang=ru with {ticketPayload} and GET /api/counter/telegram/orders/:id?lang=ru. It uses the same canonical quote, idempotency, SQLite order store and staff state transitions as existing guest orders. No guest capability or user identity is returned. The existing guest checkout is unchanged; the Mini App includes a separate explicit review/submit/status panel over the same shared draft and ticket identity. Avoid resubmitting a ticket already sent through guest checkout (conflict). No production traffic or payment test.

Touch feedback, persistent bottom navigation, reduced-motion fallback and optional Telegram haptics are implemented on the entry page only. Actual iOS/Android WebView performance and safe-area behavior require device verification.

The order panel reads the canonical shared draft and refuses legacy conflicts. Review then confirm; changed ticket or amount requires another confirmation. The server still computes the actual quote. A successful response is retained as an opaque order ID in sessionStorage; receipt reads require a freshly verified cookie. Status is manually refreshed. One receipt per WebView session is supported; starting another identical order and clearing receipt/ticket identity safely is not implemented in this pilot. Menu edits still use the existing menu UI; return navigation and storage continuity need real-device acceptance. No automatic order submission.

## Fluid UI v0.3 candidate
Four same-document screens (home, menu, cart, account), query-based navigation preserving Telegram launch fragment, category chips and search, lazy WebP images, product dialog with quantity and mandatory variant selection, native swipe strips, shared transactional cart, reduced-motion fallback. The Smart Choice route is still a full-page legacy handoff. No new catalog or order store. Browser back and Telegram BackButton have separate behavior. Guest cart is editable before login; sending still requires verified session and confirmation. Existing recovery notice handles legacy storage conflicts.

Run node --test scripts/test-telegram-mini-app.mjs and node scripts/test-telegram-fluid-e2e.mjs after npm ci and Playwright Chromium installation. Device frame-rate/INP, real Telegram SDK, Android/iOS safe areas, payment and full CI remain acceptance gates. Do not publish or merge until verified. No live orders in the E2E suite.

## Fluid v0.4
Reuse one existing pairing MP4 with explicit playback and preload=none; the almond tart remains a photograph (no fabricated video). Personal feed uses the existing per-device engagement store and makeMyFeedPlan; no server profile or popularity claim. Quick Smart Choice pairs use the existing PAIRS and canonical cart, with current component prices and an explicit add action. Full five-question Smart Choice remains a separate page. Animation restarts after committed cart mutation, respects reduced motion. E2E prints wall-clock initial-ready, click navigation and committed-add observations plus transfer bytes; not an INP or FPS measurement. Real Telegram device playback, touch gestures and full performance remain unverified. CI now runs the repository ffprobe prerequisite.

## Guest handoff, 12 December

The two featured menu pairs open their own detail sheets. They expand to the priced catalog components only when the current menu-total contract matches. Guest checkout shows a local Turkish ticket with photos. It does not post an order, create a payment or redirect to the hosted guest flow. A verified Telegram session keeps the existing review and explicit submit path. There is still no automatic fresh order after an existing receipt.

Run `node scripts/test-telegram-fluid-e2e.mjs` to reproduce the guest flows. The browser test blocks the external SDK and checks zero order writes. See the [product acceptance notes and captures](qa/telegram-guest-20261212/README.md).
