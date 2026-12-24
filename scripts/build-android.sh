#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
mode="${1:-release}"
[[ "$#" -le 1 && ( "$mode" == 'release' || "$mode" == '--check' || "$mode" == '--preview' || "$mode" == '--terrain' ) ]] || { printf '%s\n' 'Usage: build-android.sh [--check|--preview|--terrain]' >&2; exit 1; }
: "${ANDROID_BUILD_TOOLS:?Path to Android SDK Build Tools}"
: "${ANDROID_PLATFORM_JAR:?Path to the Android API 35 android.jar}"
POINTAGE_KEY_ALIAS="${POINTAGE_KEY_ALIAS:-pointage}"

fail() { printf '%s\n' "$*" >&2; exit 1; }
if [[ "$mode" != '--check' ]]; then
    : "${POINTAGE_KEYSTORE:?Path to the EXISTING Android release signing keystore}"
    : "${POINTAGE_KEYSTORE_PASSWORD:?Android signing keystore password}"
    export POINTAGE_KEYSTORE_PASSWORD
    [[ -r "$POINTAGE_KEYSTORE" ]] || fail 'The existing release keystore is not readable. No signing key is created by this script.'
fi
[[ -r "$ANDROID_PLATFORM_JAR" ]] || fail 'ANDROID_PLATFORM_JAR is not readable.'
for tool in d8 aapt2 zipalign apksigner; do
    [[ -x "$ANDROID_BUILD_TOOLS/$tool" ]] || fail "Android SDK tool is missing: $tool"
done
for tool in npm node javac zip; do command -v "$tool" >/dev/null || fail "Required tool is missing: $tool"; done

# Public fingerprint of the original 1.0.0 release, never a private signing key.
# An environment variable may confirm this value but cannot replace the pin.
# Passwords are read through environment variables, never command-line arguments.
pin=android/release-signing.sha256
if [[ "$mode" == '--terrain' ]]; then pin=android/terrain-signing.sha256; fi
expected_fingerprint="$(tr -d '[:space:]:' < "$pin" | tr '[:upper:]' '[:lower:]')"
[[ "$expected_fingerprint" =~ ^[0-9a-f]{64}$ ]] || fail 'The pinned release signing fingerprint is missing or invalid.'
provided_fingerprint="$(printf '%s' "${POINTAGE_EXPECTED_CERT_SHA256:-}" | tr -d '[:space:]:' | tr '[:upper:]' '[:lower:]')"
if [[ -n "$provided_fingerprint" && ! "$provided_fingerprint" =~ ^[0-9a-f]{64}$ ]]; then
    fail 'POINTAGE_EXPECTED_CERT_SHA256 must contain the original 64-digit SHA-256 certificate fingerprint.'
fi
if [[ -n "$provided_fingerprint" && "$provided_fingerprint" != "$expected_fingerprint" ]]; then
    fail 'POINTAGE_EXPECTED_CERT_SHA256 does not match the original pinned release certificate.'
fi
certificate_fingerprint() {
    local certificates fingerprint
    certificates="$("$ANDROID_BUILD_TOOLS/apksigner" verify --verbose --print-certs "$1")" || return 1
    fingerprint="$(printf '%s\n' "$certificates" | sed -n 's/^Signer #[0-9][0-9]* certificate SHA-256 digest: //p' | tr -d '[:space:]:' | tr '[:upper:]' '[:lower:]')"
    [[ "$fingerprint" =~ ^[0-9a-f]{64}$ ]] || { printf '%s\n' 'Expected exactly one APK signing certificate.' >&2; return 1; }
    printf '%s' "$fingerprint"
}

previous_fingerprint=''
if [[ "$mode" != '--check' && -n "${POINTAGE_PREVIOUS_APK:-}" ]]; then
    [[ -r "$POINTAGE_PREVIOUS_APK" ]] || fail 'POINTAGE_PREVIOUS_APK is not readable.'
    previous_fingerprint="$(certificate_fingerprint "$POINTAGE_PREVIOUS_APK")" || fail 'The previous APK does not have a verifiable signature.'
    if [[ -n "$expected_fingerprint" && "$expected_fingerprint" != "$previous_fingerprint" ]]; then
        fail 'The supplied expected signing fingerprint does not match the previous APK.'
    fi
    expected_fingerprint="$previous_fingerprint"
fi

application_id='ma.pointage.pro.q'
output_dir='dist/android'
apk_name='Pointage-Pro.apk'
if [[ "$mode" == '--preview' ]]; then
    application_id='ma.pointage.pro.q.preview'
    output_dir='dist/android/preview'
    apk_name='Pointage-Apercu.apk'
elif [[ "$mode" == '--terrain' ]]; then
    application_id='ma.pointage.pro.terrain'
    output_dir='dist/android/terrain'
    apk_name='Pointage-Terrain.apk'
fi

npm run build:web
mkdir -p "$output_dir"
build="$(mktemp -d "$PWD/$output_dir/build.XXXXXX")"
trap 'rm -rf "$build"' EXIT
mkdir -p "$build/classes" "$build/dex"

javac --release 8 -classpath "$ANDROID_PLATFORM_JAR" -d "$build/classes" android/src/PointageActivity.java

