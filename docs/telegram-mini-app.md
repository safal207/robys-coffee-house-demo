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
