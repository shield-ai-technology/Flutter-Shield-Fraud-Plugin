/**
 * Shared fixture for tests of scripts/set-ios-sdk-version.js: a minimal copy of
 * every file the setter touches, plus fake git/HTTP access to shieldfraud-spm.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Fake release binaries served by fakeFetch; checksums are their real SHA-256.
const BINARIES = {
  'https://s3.amazonaws.com/cashshield-sdk/shield-ios-swift-2-2-0.zip': Buffer.from('fake zip 2.2.0'),
  'https://s3.amazonaws.com/cashshield-sdk/shield-ios-swift-2-3-0.zip': Buffer.from('fake zip 2.3.0'),
};
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const CHECKSUM_220 = sha256(BINARIES['https://s3.amazonaws.com/cashshield-sdk/shield-ios-swift-2-2-0.zip']);
const CHECKSUM_230 = sha256(BINARIES['https://s3.amazonaws.com/cashshield-sdk/shield-ios-swift-2-3-0.zip']);

// Mirrors the layout of shieldfraud-spm's Package.swift at a release tag.
const spmManifest = (dashed, checksum) => `// swift-tools-version:5.5
import PackageDescription
let version = "${dashed}"
let shieldfraud_checksum = "${checksum}"

let package = Package(
    name: "shieldfraud-spm",
    platforms: [
        .iOS(.v12)
    ],
    products: [
        .library(
            name: "ShieldFraud",
            targets: ["ShieldFraud"]
        )
    ],
    targets: [
        .binaryTarget(
            name: "ShieldFraud",
            url: "https://s3.amazonaws.com/cashshield-sdk/shield-ios-swift-\\(version).zip",
            checksum: shieldfraud_checksum
        )
    ]
)
`;

const MANIFESTS = {
  '2.2.0': spmManifest('2-2-0', CHECKSUM_220),
  '2.3.0': spmManifest('2-3-0', CHECKSUM_230),
};

const calls = { run: 0, fetch: 0 };

const fakeRun = (cmd, args) => {
  calls.run += 1;
  const ref = args[args.length - 1];
  const version = ref.replace('refs/tags/', '');
  return MANIFESTS[version] ? `abc123\t${ref}\n` : '';
};

const fakeFetch = async (url) => {
  calls.fetch += 1;
  if (url.endsWith('.zip')) {
    const body = BINARIES[url];
    return {
      ok: Boolean(body),
      status: body ? 200 : 403,
      arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length),
    };
  }
  const version = url.split('/').slice(-2)[0];
  const body = MANIFESTS[version];
  return { ok: Boolean(body), status: body ? 200 : 404, text: async () => body };
};

const makeFixture = (dir) => {
  const files = {
    packageSwift: path.join(dir, 'Package.swift'),
    rubyHelper: path.join(dir, 'shield_sdk.rb'),
    config: path.join(dir, 'shield-config.json'),
    pubspec: path.join(dir, 'pubspec.yaml'),
    podspec: path.join(dir, 'flutter_shieldfraud.podspec'),
    gradle: path.join(dir, 'build.gradle'),
    versionInfo: path.join(dir, 'plugin_version_info.dart'),
  };
  fs.writeFileSync(files.packageSwift, 'let shieldFraudVersion: Version = "2.2.0"\n');
  fs.writeFileSync(
    files.rubyHelper,
    'module ShieldFraudSDK\n' +
      "  VERSION = '2.2.0'.freeze\n" +
      "  URL = 'https://s3.amazonaws.com/cashshield-sdk/shield-ios-swift-2-2-0.zip'.freeze\n" +
      `  CHECKSUM = '${CHECKSUM_220}'.freeze\n` +
      "  ZIP_ENV = 'SHIELD_FRAUD_XCFRAMEWORK_ZIP'.freeze\n" +
      'end\n'
  );
  fs.writeFileSync(
    files.config,
    JSON.stringify({ androidVersion: '2.9.1', iosVersion: '2.2.0', platform: 'both' }, null, 2)
  );
  fs.writeFileSync(files.pubspec, 'name: flutter_shieldfraud\nversion: 2.6.0\n\nhomepage: https://shield.com\n');
  fs.writeFileSync(files.podspec, "  s.name = 'flutter_shieldfraud'\n  s.version          = '2.6.0'\n");
  fs.writeFileSync(files.gradle, "group 'com.shield'\nversion '2.6.0'\n");
  fs.writeFileSync(files.versionInfo, "    static const String pluginVersion = '2.6.0';\n");
  return files;
};

module.exports = { BINARIES, calls, CHECKSUM_220, CHECKSUM_230, MANIFESTS, spmManifest, fakeRun, fakeFetch, makeFixture };
