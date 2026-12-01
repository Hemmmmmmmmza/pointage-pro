# Contributing to Pointage Pro

Contributions should preserve recorded work and make the app dependable on a phone in the field. The dark and lime interface is the visual reference.

## Propose a change

Open an [issue](https://github.com/Hemmmmmmmmza/pointage-pro/issues) with the expected behavior and reproducible steps, or a focused pull request with the reason for the change. For Android problems, include the app version, Android version and whether the device was offline. Use synthetic names and figures.

Keep real backups, signing keys and passwords out of issues and commits. See [SECURITY.md](SECURITY.md) for security reports.

## Verify your work

Use Node.js 22 and npm:

```sh
npm ci
npm run build:web
npm test
npx playwright install chromium
npm run test:browser
```

Rebuild web assets after source changes; browser tests use `dist/web/`. `npm run serve` provides the local preview. With Java 17 and the Android SDK paths configured as described in the [README](README.md), `npm run build:android:check` verifies native compilation without a signing key.

Browser tests simulate the Android asset loader and document bridge. For native changes, also record any device testing of installation, airplane mode, the backup/restore picker, report exports and the Back button. State which checks you ran and which remain untested.

## Behaviors to preserve

- Read existing storage keys and legacy archive files. Test migrations with existing drafts and archives.
- Preserve closed reports across repeated closure, imports and local date changes.
- Keep in-memory work available when storage writes fail and show the failure clearly.
- Validate imported JSON before writing, retaining distinct conflicting reports and local drafts.
- Bundle all resources needed in the field. Discuss any proposed network dependency or synchronization before introducing it.
- Preserve package identity and signing compatibility for updates. Treat a signed release as a separate step from compiling source.
- Check narrow screens, long team names, keyboard use and exports with synthetic data.

Explain the problem, resulting behavior, data compatibility and relevant verification in the pull request. Update the user guide and changelog when workflows change. Include license notices for any added dependency.
