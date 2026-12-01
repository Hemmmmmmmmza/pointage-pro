# Changelog

Changes are listed by their effect on people using and maintaining the app.

## 1.0.0 — 2026-12-01

### Data preservation

- Protect closed daily reports during date rollover and repeated close actions.
- Preserve earlier report versions when a later version is stored for the same date.
- Export complete JSON backups containing archived reports, the current draft and application settings.
- Restore validated backups, including legacy archive-only exports, without silently replacing existing local records.
- Surface storage errors in the interface.

### Phone and offline use

- Add an app manifest, installation guidance and offline-readiness status.
- Cache application assets for offline use after a successful first online visit.
- Keep application updates from forcing a reload during data entry.

### Maintenance

- Add regression checks for data preservation and browser behavior.
- Expand the setup instructions, user guide, contribution guidance and issue templates.
- Document local-storage limitations and migration between browsers or site addresses.
- Release the project code under the MIT License and retain bundled dependency notices.

## Initial public version — 2026-11-23

- Publish the browser app and initial English README.
- Include full-day/half-day attendance, recruitment and transfers, transport, harvest production, daily reports, archives, and export.
