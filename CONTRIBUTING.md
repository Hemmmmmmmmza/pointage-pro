# Contributing to Pointage Pro

Pointage Pro is a small browser app used for attendance and agricultural operations. A useful change keeps phone use straightforward and preserves existing local records.

## Report a bug

Open a [bug report](https://github.com/Hemmmmmmmmza/pointage-pro/issues/new/choose) with:

- The browser, operating system and whether you use the installed app or a browser tab.
- The steps to reproduce the problem with invented team names and numbers.
- What you expected and what happened.
- Whether the app was online or offline, and which offline status it displayed.

Do not attach a real backup, worker details, company records or credentials. If a small example file is needed, create one from synthetic data. Follow [SECURITY.md](SECURITY.md) for security issues.

## Make a change

1. Fork the repository and create a branch for one problem.
2. Run the app locally with `npm run serve`.
3. Make the smallest change that addresses the problem.
4. Run the relevant checks below and describe their results in the pull request.
5. Explain the user-visible behavior, including any effect on existing data or backups.

```sh
npm ci
npm test
npx playwright install chromium
npm run test:browser
```

Use the Node version required by `package.json`. The app itself has no production build step.

## Protect existing records

- Keep existing Local Storage keys readable. A schema change needs a migration and a regression test using an older saved state.
- Never silently overwrite a closed report during a date change or a repeated close action.
- A failed write must not be shown as a successful save or clear the only copy of a report.
- Backups must include the unfinished day. Import must validate the format before changing stored data.
- Test empty state, an existing archive, a report with a prior version, and invalid backup input when those paths change.
- Avoid adding analytics, remote data transfer or a backend as an incidental part of another change.

## Phone and offline checks

For changes to the interface, test a narrow phone viewport, long names, visible focus and the dark theme. Use actual controls and readable labels rather than relying only on colors or icons.

For changes to the service worker or app assets, check a fresh online visit, the offline-ready state, an offline reload, and an update while the app is open. Keep the service-worker cache list and cache version consistent with the files shipped. Do not force an update reload while a user is entering data.

For reporting changes, check both the on-screen report and PNG/PDF export with synthetic values. Preserve the existing meaning of attendance counts unless the pull request explicitly proposes and documents a change.

## Documentation

Keep the French control names in the user guide aligned with the interface. Update the changelog for user-visible changes. Screenshots must contain synthetic data, and adoption or performance claims must have evidence.

There is no guaranteed response time for issues or pull requests. A clear reproduction and a focused patch make review easier.
