/**
 * Unit tests for scripts/set-ios-sdk-version.js, plus a check that the
 * repository's own iOS SDK pins agree with each other.
 */
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

const {
  FILES,
  SDK_PINS,
  PLUGIN_VERSION_PINS,
  assertSpmTagExists,
  parseSpmManifest,
  SPM_URL,
  compareVersions,
  bumpLevel,
  bumpVersion,
  bumpPluginVersion,
  setIosSdkVersion,
} = require('../set-ios-sdk-version');
const { calls, CHECKSUM_220, CHECKSUM_230, MANIFESTS, makeFixture, fakeRun, fakeFetch } = require('./fixtures/ios-sdk-fixture');

const quiet = { run: fakeRun, fetchImpl: fakeFetch, log: () => {} };

describe('set-ios-sdk-version', () => {
  let tmpDir;
  let files;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shield-ios-sdk-'));
    files = makeFixture(tmpDir);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  describe('parseSpmManifest', () => {
    it('resolves the interpolated binary URL and checksum constant', () => {
      assert.deepStrictEqual(parseSpmManifest(MANIFESTS['2.2.0']), {
        url: 'https://s3.amazonaws.com/cashshield-sdk/shield-ios-swift-2-2-0.zip',
        checksum: CHECKSUM_220,
      });
    });

    it('accepts literal url and checksum values', () => {
      const manifest = `.binaryTarget(
            name: "ShieldFraud",
            url: "https://example.com/sdk.zip",
            checksum: "${CHECKSUM_230}"
        )
    ]`;
      assert.deepStrictEqual(parseSpmManifest(manifest), {
        url: 'https://example.com/sdk.zip',
        checksum: CHECKSUM_230,
      });
    });

    it('rejects a manifest without a remote binary target', () => {
      assert.throws(() => parseSpmManifest('let package = Package(name: "x")'), /No binaryTarget/);
      assert.throws(
        () => parseSpmManifest('.binaryTarget(name: "ShieldFraud", path: "ShieldFraud.xcframework")\n]'),
        /no url\/checksum/
      );
    });

    it('rejects a malformed checksum', () => {
      const manifest = MANIFESTS['2.2.0'].replace(CHECKSUM_220, 'not-a-checksum');
      assert.throws(() => parseSpmManifest(manifest), /Unexpected checksum/);
    });
  });

  describe('version helpers', () => {
    it('compares versions numerically', () => {
      assert.ok(compareVersions('2.10.0', '2.9.0') > 0);
      assert.ok(compareVersions('2.2.0', '2.3.0') < 0);
      assert.strictEqual(compareVersions('2.2.0', '2.2.0'), 0);
    });

    it('bumps the plugin by the level of the SDK change', () => {
      assert.strictEqual(bumpLevel('2.2.0', '3.0.0'), 'major');
      assert.strictEqual(bumpLevel('2.2.0', '2.3.0'), 'minor');
      assert.strictEqual(bumpLevel('2.2.0', '2.2.1'), 'patch');
      assert.strictEqual(bumpVersion('2.6.0', 'major'), '3.0.0');
      assert.strictEqual(bumpVersion('2.6.3', 'minor'), '2.7.0');
      assert.strictEqual(bumpVersion('2.6.0', 'patch'), '2.6.1');
    });

    it('bumps the plugin for an Android SDK change by the same level', () => {
      const result = bumpPluginVersion('2.9.1', '2.10.0', { files });
      assert.deepStrictEqual([result.previousPlugin, result.plugin], ['2.6.0', '2.7.0']);
      for (const key of ['pubspec', 'podspec', 'gradle', 'versionInfo']) {
        assert.ok(fs.readFileSync(files[key], 'utf8').includes('2.7.0'), `${key} not bumped`);
      }
      assert.strictEqual(result.written.length, 4);
    });

    it('does not bump the plugin for an Android downgrade, same version or non X.Y.Z version', () => {
      for (const [from, to] of [['2.9.1', '2.9.0'], ['2.9.1', '2.9.1'], ['2.9.1', '3.0.0-alpha'], ['1.5.0-rc1', '1.6.0']]) {
        const result = bumpPluginVersion(from, to, { files });
        assert.strictEqual(result.plugin, '2.6.0', `${from} -> ${to}`);
        assert.deepStrictEqual(result.written, []);
      }
    });

    it('fails clearly when the SPM tag does not exist', () => {
      assert.throws(() => assertSpmTagExists('9.9.9', { run: fakeRun }), /not tagged/);
      assert.throws(
        () => assertSpmTagExists('2.3.0', { run: () => { throw new Error('offline'); } }),
        /Could not check tags/
      );
    });
  });

  describe('setIosSdkVersion', () => {
    it('updates every SDK pin and bumps the plugin version', async () => {
      const res = await setIosSdkVersion('2.3.0', { files, ...quiet });
      assert.strictEqual(res.written.length, 7);
      delete res.written;
      assert.deepStrictEqual(res, {
        previousSdk: '2.2.0',
        sdk: '2.3.0',
        url: 'https://s3.amazonaws.com/cashshield-sdk/shield-ios-swift-2-3-0.zip',
        checksum: CHECKSUM_230,
        previousPlugin: '2.6.0',
        plugin: '2.7.0',
      });

      const read = (f) => fs.readFileSync(f, 'utf8');
      assert.match(read(files.packageSwift), /shieldFraudVersion: Version = "2\.3\.0"/);
      assert.match(read(files.rubyHelper), /VERSION = '2\.3\.0'/);
      assert.match(read(files.rubyHelper), /ZIP_ENV = 'SHIELD_FRAUD_XCFRAMEWORK_ZIP'/);
      assert.match(read(files.rubyHelper), /shield-ios-swift-2-3-0\.zip/);
      assert.match(read(files.rubyHelper), new RegExp(`CHECKSUM = '${CHECKSUM_230}'`));
      assert.strictEqual(JSON.parse(read(files.config)).iosVersion, '2.3.0');
      assert.strictEqual(JSON.parse(read(files.config)).androidVersion, '2.9.1');
      assert.strictEqual(read(files.pubspec), 'name: flutter_shieldfraud\nversion: 2.7.0\n\nhomepage: https://shield.com\n');
      assert.match(read(files.podspec), /s\.version\s+= '2\.7\.0'/);
      assert.match(read(files.gradle), /^version '2\.7\.0'$/m);
      assert.match(read(files.versionInfo), /pluginVersion = '2\.7\.0'/);
    });

    it('does not bump the plugin again for the same SDK version', async () => {
      await setIosSdkVersion('2.3.0', { files, ...quiet });
      const res = await setIosSdkVersion('2.3.0', { files, ...quiet });
      assert.strictEqual(res.plugin, '2.7.0');
      assert.strictEqual(res.previousPlugin, '2.7.0');
      assert.deepStrictEqual(res.written, []);
    });

    it('needs no network when every pin already matches', async () => {
      const offline = {
        run: () => { throw new Error('offline'); },
        fetchImpl: async () => { throw new Error('offline'); },
        log: () => {},
      };
      const res = await setIosSdkVersion('2.2.0', { files, ...offline });
      assert.strictEqual(res.previousSdk, '2.2.0');
      assert.strictEqual(res.checksum, CHECKSUM_220);
      assert.deepStrictEqual(res.written, []);
    });

    it('repairs drifted pins for the same SDK version without bumping the plugin', async () => {
      fs.writeFileSync(files.packageSwift, 'let shieldFraudVersion: Version = "2.1.0"\n');
      const res = await setIosSdkVersion('2.2.0', { files, ...quiet });
      assert.deepStrictEqual(res.written, [files.packageSwift]);
      assert.strictEqual(res.plugin, '2.6.0');
    });

    it('keeps a pubspec build suffix when bumping', async () => {
      fs.writeFileSync(files.pubspec, 'name: flutter_shieldfraud\nversion: 2.6.0+12\n');
      await setIosSdkVersion('2.3.0', { files, ...quiet });
      assert.strictEqual(fs.readFileSync(files.pubspec, 'utf8'), 'name: flutter_shieldfraud\nversion: 2.7.0+12\n');
    });

    it('keeps a build suffix in plugin_version_info.dart when bumping', async () => {
      fs.writeFileSync(files.pubspec, 'name: flutter_shieldfraud\nversion: 2.6.0+12\n');
      fs.writeFileSync(files.versionInfo, "    static const String pluginVersion = '2.6.0+12';\n");
      const result = await setIosSdkVersion('2.3.0', { files, ...quiet });
      assert.strictEqual(result.plugin, '2.7.0');
      assert.strictEqual(fs.readFileSync(files.versionInfo, 'utf8'), "    static const String pluginVersion = '2.7.0+12';\n");
    });

    it('bumps the plugin once when another SDK change already bumped it from the same base', async () => {
      bumpPluginVersion('2.9.1', '2.9.2', { files, base: '2.6.0' }); // Android patch: 2.6.0 -> 2.6.1
      const result = await setIosSdkVersion('2.3.0', { files, ...quiet, pluginBase: '2.6.0' }); // iOS minor
      assert.strictEqual(result.plugin, '2.7.0');
      assert.match(fs.readFileSync(files.pubspec, 'utf8'), /^version: 2\.7\.0$/m);
    });

    it('does not bump the plugin again when the other SDK change was the larger one', async () => {
      bumpPluginVersion('2.9.1', '2.10.0', { files, base: '2.6.0' }); // Android minor: 2.6.0 -> 2.7.0
      const result = await setIosSdkVersion('2.3.0', { files, ...quiet, pluginBase: '2.6.0' }); // iOS minor too
      assert.strictEqual(result.plugin, '2.7.0');
      assert.match(fs.readFileSync(files.gradle, 'utf8'), /^version '2\.7\.0'$/m);
    });

    it('rejects a tag whose binary is not uploaded yet, writing nothing', async () => {
      const before = Object.values(files).map((f) => fs.readFileSync(f, 'utf8'));
      const missing = async (url) => (url.endsWith('.zip') ? { ok: false, status: 403 } : fakeFetch(url));
      await assert.rejects(
        setIosSdkVersion('2.3.0', { files, run: fakeRun, fetchImpl: missing, log: () => {} }),
        /is tagged, but its binary .* is not available \(HTTP 403\)/
      );
      assert.deepStrictEqual(Object.values(files).map((f) => fs.readFileSync(f, 'utf8')), before);
    });

    it('rejects a binary that does not match the tag checksum, writing nothing', async () => {
      const before = Object.values(files).map((f) => fs.readFileSync(f, 'utf8'));
      const tampered = async (url) => {
        if (!url.endsWith('.zip')) return fakeFetch(url);
        const body = Buffer.from('tampered');
        return { ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) };
      };
      await assert.rejects(
        setIosSdkVersion('2.3.0', { files, run: fakeRun, fetchImpl: tampered, log: () => {} }),
        /does not match the checksum/
      );
      assert.deepStrictEqual(Object.values(files).map((f) => fs.readFileSync(f, 'utf8')), before);
    });

    it('rejects a tag whose Package.swift cannot be read', async () => {
      const noManifest = async (url) => (url.endsWith('Package.swift') ? { ok: false, status: 404 } : fakeFetch(url));
      await assert.rejects(
        setIosSdkVersion('2.3.0', { files, run: fakeRun, fetchImpl: noManifest, log: () => {} }),
        /Could not read .*Package\.swift \(HTTP 404\)/
      );
    });

    it('refuses an SDK downgrade before any network call and writes nothing', async () => {
      await setIosSdkVersion('2.3.0', { files, ...quiet });
      const before = Object.values(files).map((f) => fs.readFileSync(f, 'utf8'));
      const callsBefore = { ...calls };
      await assert.rejects(
        setIosSdkVersion('2.2.0', { files, ...quiet }),
        /2\.2\.0 is lower than the current iOS SDK version 2\.3\.0\. Pass --allow-downgrade/
      );
      assert.deepStrictEqual(Object.values(files).map((f) => fs.readFileSync(f, 'utf8')), before);
      assert.deepStrictEqual(calls, callsBefore);
    });

    it('downgrades the SDK when allowDowngrade is set', async () => {
      await setIosSdkVersion('2.3.0', { files, ...quiet });
      const res = await setIosSdkVersion('2.2.0', { files, ...quiet, allowDowngrade: true });
      assert.strictEqual(res.sdk, '2.2.0');
      assert.strictEqual(res.checksum, CHECKSUM_220);
      assert.match(fs.readFileSync(files.packageSwift, 'utf8'), /Version = "2\.2\.0"/);
    });

    it('writes nothing for an invalid or untagged version', async () => {
      const before = Object.values(files).map((f) => fs.readFileSync(f, 'utf8'));
      await assert.rejects(setIosSdkVersion('2.3', { files, ...quiet }), /Invalid version/);
      await assert.rejects(setIosSdkVersion('9.9.9', { files, ...quiet }), /not tagged/);
      const after = Object.values(files).map((f) => fs.readFileSync(f, 'utf8'));
      assert.deepStrictEqual(after, before);
    });

    it('writes nothing, and makes no network call, when a pin is missing', async () => {
      fs.writeFileSync(files.gradle, '// no version here\n');
      const ruby = fs.readFileSync(files.rubyHelper, 'utf8');
      const before = { ...calls };
      await assert.rejects(setIosSdkVersion('2.3.0', { files, ...quiet }), /plugin version in build\.gradle/);
      assert.strictEqual(fs.readFileSync(files.rubyHelper, 'utf8'), ruby);
      assert.deepStrictEqual(calls, before);
    });
  });

  describe('repository pins', () => {
    const read = (f) => fs.readFileSync(f, 'utf8');
    const pin = (file, pattern) => read(file).match(pattern)[2];

    it('pins the same iOS SDK version for SwiftPM, CocoaPods and the config', () => {
      const swift = pin(FILES.packageSwift, SDK_PINS.packageSwift);
      const ruby = pin(FILES.rubyHelper, SDK_PINS.rubyVersion);
      const config = JSON.parse(read(FILES.config)).iosVersion;
      assert.strictEqual(swift, ruby, 'Package.swift and ios/shield_sdk.rb disagree');
      assert.strictEqual(ruby, config, 'ios/shield_sdk.rb and shield-config.json disagree');

      const url = pin(FILES.rubyHelper, SDK_PINS.rubyUrl);
      assert.ok(url.endsWith(`shield-ios-swift-${ruby.replace(/\./g, '-')}.zip`), `URL ${url} is not for ${ruby}`);
      assert.match(pin(FILES.rubyHelper, SDK_PINS.rubyChecksum), /^[0-9a-f]{64}$/);
    });

    it('resolves ShieldFraud through SPM only (no ShieldFraud CocoaPod)', () => {
      const podspec = read(FILES.podspec);
      assert.doesNotMatch(podspec, /s\.dependency\s+["']ShieldFraud["']/);
      assert.match(podspec, /s\.vendored_frameworks\s*=\s*ShieldFraudSDK\.xcframework/);
      const swift = read(FILES.packageSwift);
      assert.match(swift, /\.product\(name: "ShieldFraud", package: "shieldfraud-spm"\)/);
      assert.match(swift, /exact: shieldFraudVersion/);
    });

    it('checks the same repository that Package.swift depends on', () => {
      assert.ok(read(FILES.packageSwift).includes(`url: "${SPM_URL}"`), `Package.swift does not use ${SPM_URL}`);
    });

    it('uses one plugin version everywhere', () => {
      const versions = Object.entries(PLUGIN_VERSION_PINS).map(([key, pattern]) => [key, pin(FILES[key], pattern)]);
      const distinct = new Set(versions.map(([, v]) => v));
      assert.strictEqual(distinct.size, 1, `Plugin versions differ: ${JSON.stringify(versions)}`);
    });
  });
});
