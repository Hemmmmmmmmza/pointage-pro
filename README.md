# Pointage Pro — Android

[![Android field app checks](https://github.com/Hemmmmmmmmza/pointage-pro/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/Hemmmmmmmmza/pointage-pro/actions/workflows/checks.yml)

An offline Android application for agricultural team attendance, production and daily reports. It is maintained from real field use, with separate screens for the day, data entry, daily cards and archives. Interface assets and report libraries are bundled in the app. Records stay on the phone; there is no account, backend or automatic synchronization.

**Android source version 2.5.2.** Pointage Terrain installs separately with its own package, certificate and local records. The original Pointage Pro build still requires the original signing certificate.

[See all 27 filled sample cards](docs/fiches.md) with fictional data. The seven daily declarations reuse local, farm-specific history. Detailed hires keep the recruits and the receiving team separate. The daily workforce recap includes Sub-Saharan supervisors in Faux fixes. The team breakdown counts them only under their own team’s Encadrement.

**Fiches → Déclarations du jour** provides seven offline reports for contractors and equipment, overtime, Montage & 3TACHA, fuel, farm products, PF/FF absences or early departures, and workers without transport. Reports have a separate date, PNG preview, WhatsApp text and archive view. **Engrais & phytos** defaults to yesterday and stores three independent product lists per farm. A daily edit only updates a saved list on explicit confirmation. Declarations leave attendance totals unchanged.

In **Saisie → Mouvements**, choose **Équipe**, **Équipe marocaine** or **Équipe subsaharienne** for a team hire or transfer. **Équipe** leaves the description blank. For a hire, enter the people in that team. For transfers and incoming teams, enter the number of teams and optionally their combined headcount. The pencil lets you fill it in later. These movements leave daily attendance unchanged.

**Fiches → Équipes subsahariennes** shows the number of people per team and a total. In **Saisie → Équipes**, use the pencil to correct **Groupe** without re-entering operations.

**Fiches → Fiches personnalisées** lets you combine free fields, section headings and notes with selected daily counts, operations and team lists. Reorder or hide rows and preview the PNG and WhatsApp message before sharing. Closing the day archives the original contents and keeps the template for reuse. Manual values and notes start blank, and linked data comes from the new day's records.

New trips reuse the voucher title, plate, departure time, variety and custom fields. The next day's first voucher can reuse details from the same farm and voucher type. Enter fresh quantities and rejects for each trip.

Each voucher has its own delivery date. Tap the date under **Bons de voyage** to correct all its trips, the recap, PNG and WhatsApp text. The attendance day and the archive containing the voucher stay unchanged.

Use **Récap. → Titre du récap.** to name the summary independently of its individual trips. The recap title appears once in the WhatsApp text and heads the exported card.

[User guide · Français / الدارجة](docs/user-guide.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [Source repository](https://github.com/Hemmmmmmmmza/pointage-pro)

## Field workflow

1. **Aujourd’hui** shows the current effectif, the day’s transport and production totals, and any people whose origin still needs to be recorded.
2. **Saisie** provides separate workspaces for teams, transport, personnel and movements. Tap an operation’s total to edit its quantities. The compact note shows the driver and departure for a single origin, and each share when there are several origins. Add an origin to split one operation between vehicles, a douar, the farm’s residents, or people who came on their own.
3. **Fiches** contains the daily PNG exports. **Détail par opération** omits operations whose combined headcount is zero. Their entries remain editable in Saisie. **Bons de voyage** creates individual and combined PNGs and WhatsApp text for shipments, transfers and custom reports. **Bons récents** lets you complete a previous day's shipment. **Récap. → Rattacher** moves a trip entered today to a matching earlier voucher after confirmation. Choose the persistent PNG proportions under **Réglages → Format des bons de voyage**. **Archives** provides the closed reports, retained versions, and PNG/PDF exports.
4. **Clôturer la journée** archives the draft before clearing daily values. **Exporter en JSON** saves archives, the current draft, dates and settings.

From **Saisie → Équipes → Importer les équipes**, choose the saved HTML or ZIP. Group by the report’s team leaders or by vehicles. The vehicle layout keeps separate groups for Secteur, Douar, Sans transport (N.A.) and unknown transport. Each row keeps its source. Imported FF/PF rows start in **À classer** unless the operator selects **Reprendre les catégories FF / PF du relevé**. Tap the origin to set the category. A person listed without an operation remains visible in their team and contributes no headcount. A dated attendance file is checked against its own summary. Each attending worker with the role of caporal is assigned to Encadrement in the app and counted once. Loading a different file with counts replaces the active teams and attendance after confirmation without creating an archive. Counts can be imported as shown on the dated report or left blank for a new day. The report model derives totals from allocations; entering the same manual headcount in different operations still counts each entry.

The workflow draws on [ODK Collect’s offline field collection](https://github.com/getodk/collect) and the [GOV.UK task-list pattern](https://github.com/alphagov/govuk-design-system/blob/main/src/patterns/complete-multiple-tasks/index.md) for visible outstanding work. [Lucide](https://github.com/lucide-icons/lucide) icons and [Fuse.js](https://github.com/krisk/Fuse) operation search are bundled locally. Android saves PNG cards directly in Downloads.

## Protecting field records

- **Complete backups:** versioned JSON includes the unfinished draft as well as archived reports. Imports accept the complete format and legacy archive-only files, up to **8 MiB**. Legacy files cannot recover a draft they never contained.
- **Resume work across devices.** Check the farm, date, teams and headcount before restoring. **Reprendre dans Saisie** opens the incoming work for editing and keeps the displaced draft in Archives. **Garder ma saisie** keeps local work active and archives a different incoming draft. Use **Archives → Ouvrir** to resume a specific version later. Copying another date into today requires an explicit choice.
- **Day changes:** the phone's local date determines the working day. Before the next edit or closure, an older day's work is archived. Repeated empty closure cannot replace a completed report.
- **Visible failures:** failed storage writes show an error and keep the in-memory work available for export. A recovery export from damaged storage requires repair before restoration.

Backups are plain text. Keep an independent copy outside the app and use synthetic data in public issues. Browser previews and Android have separate storage; moving between them requires JSON export/import. Uninstalling the app or clearing its data removes its local records.

## Run a local preview

Use Node.js 22, as in CI, and npm:

```sh
git clone https://github.com/Hemmmmmmmmza/pointage-pro.git
cd pointage-pro
npm ci
npm run build:web
npm run serve
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). The preview serves only `dist/web/`; rebuild after changing the source. `build:web` bundles the interface, local fonts, PNG export library and PDF library, retaining third-party notices. The PDF bundle is built from source using the versions pinned in `package-lock.json`.

## Run checks

After building the web assets:

```sh
npm test
npx playwright install chromium
npm run test:browser
```

The tests cover storage, backup validation, report conflicts, date changes, mobile layouts and real browser PNG/PDF generation. Native scenarios in Chromium simulate Android's bundled asset loading and document bridge. Installation, the Android file picker, WebView behavior and upgrades still need testing on a device.

## Verify the Android build

The build uses Bash, Java 17, `zip`, Android API 35 and SDK Build Tools 35.0.1. Set the SDK paths for your machine:

```sh
export ANDROID_BUILD_TOOLS=/path/to/android-sdk/build-tools/35.0.1
export ANDROID_PLATFORM_JAR=/path/to/android-sdk/platforms/android-35/android.jar
npm run build:android:check
```

This command compiles and packages the app without signing credentials. It checks the package identity and deletes the temporary unsigned APK. It produces no installable release.

### Signed release build

The release command requires the existing project signing key. The script verifies its public certificate fingerprint against `android/release-signing.sha256` and retains the application ID `ma.pointage.pro.q`.

| Variable | Purpose |
|---|---|
| `POINTAGE_KEYSTORE` | Path to the existing release keystore |
| `POINTAGE_KEYSTORE_PASSWORD` | Keystore password |
| `POINTAGE_KEY_ALIAS` | Key alias; defaults to `pointage` |
| `POINTAGE_KEY_PASSWORD` | Optional private-key password if different from the keystore password |
| `POINTAGE_PREVIOUS_APK` | Optional installed reference APK; verifies the certificate, package and increasing version code |
| `POINTAGE_EXPECTED_CERT_SHA256` | Optional confirmation of the pinned fingerprint; cannot replace it |

With the SDK and signing variables configured:

```sh
npm run build:android
```

Successful validation produces `dist/android/Pointage-Pro.apk`, `Pointage-Pro.apk.sha256` and `build-info.json`. Failed validation leaves an earlier successful output intact. Keep signing keys and passwords outside the repository.

For a side-by-side field trial, run `npm run build:android:preview` with the same signing credentials. The output at `dist/android/preview/Pointage-Apercu.apk` installs as **Pointage Aperçu** with application ID `ma.pointage.pro.q.preview` and its own local data. If you set `POINTAGE_PREVIOUS_APK`, use an earlier APK from the same channel.

For **Pointage Terrain**, use `npm run build:android:terrain` with the separate Terrain keystore. The script checks the Terrain certificate against `android/terrain-signing.sha256` and outputs `dist/android/terrain/Pointage-Terrain.apk` with application ID `ma.pointage.pro.terrain`. Only use a previous Terrain APK as its update reference. Keep a secure backup of signing material outside the source and APK repositories.

An in-place update needs the same package, signing certificate and a higher version code. Export data before testing an update; do not uninstall an existing app to work around a signature mismatch. Verify the signed build on a phone, including airplane mode, backup/restore and report exports, before distributing it.

## Contribute

Use [issues](https://github.com/Hemmmmmmmmza/pointage-pro/issues) for reproducible bugs or proposed improvements and read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Changes should preserve field records, offline operation and the existing phone interface. The [user guide](docs/user-guide.md) documents the workflow and backup compatibility.

## License

Pointage Pro source and documentation are available under the [MIT License](LICENSE), which permits use, modification and redistribution with its copyright and license notice. Bundled dependencies retain their own licenses; the build copies their notices into `dist/web/vendor/`.
