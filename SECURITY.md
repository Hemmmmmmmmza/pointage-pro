# Security and data

## Local records

The Android app bundles its interface and report libraries. It has no application account, backend or automatic synchronization. Records are kept in the Android WebView's local storage. Clearing app data or uninstalling the app removes that storage.

JSON backups are unencrypted and may contain team names, locations and other entered information. Keep an independent copy in an appropriate location. Legacy archive-only files do not include an unfinished draft. Complete backups require a compatible reader from source version 1.1.0 onward.

Imported JSON is validated before writes and limited to 8 MiB. A recovery export from damaged storage is intended for repair; it cannot be restored directly. Never upload a real backup to a public issue to demonstrate a bug.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting for [this repository](https://github.com/Hemmmmmmmmza/pointage-pro/security) if enabled, or an established private channel with the maintainer. If neither is available, an issue can request a private contact without disclosing the vulnerability or sensitive data.

Provide reproducible steps with synthetic data, the source or APK version, the Android version and the expected impact. Ordinary non-sensitive bugs can be reported in [issues](https://github.com/Hemmmmmmmmza/pointage-pro/issues).

## Android release integrity

An update that preserves an installed app needs the same application ID and signing certificate. The release build verifies the certificate fingerprint pinned in `android/release-signing.sha256`; this public fingerprint is not a private signing key. Keep keystores and passwords outside the repository.

Export records before testing an upgrade and verify restoration on a test device. Compilation checks and browser simulations establish source behavior, while signed installation and device behavior require separate verification.
