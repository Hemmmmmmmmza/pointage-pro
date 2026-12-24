'use strict';

// Exercise release guards using isolated fake SDK tools. This checks orchestration
// and refusal paths; build:android:check in CI compiles with the actual Android SDK.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const pinned = fs.readFileSync(path.join(root, 'android/release-signing.sha256'), 'utf8').trim();
const differentCertificate = 'f'.repeat(64);

const fakeTool = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const name = path.basename(process.argv[1]);
const args = process.argv.slice(2);
const value = flag => args[args.indexOf(flag) + 1];
const write = (filename, data) => { fs.mkdirSync(path.dirname(filename), { recursive: true }); fs.writeFileSync(filename, data); };
if (name === 'npm') { fs.mkdirSync('dist/web', { recursive: true }); }
else if (name === 'javac') { write(path.join(value('-d'), 'Example.class'), 'compiled class'); }
else if (name === 'd8') { write(path.join(value('--output'), 'classes.dex'), 'dex'); }
else if (name === 'aapt2') {
  if (args[0] === 'dump') {
    const previous = path.basename(args.at(-1)) === 'original.apk';
    const pkg = previous ? (process.env.TEST_PREVIOUS_PACKAGE || 'ma.pointage.pro.q') : (process.env.TEST_PACKAGE || 'ma.pointage.pro.q');
    const code = previous ? (process.env.TEST_PREVIOUS_VERSION || '1') : (process.env.TEST_VERSION || '2');
    console.log("package: name='" + pkg + "' versionCode='" + code + "' versionName='1.1.0'");
  } else write(value('-o'), 'packaged APK fixture');
}
else if (name === 'zipalign') fs.copyFileSync(args.at(-2), args.at(-1));
else if (name === 'apksigner') {
  if (args[0] === 'sign') {
    if (!args.includes('env:POINTAGE_KEYSTORE_PASSWORD') || args.includes(process.env.POINTAGE_KEYSTORE_PASSWORD)) process.exit(9);
    fs.copyFileSync(args.at(-1), value('--out'));
  } else if (args[0] === 'verify') {
    const previous = path.basename(args.at(-1)) === 'original.apk';
    if (process.env.TEST_INVALID_SIGNATURE === '1' && !previous) process.exit(1);
    const fingerprint = previous ? (process.env.TEST_PREVIOUS_CERT || process.env.TEST_PIN) : (process.env.TEST_CERT || process.env.TEST_PIN);
    console.log('Verifies\\nSigner #1 certificate SHA-256 digest: ' + fingerprint);
  }
}
`;

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pointage-build-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  for (const subdir of ['scripts', 'android', 'sdk', 'bin', 'dist/android']) fs.mkdirSync(path.join(directory, subdir), { recursive: true });
  fs.copyFileSync(path.join(root, 'scripts/build-android.sh'), path.join(directory, 'scripts/build-android.sh'));
  fs.writeFileSync(path.join(directory, 'android/release-signing.sha256'), pinned + '\n');
  fs.writeFileSync(path.join(directory, 'android/terrain-signing.sha256'), differentCertificate + '\n');
  const toolPath = path.join(directory, 'fake-tool.cjs');
  fs.writeFileSync(toolPath, fakeTool, { mode: 0o755 });
  for (const name of ['npm', 'javac', 'zip']) fs.symlinkSync(toolPath, path.join(directory, 'bin', name));
  for (const name of ['d8', 'aapt2', 'zipalign', 'apksigner']) fs.symlinkSync(toolPath, path.join(directory, 'sdk', name));
  fs.writeFileSync(path.join(directory, 'android.jar'), 'platform fixture');
  fs.writeFileSync(path.join(directory, 'existing-release.keystore'), 'test fixture, never a signing key');
  fs.writeFileSync(path.join(directory, 'original.apk'), 'original APK fixture');
  const output = path.join(directory, 'dist/android/Pointage-Pro.apk');
  fs.writeFileSync(output, 'existing successful output');
  const cleanEnvironment = { ...process.env };
  for (const key of Object.keys(cleanEnvironment)) if (key.startsWith('POINTAGE_') || key.startsWith('TEST_')) delete cleanEnvironment[key];
  const env = {
    ...cleanEnvironment, PATH: path.join(directory, 'bin') + path.delimiter + process.env.PATH,
    ANDROID_BUILD_TOOLS: path.join(directory, 'sdk'), ANDROID_PLATFORM_JAR: path.join(directory, 'android.jar'),
    POINTAGE_KEYSTORE: path.join(directory, 'existing-release.keystore'),
    POINTAGE_KEYSTORE_PASSWORD: 'synthetic-password-do-not-log', TEST_PIN: pinned
  };
  return {
    directory, output,
    run(extra = {}, args = []) {
      const result = spawnSync('bash', ['scripts/build-android.sh', ...args], { cwd: directory, env: { ...env, ...extra }, encoding: 'utf8' });
      assert.equal(result.error, undefined);
      assert.ok(![result.stdout, result.stderr].join('').includes(env.POINTAGE_KEYSTORE_PASSWORD), 'Signing passwords must not be logged');
      return result;
    },
    unchanged() { assert.equal(fs.readFileSync(output, 'utf8'), 'existing successful output'); }
  };
}

test('release guard pins the original certificate and emits artifact provenance', t => {
  assert.equal(pinned, '8a701e62ee4af5ef75c6d1378e3ccb3168a10b343c14eb42460177de491263d2');
  const f = fixture(t);
  const result = f.run({ POINTAGE_PREVIOUS_APK: path.join(f.directory, 'original.apk') });
  assert.equal(result.status, 0, result.stderr);
  const info = JSON.parse(fs.readFileSync(path.join(f.directory, 'dist/android/build-info.json'), 'utf8'));
  const digest = crypto.createHash('sha256').update(fs.readFileSync(f.output)).digest('hex');
  assert.equal(info.applicationId, 'ma.pointage.pro.q');
  assert.equal(info.certificateSha256, pinned);
  assert.equal(info.certificateMatchedExpected, true);
  assert.equal(info.versionCode, 2);
  assert.equal(info.previousRelease.versionCode, 1);
  assert.equal(info.apkSha256, digest);
  assert.equal(info.assetOrigin, 'https://appassets.androidplatform.net/assets/');
  assert.equal(fs.readFileSync(f.output + '.sha256', 'utf8'), digest + '  Pointage-Pro.apk\n');
});

test('a preview is only published under its independent Android identity', t => {
  const f = fixture(t);
  const previewDir = path.join(f.directory, 'dist/android/preview');
  const wrong = f.run({}, ['--preview']);
  assert.notEqual(wrong.status, 0);
  assert.equal(fs.existsSync(path.join(previewDir, 'Pointage-Apercu.apk')), false);
  const result = f.run({ TEST_PACKAGE: 'ma.pointage.pro.q.preview' }, ['--preview']);
  assert.equal(result.status, 0, result.stderr);
  const info = JSON.parse(fs.readFileSync(path.join(previewDir, 'build-info.json'), 'utf8'));
  assert.equal(info.applicationId, 'ma.pointage.pro.q.preview');
  assert.equal(fs.existsSync(path.join(previewDir, 'Pointage-Apercu.apk')), true);
  f.unchanged();
});

test('a different signing key cannot replace an existing APK', t => {
  const f = fixture(t);
  const result = f.run({ TEST_CERT: differentCertificate });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Signing certificate mismatch/);
  f.unchanged();
});

test('an environment override cannot bypass the pinned signing identity', t => {
  const f = fixture(t);
  const result = f.run({ TEST_CERT: differentCertificate, POINTAGE_EXPECTED_CERT_SHA256: differentCertificate });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /does not match the original pinned/);
  f.unchanged();
});

test('a previous APK from another signer is rejected before compiling', t => {
  const f = fixture(t);
  const result = f.run({ POINTAGE_PREVIOUS_APK: path.join(f.directory, 'original.apk'), TEST_PREVIOUS_CERT: differentCertificate });
  assert.notEqual(result.status, 0);
  assert.equal(fs.existsSync(path.join(f.directory, 'dist/web')), false);
  f.unchanged();
});

test('an invalid APK signature cannot replace an existing APK', t => {
  const f = fixture(t);
  const result = f.run({ TEST_INVALID_SIGNATURE: '1' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /signature could not be verified/);
  f.unchanged();
});

test('a different package identity cannot be published as this update', t => {
  const f = fixture(t);
  const result = f.run({ TEST_PACKAGE: 'ma.pointage.pro.other' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Unexpected APK identity/);
  f.unchanged();
});

test('an update must advance the previous APK versionCode', t => {
  const f = fixture(t);
  const result = f.run({ POINTAGE_PREVIOUS_APK: path.join(f.directory, 'original.apk'), TEST_PREVIOUS_VERSION: '2' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /versionCode must be greater/);
  f.unchanged();
});

test('CI compilation check needs no signing credentials and leaves no unsigned release', t => {
  const f = fixture(t);
  const result = f.run({ POINTAGE_KEYSTORE: '', POINTAGE_KEYSTORE_PASSWORD: '' }, ['--check']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /temporary unsigned verification APK is deleted/);
  f.unchanged();
  assert.deepEqual(fs.readdirSync(path.join(f.directory, 'dist/android')), ['Pointage-Pro.apk']);
});

test('native app keeps the release package and the existing localStorage origin', () => {
  const manifest = fs.readFileSync(path.join(root, 'android/AndroidManifest.xml'), 'utf8');
  const activity = fs.readFileSync(path.join(root, 'android/src/PointageActivity.java'), 'utf8');
  assert.match(manifest, /package="ma\.pointage\.pro\.q"/);
  assert.doesNotMatch(manifest, /android\.permission\.INTERNET/);
  assert.match(activity, /ASSET_HOST = "appassets\.androidplatform\.net"/);
  assert.match(activity, /ASSET_PREFIX = "\/assets\/"/);
  assert.match(activity, /setDomStorageEnabled\(true\)/);
  assert.match(activity, /web\.loadUrl\("https:\/\/" \+ ASSET_HOST \+ ASSET_PREFIX \+ "index\.html"\)/);
});

test('Terrain has its own application ID, signing pin and output without replacing the original release', t => {
  const f = fixture(t);
  const variant = { TEST_PACKAGE: 'ma.pointage.pro.terrain' };
  assert.notEqual(f.run(variant, ['--terrain']).status, 0);
  assert.notEqual(f.run({ TEST_CERT: differentCertificate }, ['--terrain']).status, 0);
  const result = f.run({ ...variant, TEST_CERT: differentCertificate }, ['--terrain']);
  assert.equal(result.status, 0, result.stderr);
  const info = JSON.parse(fs.readFileSync(path.join(f.directory, 'dist/android/terrain/build-info.json'), 'utf8'));
  assert.equal(info.applicationId, variant.TEST_PACKAGE);
  assert.equal(info.certificateSha256, differentCertificate);
  f.unchanged();
});
