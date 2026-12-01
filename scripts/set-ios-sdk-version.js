#!/usr/bin/env node
/**
 * Set the native ShieldFraud iOS SDK version used by flutter_shieldfraud.
 * From iOS SDK 2.3.0, ShieldFraud ships through Swift Package Manager only.
 *
 *   node scripts/set-ios-sdk-version.js 2.3.0
 *
 * Reads the shieldfraud-spm release at that tag (binary URL and SHA-256
 * checksum) and updates every place the SDK is pinned, so they cannot drift:
 *   - ios/flutter_shieldfraud/Package.swift  shieldFraudVersion (SwiftPM apps)
 *   - ios/shield_sdk.rb                      version, binary URL and checksum (CocoaPods apps)
 *   - shield-config.json                     iosVersion (used by scripts/update-and-run.js)
 *
 * When the SDK version changes, the plugin version is bumped by the same level
 * (SDK 2.2.0 -> 2.3.0 bumps the plugin 2.6.0 -> 2.7.0; a patch SDK release
 * bumps the plugin patch) in pubspec.yaml, the podspec, android/build.gradle
 * and lib/generated/plugin_version_info.dart. Re-running with the same SDK
 * version bumps nothing. Add the CHANGELOG.md entry by hand. Android SDK
 * changes bump the plugin the same way (bumpPluginVersion, used by
 * scripts/update-and-run.js); when both change in one run the plugin is bumped
 * once, by the larger level.
 *
 * A version lower than the current pin is refused, so an SDK rollback cannot
 * bump the plugin by accident. Pass --allow-downgrade to do it on purpose.
 *
 * Before anything is written, the script checks that the release is complete:
 * the version is tagged in shieldfraud-spm, the tag's Package.swift can be
 * parsed, and the binary it points to downloads and matches its SHA-256
 * checksum. A tag pushed before the binary is uploaded is rejected.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const SPM_REPO = 'shield-ai-technology/shieldfraud-spm';
const SPM_URL = `https://github.com/${SPM_REPO}.git`;

const FILES = {
  packageSwift: path.join(ROOT, 'ios', 'flutter_shieldfraud', 'Package.swift'),
  rubyHelper: path.join(ROOT, 'ios', 'shield_sdk.rb'),
  config: path.join(ROOT, 'shield-config.json'),
  pubspec: path.join(ROOT, 'pubspec.yaml'),
  podspec: path.join(ROOT, 'ios', 'flutter_shieldfraud.podspec'),
  gradle: path.join(ROOT, 'android', 'build.gradle'),
  versionInfo: path.join(ROOT, 'lib', 'generated', 'plugin_version_info.dart'),
};

// Patterns for the pinned SDK values. Each must match exactly once.
const SDK_PINS = {
  packageSwift: /(let shieldFraudVersion: Version = ")([^"]+)(")/,
  rubyVersion: /(\bVERSION = ')([^']+)(')/,
  rubyUrl: /(\bURL = ')([^']+)(')/,
  rubyChecksum: /(\bCHECKSUM = ')([^']+)(')/,
};

// Patterns for the plugin's own version. The pubspec pattern keeps an optional
// `+build` suffix and never matches across lines.
const PLUGIN_VERSION_PINS = {
  pubspec: /^(version:[ \t]*)(\d+\.\d+\.\d+)((?:\+[0-9A-Za-z.-]+)?[ \t]*)$/m,
  podspec: /(s\.version\s*=\s*')(\d+\.\d+\.\d+)(')/,
  gradle: /^(version\s+')(\d+\.\d+\.\d+)(')/m,
  // lib/generate_version.dart copies the full pubspec version, `+build` included.
  versionInfo: /(pluginVersion = ')(\d+\.\d+\.\d+)((?:\+[0-9A-Za-z.-]+)?')/,
};

// Throws unless `version` is an existing tag in the shieldfraud-spm repository.
const assertSpmTagExists = (version, { run = execFileSync } = {}) => {
  let output;
  try {
    output = run('git', ['ls-remote', '--tags', SPM_URL, `refs/tags/${version}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 30000,
    });
  } catch (error) {
    throw new Error(
      `Could not check tags in ${SPM_URL} (${String(error.message).trim()}). Check network/GitHub access.`
    );
  }
  if (!String(output).trim()) {
    throw new Error(
      `ShieldFraud ${version} is not tagged in ${SPM_URL}. Publish the SPM release first, or check the version number.`
    );
  }
};

const fetchManifest = async (version, { fetchImpl = globalThis.fetch } = {}) => {
  const url = `https://raw.githubusercontent.com/${SPM_REPO}/${version}/Package.swift`;
  const response = await fetchImpl(url);
  if (!response.ok) {
    throw new Error(`Could not read ${url} (HTTP ${response.status}).`);
  }
  return response.text();
};

/**
 * Downloads the release binary and checks it against the manifest's checksum,
 * so a tag whose binary is missing or different is never pinned.
 */