mapfile -d '' classes < <(find "$build/classes" -name '*.class' -print0)
"$ANDROID_BUILD_TOOLS/d8" --lib "$ANDROID_PLATFORM_JAR" --min-api 23 --output "$build/dex" "${classes[@]}"
"$ANDROID_BUILD_TOOLS/aapt2" compile --dir android/res -o "$build/resources.zip"
variant_args=()
if [[ "$mode" == '--preview' || "$mode" == '--terrain' ]]; then
    "$ANDROID_BUILD_TOOLS/aapt2" compile --dir "android/${mode#--}/res" -o "$build/preview-resources.zip"
    variant_args=(--rename-manifest-package "$application_id" -R "$build/preview-resources.zip")
fi
"$ANDROID_BUILD_TOOLS/aapt2" link -I "$ANDROID_PLATFORM_JAR" --manifest android/AndroidManifest.xml \
    -A dist/web -o "$build/base.apk" "$build/resources.zip" "${variant_args[@]}"
zip -q -j "$build/base.apk" "$build/dex/classes.dex"
"$ANDROID_BUILD_TOOLS/zipalign" -P 16 -f 4 "$build/base.apk" "$build/aligned.apk"
if [[ "$mode" == '--check' ]]; then
    "$ANDROID_BUILD_TOOLS/aapt2" dump badging "$build/aligned.apk" > "$build/badging.txt"
    node - "$build/badging.txt" <<'NODE'
const fs = require('node:fs');
const line = fs.readFileSync(process.argv[2], 'utf8').split('\n').find(value => value.startsWith('package:')) || '';
if (!/name='ma\.pointage\.pro\.q'/.test(line) || !/versionCode='[1-9]\d*'/.test(line)) {
    throw new Error('Unexpected unsigned APK identity/version. Required application ID: ma.pointage.pro.q.');
}
NODE
    printf '%s\n' 'Android compilation and packaging verified. The temporary unsigned verification APK is deleted; no installable release was created.'
    exit 0
fi
sign_args=(--ks "$POINTAGE_KEYSTORE" --ks-key-alias "$POINTAGE_KEY_ALIAS" --ks-pass env:POINTAGE_KEYSTORE_PASSWORD)
if [[ -n "${POINTAGE_KEY_PASSWORD:-}" ]]; then
    export POINTAGE_KEY_PASSWORD
    sign_args+=(--key-pass env:POINTAGE_KEY_PASSWORD)
fi
"$ANDROID_BUILD_TOOLS/apksigner" sign "${sign_args[@]}" --out "$build/Pointage-Pro.apk" "$build/aligned.apk"
fingerprint="$(certificate_fingerprint "$build/Pointage-Pro.apk")" || fail 'The new APK signature could not be verified.'
if [[ -n "$expected_fingerprint" && "$fingerprint" != "$expected_fingerprint" ]]; then
    fail 'Signing certificate mismatch. The APK cannot update the existing app; no release artifact was replaced.'
fi
"$ANDROID_BUILD_TOOLS/aapt2" dump badging "$build/Pointage-Pro.apk" > "$build/badging.txt"
if [[ -n "${POINTAGE_PREVIOUS_APK:-}" ]]; then
    "$ANDROID_BUILD_TOOLS/aapt2" dump badging "$POINTAGE_PREVIOUS_APK" > "$build/previous-badging.txt"
fi

# Validate the built artifact itself and record what was signed, before replacing
# any earlier successful output. Each channel has a fixed application ID.
node - "$build" "$fingerprint" "$expected_fingerprint" "${POINTAGE_PREVIOUS_APK:-}" "$application_id" "$apk_name" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const [build, certificateSha256, expectedCertificateSha256, previousApk, applicationId, apkName] = process.argv.slice(2);
function packageInfo(filename) {
    const line = fs.readFileSync(filename, 'utf8').split('\n').find(value => value.startsWith('package:')) || '';
    const get = key => new RegExp(`${key}='([^']*)'`).exec(line)?.[1];
    const info = { applicationId: get('name'), versionCode: Number(get('versionCode')), versionName: get('versionName') };
    if (info.applicationId !== applicationId || !Number.isSafeInteger(info.versionCode) || info.versionCode < 1 || !info.versionName) {
        throw new Error('Unexpected APK identity/version. Required application ID: ' + applicationId);
    }
    return info;
}
const info = packageInfo(path.join(build, 'badging.txt'));
let previous = null;
const sha256 = filename => crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
if (previousApk) {
    previous = { ...packageInfo(path.join(build, 'previous-badging.txt')), sha256: sha256(previousApk) };
    if (info.versionCode <= previous.versionCode) throw new Error('The update versionCode must be greater than the previous APK versionCode.');
}
let sourceCommit = null;
let sourceDirty = null;
try {
    sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    sourceDirty = Boolean(execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim());
} catch {}
const apkSha256 = sha256(path.join(build, 'Pointage-Pro.apk'));
const metadata = {
    schemaVersion: 1, builtAt: new Date().toISOString(), ...info, sourceCommit, sourceDirty,
    assetOrigin: 'https://appassets.androidplatform.net/assets/', apkSha256, certificateSha256,
    certificateMatchedExpected: Boolean(expectedCertificateSha256), previousRelease: previous
};
fs.writeFileSync(path.join(build, 'build-info.json'), JSON.stringify(metadata, null, 2) + '\n');
fs.writeFileSync(path.join(build, 'Pointage-Pro.apk.sha256'), apkSha256 + '  ' + apkName + '\n');
NODE

mv "$build/Pointage-Pro.apk" "$output_dir/$apk_name"
mv "$build/Pointage-Pro.apk.sha256" "$output_dir/$apk_name.sha256"
mv "$build/build-info.json" "$output_dir/build-info.json"
printf 'Signed APK: %s/%s\nCertificate SHA-256: %s\n' "$output_dir" "$apk_name" "$fingerprint"
