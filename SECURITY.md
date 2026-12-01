# Security and data handling

## Scope

Pointage Pro stores attendance and operational records in the browser on the device. It does not provide an application login, cloud synchronization or encrypted backup files. Device/browser access controls and a reliable backup routine remain important when real operational data is used.

The current repository version is the maintained version. Keep the installed app updated after making a complete JSON backup.

## Report a vulnerability

If GitHub displays **Report a vulnerability** under this repository’s Security tab, use that private reporting route.

If private reporting is unavailable, open an issue titled **Private security contact requested**, without exploit details, real records or an attached backup. The maintainer can arrange an appropriate private channel. Do not publish worker information or working credentials in an issue.

A useful report describes the affected version, browser, impact and reproduction steps using synthetic data. A response or fix timeline is not guaranteed.

## Handling backups

- JSON backups can contain everything the user entered, including team names and locations. Store and share them accordingly.
- Import only a backup you trust. The app validates its structure, but validation is not a substitute for knowing where the file came from.
- Export before clearing site data, changing browsers, switching hosting addresses or replacing the phone.
- An offline cache keeps the app available; it does not create an independent backup of records.