const verifyBinary = async (url, checksum, version, { fetchImpl = globalThis.fetch } = {}) => {
  let response;
  try {
    response = await fetchImpl(url);
  } catch (error) {
    throw new Error(`Could not download the ShieldFraud ${version} binary ${url} (${error.message}).`);
  }
  if (!response.ok) {
    throw new Error(
      `ShieldFraud ${version} is tagged, but its binary ${url} is not available (HTTP ${response.status}). ` +
        'Upload the release zip before updating the plugin.'
    );
  }
  const actual = crypto.createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
  if (actual !== checksum) {
    throw new Error(
      `ShieldFraud ${version} binary ${url} does not match the checksum in the tag's Package.swift ` +
        `(expected ${checksum}, got ${actual}).`
    );
  }
};

/**
 * Extracts the binary URL and checksum from a shieldfraud-spm Package.swift.
 * Supports a literal URL or one interpolating a `let <name> = "..."` constant,
 * e.g. url: "https://.../shield-ios-swift-\(version).zip".
 */
const parseSpmManifest = (manifest) => {
  const constants = {};
  for (const m of manifest.matchAll(/^\s*let\s+(\w+)\s*=\s*"([^"]*)"/gm)) {
    constants[m[1]] = m[2];
  }
  const target = manifest.match(/\.binaryTarget\(([\s\S]*?)\)\s*[,\]]/);
  if (!target) throw new Error('No binaryTarget found in the shieldfraud-spm manifest.');

  const resolve = (expr) => {
    const literal = expr.match(/^"([^"]*)"$/);
    if (literal) {
      return literal[1].replace(/\\\((\w+)\)/g, (_, name) => {
        if (!(name in constants)) throw new Error(`Unknown constant "${name}" in the shieldfraud-spm manifest.`);
        return constants[name];
      });
    }
    if (expr in constants) return constants[expr];
    throw new Error(`Cannot resolve "${expr}" in the shieldfraud-spm manifest.`);
  };

  const urlExpr = target[1].match(/url:\s*("[^"]*"|\w+)/);
  const checksumExpr = target[1].match(/checksum:\s*("[^"]*"|\w+)/);
  if (!urlExpr || !checksumExpr) {
    throw new Error('The shieldfraud-spm binaryTarget has no url/checksum (expected a remote binary).');
  }
  const url = resolve(urlExpr[1]);
  const checksum = resolve(checksumExpr[1]);
  if (!/^https:\/\//.test(url)) throw new Error(`Unexpected binary URL "${url}".`);
  if (!/^[0-9a-f]{64}$/.test(checksum)) throw new Error(`Unexpected checksum "${checksum}".`);
  return { url, checksum };
};

// Negative when `a` is lower than `b`, 0 when equal, positive when higher.
const compareVersions = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

// 'major' | 'minor' | 'patch': the highest semver part that differs.
const bumpLevel = (from, to) => {
  const [a, b] = [from, to].map((v) => v.split('.').map(Number));
  if (a[0] !== b[0]) return 'major';
  if (a[1] !== b[1]) return 'minor';
  return 'patch';
};

const bumpVersion = (version, level) => {
  const [major, minor, patch] = version.split('.').map(Number);
  if (level === 'major') return `${major + 1}.0.0`;
  if (level === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
};

const readPin = (content, pattern, label) => {
  const match = content.match(pattern);
  if (!match) throw new Error(`Could not find ${label}.`);
  return match[2];
};

const replacePin = (content, pattern, value, label) => {
  readPin(content, pattern, label);
  return content.replace(pattern, (_, pre, _old, post) => `${pre}${value}${post}`);
};

// Reads the plugin version from pubspec.yaml and checks that every other file
// that pins it can be updated. Returns { previous, contents: Map<file, content> }.
const readPluginVersion = (files, read = (file) => fs.readFileSync(file, 'utf8')) => {
  const contents = new Map();
  let previous;
  for (const key of Object.keys(PLUGIN_VERSION_PINS)) {
    if (key !== 'pubspec' && !fs.existsSync(files[key])) continue;
    const content = read(files[key]);
    const value = readPin(content, PLUGIN_VERSION_PINS[key], `plugin version in ${path.basename(files[key])}`);
    if (key === 'pubspec') previous = value;
    contents.set(key, content);
  }
  return { previous, contents };
};

// Plugin version after a native SDK change of `level`, counted from `base`
// (default: the current version). When it is not higher than the current version
// the plugin is left alone, so an Android and an iOS SDK change in the same run
// bump the plugin once, by the larger level.
const nextPluginVersion = (previous, level, base = previous) => {
  const next = bumpVersion(base, level);
  return compareVersions(next, previous) > 0 ? next : previous;
};

const pluginVersionWrites = (files, contents, plugin) =>
  [...contents].map(([key, content]) => [
    files[key],
    replacePin(content, PLUGIN_VERSION_PINS[key], plugin, `plugin version in ${path.basename(files[key])}`),
  ]);

/**
 * Bumps the plugin version for a native SDK change from `fromSdk` to `toSdk`
 * (used for Android SDK changes; iOS changes go through setIosSdkVersion).
 * Nothing changes unless both are X.Y.Z and `toSdk` is higher. Returns
 * { previousPlugin, plugin, written }.
 */
const bumpPluginVersion = (fromSdk, toSdk, { files = FILES, base } = {}) => {
  const { previous, contents } = readPluginVersion(files);
  const unchanged = { previousPlugin: previous, plugin: previous, written: [] };
  if (![fromSdk, toSdk].every((v) => VERSION_PATTERN.test(v || ''))) return unchanged;
  if (compareVersions(toSdk, fromSdk) <= 0) return unchanged;
  const plugin = nextPluginVersion(previous, bumpLevel(fromSdk, toSdk), base);
  if (plugin === previous) return unchanged;
  const written = [];
  for (const [file, content] of pluginVersionWrites(files, contents, plugin)) {
    if (content !== fs.readFileSync(file, 'utf8')) {
      fs.writeFileSync(file, content);
      written.push(file);
    }
  }
  return { previousPlugin: previous, plugin, written };
};

/**
 * Updates all pins to `version`. Network access is injectable for tests.
 * When every SDK pin already names `version`, nothing is fetched or written,
 * so re-running offline is safe. Returns
 * { previousSdk, sdk, url, checksum, previousPlugin, plugin, written }.
 */
const setIosSdkVersion = async (
  version,
  {
    files = FILES,
    run = execFileSync,
    fetchImpl = globalThis.fetch,
    log = console.log,
    allowDowngrade = false,
    pluginBase,
  } = {}
) => {
  if (!VERSION_PATTERN.test(version || '')) {
    throw new Error(`Invalid version "${version}". Expected X.Y.Z, e.g. 2.3.0.`);
  }

  // Read and validate every local pin before any network access or write.
  const read = (file) => fs.readFileSync(file, 'utf8');
  const packageSwift = read(files.packageSwift);
  const ruby = read(files.rubyHelper);
  const config = JSON.parse(read(files.config));
  const previousSdk = readPin(ruby, SDK_PINS.rubyVersion, 'VERSION in shield_sdk.rb');
  const swiftSdk = readPin(packageSwift, SDK_PINS.packageSwift, 'shieldFraudVersion in Package.swift');
  const currentUrl = readPin(ruby, SDK_PINS.rubyUrl, 'URL in shield_sdk.rb');
  const currentChecksum = readPin(ruby, SDK_PINS.rubyChecksum, 'CHECKSUM in shield_sdk.rb');
  const { previous: previousPlugin, contents: pluginContents } = readPluginVersion(files, read);

  if (!allowDowngrade && compareVersions(version, previousSdk) < 0) {
    throw new Error(
      `${version} is lower than the current iOS SDK version ${previousSdk}. ` +
        'Pass --allow-downgrade to downgrade on purpose.'
    );
  }

  if (previousSdk === version && swiftSdk === version && config.iosVersion === version) {
    log(` ShieldFraud iOS SDK already ${version}; nothing to change.`);
    return {
      previousSdk, sdk: version, url: currentUrl, checksum: currentChecksum,
      previousPlugin, plugin: previousPlugin, written: [],
    };
  }

  assertSpmTagExists(version, { run });
  const { url, checksum } = parseSpmManifest(await fetchManifest(version, { fetchImpl }));
  log(` Verifying ShieldFraud ${version} binary ${url}...`);
  await verifyBinary(url, checksum, version, { fetchImpl });

  const writes = new Map();
  writes.set(files.packageSwift, replacePin(packageSwift, SDK_PINS.packageSwift, version, 'shieldFraudVersion'));
  let updatedRuby = replacePin(ruby, SDK_PINS.rubyVersion, version, 'VERSION');
  updatedRuby = replacePin(updatedRuby, SDK_PINS.rubyUrl, url, 'URL');
  updatedRuby = replacePin(updatedRuby, SDK_PINS.rubyChecksum, checksum, 'CHECKSUM');
  writes.set(files.rubyHelper, updatedRuby);
  if (config.iosVersion !== version) {
    writes.set(files.config, `${JSON.stringify({ ...config, iosVersion: version }, null, 2)}\n`);
  }

  let plugin = previousPlugin;
  if (previousSdk !== version) {
    plugin = nextPluginVersion(previousPlugin, bumpLevel(previousSdk, version), pluginBase);
    if (plugin !== previousPlugin) {
      for (const [file, content] of pluginVersionWrites(files, pluginContents, plugin)) writes.set(file, content);
    }
  }

  // Write only files whose content actually changes.
  const written = [];
  for (const [file, content] of writes) {
    if (content !== read(file)) {
      fs.writeFileSync(file, content);
      written.push(file);
    }
  }

  log(previousSdk === version ? ` ShieldFraud iOS SDK pins aligned to ${version}` : ` ShieldFraud iOS SDK ${previousSdk} -> ${version}`);
  log(` Binary ${url} (sha256 ${checksum})`);
  if (plugin !== previousPlugin) {
    log(` Plugin version ${previousPlugin} -> ${plugin}. Add a CHANGELOG.md entry.`);
  } else {
    log(' Plugin version unchanged.');
  }
  return { previousSdk, sdk: version, url, checksum, previousPlugin, plugin, written };
};

module.exports = {
  FILES,
  SDK_PINS,
  PLUGIN_VERSION_PINS,
  assertSpmTagExists,
  fetchManifest,
  verifyBinary,
  parseSpmManifest,
  SPM_URL,
  compareVersions,
  bumpLevel,
  bumpVersion,
  bumpPluginVersion,
  readPluginVersion,
  setIosSdkVersion,
};

if (require.main === module) {
  const args = process.argv.slice(2);
  const version = args.find((arg) => !arg.startsWith('--'));
  setIosSdkVersion(version, { allowDowngrade: args.includes('--allow-downgrade') })
    .then(({ written }) => {
      if (written.length === 0) return;
      console.log(
        '\nNext: add the CHANGELOG.md entry, then run `node scripts/update-and-run.js --platform=ios` ' +
          '(fresh pod install, build and run of the example).'
      );
    })
    .catch((error) => {
      console.error(`[set-ios-sdk-version] ${error.message}`);
      console.error('Usage: node scripts/set-ios-sdk-version.js <X.Y.Z> [--allow-downgrade]');
      process.exit(1);
    });
}
