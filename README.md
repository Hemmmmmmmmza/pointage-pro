# Pointage Pro

A French-language attendance and agricultural operations app for day-to-day work on a phone. Record team counts, track harvest output and transport, close the working day, and keep reports on the device.

The app runs in the browser without an application account or a backend. It can be installed from an HTTPS host and used offline after its files have been cached. **Your records stay in the browser on that device; there is no automatic cloud backup or device sync.**

[User guide / Guide d’utilisation](docs/user-guide.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changes](CHANGELOG.md)

## What it does

- Full-day and half-day team attendance, operations and supervisory counts.
- Daily recruitment, transfers and incoming workers.
- Transport details and totals, including teams arriving by sector or village.
- Harvest production by greenhouse and kilograms per recorded harvest worker.
- Daily reports, archived report versions, and PNG/PDF export.
- Complete JSON backups and restoration, including the unfinished working day.
- A phone installation flow and a visible offline-readiness status.

Counts represent the entries made for each operation. The app does not identify individual workers or automatically deduplicate a person entered in several operations. Half-day inclusion is a headcount option, not a payroll or full-time-equivalent calculation.

## Use it on a phone

1. Open the app’s HTTPS address in your normal browser while connected to the internet.
2. Wait for **Prêt hors connexion : pointage et exports disponibles.** Opening the page alone is not proof that all files were saved.
3. Use the install action when your browser offers it. On Android, the browser menu may call this **Install app** or **Add to Home screen**. On iPhone, use Safari’s **Share → Add to Home Screen**.
4. Before taking the app into the field, turn on airplane mode, reopen it from the home screen and check that it loads.
5. Export a complete JSON backup regularly and keep a copy outside the browser.

An installed app can still lose its local records if browser/site data is cleared or the device is lost. Offline availability and data backup solve different problems.

### Moving an existing installation

**Export from the old address before changing the site, browser or phone.** Open the new app and restore the JSON file there. Browser storage belongs to the site and browser profile; a different address does not automatically receive old records. Keep the original backup until the restored reports have been checked.

Old archive-only JSON exports can also be imported. They contain only reports that were archived when the export was made; they cannot recover an unfinished day that was absent from that file.

## A first working day

1. Tap the company heading to enter the report’s company and location details.
2. In **Journée Complète**, add a team and the operations it performs, with the number of people for each operation.
3. Use **Demi-Journée** for partial-day teams. Decide whether to include them in the global recap using **Inclure ½ Journée au Récap.**
4. Enter harvest quantities in **Saisie Rendement**, then check the totals.
5. Choose **Clôturer la Journée** to archive the day. Use the archive date search to reopen a report and export it as an image or PDF.
6. Choose **Sauvegarde complète (JSON)** before ending the session or moving to another device.

See the [user guide](docs/user-guide.md) for restoration, report versions, calculation details and troubleshooting.

## Run locally

The app is static HTML, CSS and JavaScript. Local development requires Node.js 20 or newer and does not require compilation.

```sh
git clone https://github.com/Hemmmmmmmmza/pointage-pro.git
cd pointage-pro
npm run serve
```

Open the local address printed by the server. A localhost server is suitable for service-worker development. Serving a computer’s local-network HTTP address to a phone does not provide the same secure-context features; use HTTPS for a phone installation.

You can also open `Index.html` directly for the basic browser app. Keep the accompanying files in their relative locations. A `file://` session does not support the installed/offline service-worker flow, and its browser storage behavior can differ from a hosted copy.

## Development and checks

```sh
npm ci
npm test
npx playwright install chromium
npm run test:browser
```

The tests cover data preservation and the browser workflow. When changing calculations, archives or storage, add a regression case for the behavior being fixed. The project keeps the existing storage keys so upgrades on the same origin can read earlier records.

To prepare a distribution containing only application assets:

```sh
npm run build
```

Deploy the generated `dist/` directory to an HTTPS static host. Keep the existing URL stable for users who already have records. Do not upload backups or operational data as website assets. A hosting change is not a data migration.

## Data and maintenance

Records are stored using browser Local Storage. Backups are plain JSON files and may contain names, locations, transport details and other information entered by the user. Keep real records out of public GitHub issues and screenshots.

The project is maintained by [Hemmmmmmmmza](https://github.com/Hemmmmmmmmza). Bug reports and small, reproducible improvements are welcome through [GitHub Issues](https://github.com/Hemmmmmmmmza/pointage-pro/issues). See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow and [SECURITY.md](SECURITY.md) for reporting security concerns.

## License

Pointage Pro is released under the [MIT License](LICENSE). It permits use, modification and distribution, including commercial use, subject to the license’s notice requirements. Bundled third-party libraries retain their own notices; see [vendor/README.md](vendor/README.md).
