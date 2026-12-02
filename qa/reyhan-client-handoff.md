# Reyhan handoff: minimal menu-first patch (2026-11-13)

## Scope

- Homepage primary action is the existing multilingual photo menu, not a checkout flow; Smart Choice stays available as a secondary action.
- Seasonal Halloween badge markup removed from the homepage and menu.
- Google review reading and writing links target the public Roby's Coffee House place ID: `ChIJpdkfSnH13BQRAEJUSGpYxNg`. Review URLs are candidates only: independently verify on Android Chrome, iOS Safari, Firefox, and a signed-in Google account before publishing.
- Route links now include `destination_place_id`; the decorative map's search query names the café instead of only the street.
- Catalog products, prices, photos, images, account rights, and any cashier/owner dashboard remain untouched.

## Human verification and owner sign-off required

1. Reyhan: confirm this Place ID and exact address: Pazarcı mah. Uğur Mumcu cad. Deniz Apartmanı 95/1 AA, Gazipaşa, Antalya. Source: publicly indexed business listing; not owner-signed.
2. Reyhan: provide the official review-sharing URL from Google Business Profile → Read Reviews → Get more reviews → Copy, replacing the candidate write-review link if different.
3. On two mobile OSes and desktop browsers, tap each button and verify Roby's business profile, the reviews tab, and the correct write-review form (including logged-out flows).
4. Approve product photos, product names, prices, hours and reuse rights separately (Issue #488); never infer approval from technical CI.
5. Capture TR/EN/RU snapshots and run manual layout/accessibility regression (including smaller 320px viewports and PWA refresh).
6. Check CI and independent reviewer feedback before changing main or publishing.

## CLEANUP-006 visual triage

The Actions comparison used base `59f127c69983eae57215868679d8fa46bab89931` and PR head `f36aa3b9defc3d432e8260158f07e642d9533f01`. Both capture attempts produced identical result rows. Of 43 Turkish-language comparisons, 18 passed and 25 failed. The restored ZIP has SHA-256 `5ad342803c9172994bec02b1651548e3a446d2b87478450d335c95cf811ce280`. [Visual run](https://github.com/safal207/robys-coffee-house-demo/actions/runs/43855712527) · [Screenshots and geometry](https://github.com/safal207/robys-coffee-house-demo/actions/runs/43855712527/artifacts/15633975881)

| Capture | Failed widths (CSS px) | Evidence and disposition |
| --- | --- | --- |
| Hero | 360, 390, 1366, 1440 | The primary button opens the menu. The secondary button offers help choosing. Both changes match the handoff. |
| Visit and map | 390, 1366, 1440 | The two Google review actions increased the contact section height by 123, 55 and 56 px respectively. The screenshots cover the displayed map card. |
| Menu sharing | 320, 360, 390, 768, 1366, 1440 | Both review links are visible. The larger share card accounts for the changed image dimensions. |
| Full landing page | 320, 390, 768, 1440 | The hero actions changed and the review row moved the following sections down. Full-page height grew by 123 px on the two phones and 56 px on tablet and desktop. |
| Full menu | 320, 390, 768, 1440 | Page height grew by exactly the corresponding share-card increase at each width. All 63 catalog image IDs, source paths and intrinsic sizes match across each final stable capture pair. |
| Daily offer | 360, 390, 768, 1366 | At 360, 768 and 1366 the fractional document position changed the enclosing PNG height by one pixel. At 390 all 744 marked pixels fall on the product and price line, within x=112–309 and y=71–82. |

At 390 px the offer measured 244.84375 CSS px high on both sides. Adding the review row moved its document Y from 8567.65625 to 8690.84375. In a separate local experiment with the same Playwright 1.55.1 and Chromium 140.0.7339.186, the original positions produced 661 differing pixels. Hiding only the new review row in the diagnostic page restored the base position and yielded zero differing pixels. Replacing the product name at that position yielded 888 differing pixels and exceeded the existing 0.3% limit. The regular comparison still uses the rendered product page.

The customer-facing defect was the language of the two review links on the list and grid pages. Direct entry in English and subsequent Russian or English selections kept the Turkish labels. The homepage translated them correctly. The menu now applies its active language to the elements marked for translation. The browser regression covers direct entry and switching through RU, TR and EN in both views.

Local checks of the corrected pages covered the homepage, list and grid at 320 and 390 px in Chromium, Firefox and WebKit. Both labels and link-center hit tests passed in all 72 language states. The corrected candidate reproduced the same 25 failing screenshot cases against the historical base. The reviewed-change validator still found zero matching records. Physical-device navigation to the Google profile and the design review remain open.

The local comparison with the previous PR head isolates the localization fix. It passed 42/43 on the first attempt and 43/43 on the second. In the first attempt the fixed directions/Instagram bar appeared on one hero screenshot at 360 × 640. Five paired captures of the original head matched. The exact timing of this difference remains unresolved. All 70 Chromium menu-feed journeys passed, including the list and grid language regressions.

## Reference

- [Google Maps URLs: search and directions with Place IDs](https://developers.google.com/maps/documentation/urls/get-started)
- [Google Business Profile: share a review request link](https://support.google.com/business/answer/16816815)
- GitHub Issue #488 tracks owner/photo/catalog release gates.
