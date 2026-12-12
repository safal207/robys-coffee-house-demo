# Public Android APK distribution

The existing emulator acceptance workflow is the development gate. Do not tag a release before it passes and the customer cart, reload persistence, amount and Turkish cashier display are verified. The published menu uses a display-only order. Do not promise QR checkout, automatic submission or online payment. No APK signed by the standard Android debug key may be distributed to customers.

The owner generates and securely backs up a dedicated Android release keystore (do not commit it, send it in chat, or publish it). In GitHub Settings → Secrets and variables → Actions, configure:
- ROBYS_ANDROID_KEYSTORE_B64 (base64 of the keystore)
- ROBYS_ANDROID_KEYSTORE_PASSWORD
- ROBYS_ANDROID_KEY_ALIAS
- ROBYS_ANDROID_KEY_PASSWORD

Keep the same signing key for app updates. Keep the APK application ID stable. After approval, create an immutable tag robys-mobile-v1.0.0 on the verified mobile commit. The tag workflow builds, signs, verifies, runs emulator tests on the exact signed APK, then creates a public beta Release only on success. Never reuse an existing release tag.

Public download (once release exists): https://github.com/safal207/robys-coffee-house-demo/releases/download/robys-mobile-v1.0.0/Robys-Coffee-House.apk

The website download page must be merged/deployed only after the APK URL returns the correct signed file, and the website's required CI passes. Android only; do not imply iOS availability. No payment is submitted by this app.
