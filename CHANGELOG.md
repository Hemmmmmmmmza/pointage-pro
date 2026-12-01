# Changelog

## 1.1.0 — Unreleased

Source prepared on 2026-12-01. A new signed Android APK is pending.

- Complete versioned JSON backups include archives, report revisions, the current draft, working dates and settings.
- Validated restore supports complete backups and legacy archive-only JSON, with an 8 MiB limit.
- Conflicting imports retain report versions and preserve meaningful local draft data.
- Repeated closure and local date changes preserve completed reports, including when the app stays open overnight.
- Storage errors remain visible while in-memory work stays available for export.
- Android assets, fonts and report libraries remain bundled for offline use, with the dark and lime interface preserved.
- PDF generation is rebuilt from source with pinned dependencies and retained third-party license notices.
- Regression tests cover storage and browser behavior; Android compilation can be checked without a signing key.
- Signed release builds verify the pinned certificate and produce a checksum and build metadata.
- Public source documentation includes the phone workflow, backup compatibility and contributor instructions.

## Earlier Android behavior

The existing application provides a dashboard, teams, operations, half-day entries, production, transport, daily archives and PNG/PDF exports. Earlier JSON exports contain archived reports only; they omit the unfinished draft and do not use the new complete-backup format.
