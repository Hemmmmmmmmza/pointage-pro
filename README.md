# Pointage Pro — Android

[![Android field app checks](https://github.com/Hemmmmmmmmza/pointage-pro/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/Hemmmmmmmmza/pointage-pro/actions/workflows/checks.yml)

An offline Android application for agricultural team attendance, production and daily reports. It is maintained from real field use, with a French interface, a dark and lime color scheme, and all interface assets and report libraries bundled in the app. Records stay on the phone; there is no account, backend or automatic synchronization.

**Android source version 1.2.2.** The application uses the same package and signing certificate as the original Android release.

[User guide · Français / الدارجة](docs/user-guide.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [Source repository](https://github.com/Hemmmmmmmmza/pointage-pro)

## Field workflow

1. **Prepare teams:** add teams, operations, headcounts, work locations and transport in **Pointage**. Record half-day teams separately in **Demi-journée**.
2. **Record the day:** enter production totals and greenhouse quantities in **Rendement**, then check the dashboard's attendance and production figures.
3. **Close and review:** **Clôturer la journée** archives the report before clearing daily values. Teams and configuration remain available. **Archives** provides report history, retained versions and PNG/PDF exports.
4. **Keep a backup:** **Exporter en JSON** saves archives, report versions, the current draft, dates and settings. **Restaurer un JSON** validates and merges a backup while preserving local work.

Counts represent the values entered for each operation; people entered in several operations are not deduplicated. Including half-day teams adds their headcount to totals, without calculating half-day pay.

**Sur téléphone :** le [guide utilisateur](docs/user-guide.md) explique le pointage, la clôture et les sauvegardes. **بالدارجة:** دليل الاستعمال فيه كيفاش تخدم فالميدان وتحافظ على نسخة من البيانات قبل التحديث أو تبديل الهاتف.

From **Pointage → Équipes et opérations → Importer les équipes**, choose the saved HTML or ZIP. The import adds editable teams and operations, either grouped by vehicle or by the report’s team leader. **Reprendre les effectifs du relevé** fills counts from the dated report. Clear the option to prepare the same teams with blank counts for a new day. FF and PF annotations are carried into the operation’s category. Existing entries and archives are retained when importing. Guard duties and guard roles are counted separately. The source’s aggregate Fixe status is shown separately when the source does not assign PF to individuals.

Android saves PNG cards directly in **Downloads**. Other exports use the system document picker.

## Interface

These screenshots contain **synthetic demonstration data**.

<img src="docs/images/archives.png" width="280" alt="Archives on a mobile screen, with synthetic demonstration data">

<details>
<summary>View the full dashboard screenshot — synthetic demonstration data</summary>

![Full mobile dashboard with synthetic demonstration data](docs/images/dashboard.png)

</details>

## Protecting field records

- **Complete backups:** versioned JSON includes the unfinished draft as well as archived reports. Imports accept the complete format and legacy archive-only files, up to **8 MiB**. Legacy files cannot recover a draft they never contained.
- **Conflict preservation:** a different imported report for an existing date becomes a retained version. Meaningful local draft data stays in place; a differing incoming draft is preserved in the archives.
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

An in-place update needs the same package, signing certificate and a higher version code. Export data before testing an update; do not uninstall an existing app to work around a signature mismatch. Verify the signed build on a phone, including airplane mode, backup/restore and report exports, before distributing it.

## Contribute

Use [issues](https://github.com/Hemmmmmmmmza/pointage-pro/issues) for reproducible bugs or proposed improvements and read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Changes should preserve field records, offline operation and the existing phone interface. The [user guide](docs/user-guide.md) documents the workflow and backup compatibility.

## License

Pointage Pro source and documentation are available under the [MIT License](LICENSE), which permits use, modification and redistribution with its copyright and license notice. Bundled dependencies retain their own licenses; the build copies their notices into `dist/web/vendor/`.
