# Flutter Shield Fraud Plugin

Flutter Plugin for Shield Fraud (www.shield.com)

Flutter Shield Fraud Plugin helps developers to assess malicious activities performed on mobile devices and return risk intelligence based on user's behaviour. It collects device's fingerprint, social metrics and network information. 


## iOS: ShieldFraud through Swift Package Manager

From native iOS SDK **2.3.0**, ShieldFraud is published through **Swift Package
Manager only**; no new versions go to CocoaPods trunk. The SDK comes from
[`shieldfraud-spm`](https://github.com/shield-ai-technology/shieldfraud-spm) with
an exact version requirement. The plugin has its own version; see
`CHANGELOG.md` for the native SDK version each release uses.

The plugin supports both of Flutter's iOS dependency managers, and **apps need no
Podfile, Xcode project or code changes**:

| App setup | How ShieldFraud is resolved |
|---|---|
| Flutter's Swift Package Manager integration (the default from Flutter 3.44; Flutter 3.41+ required) | `ios/flutter_shieldfraud/Package.swift` depends on the `ShieldFraud` product of `shieldfraud-spm`. |
| CocoaPods (SwiftPM disabled, or Flutter older than 3.41) | `pod install` downloads the same binary that the `shieldfraud-spm` release points to, verifies its SHA-256 checksum against that release, and vendors `ShieldFraud.xcframework` in the plugin pod. |

SHIELD's native SDK and the plugin declare **iOS 12.0** as their minimum.

### Swift Package Manager

Flutter 3.44 and later use SwiftPM by default. On Flutter 3.41-3.43, enable it with:

```sh
flutter config --enable-swift-package-manager
```

Then run the app as usual. Flutter adds this plugin's package to the app's
generated Swift package, and Xcode resolves ShieldFraud. Resolve packages up front
on CI if needed:

```sh
xcodebuild -resolvePackageDependencies -workspace ios/Runner.xcworkspace -scheme Runner
```

The plugin's `Package.swift` depends on the `FlutterFramework` package that
Flutter 3.41+ provides. On older Flutter versions with SwiftPM enabled, package
resolution fails; disable SwiftPM so the app uses CocoaPods:

```sh
flutter config --no-enable-swift-package-manager
```

### CocoaPods

Run `flutter pub get` and build as usual (or `pod install` in `ios/`). The first
`pod install` after upgrading prints
`[flutter_shieldfraud] Downloading ShieldFraud <version>` and removes the old
`ShieldFraud` pod from `Podfile.lock`. The binary is cached per SDK version in the
plugin's `ios/Frameworks/<version>` directory and reused. A cache that is incomplete
(for example partly deleted) is downloaded again; other cached versions are left
alone, so apps sharing the plugin directory are unaffected by an SDK change.

`pod install` needs HTTPS access to `s3.amazonaws.com`. For offline or restricted
CI, download the release zip named in `ios/shield_sdk.rb` and point
`SHIELD_FRAUD_XCFRAMEWORK_ZIP` at it; its checksum is still verified:

```sh
SHIELD_FRAUD_XCFRAMEWORK_ZIP=/path/to/shield-ios-swift-2-2-0.zip pod install
```

### Upgrading from 2.6.0 and earlier

- Remove any `pod 'ShieldFraud'` line and any ShieldFraud framework or Swift package
  added to the app by hand. Otherwise the app ends up with two copies of the SDK.
- The iOS plugin class is now the Swift `SwiftPluginShieldfraudPlugin`; the
  Objective-C `PluginShieldfraudPlugin` wrapper was removed, because SwiftPM targets
  cannot mix Objective-C and Swift. Flutter's generated plugin registrant picks this
  up automatically. Only native code that referenced `PluginShieldfraudPlugin`
  directly needs to change.

### Troubleshooting

- **`Could not download ShieldFraud ...` during `pod install`:** check network
  access to `s3.amazonaws.com`, or use `SHIELD_FRAUD_XCFRAMEWORK_ZIP`.
- **`... is not writable` during `pod install`:** the plugin directory (usually
  in the pub cache) is read-only, so the SDK cannot be cached there. Make it
  writable for the first `pod install` after an SDK change, or use SwiftPM.
- **`checksum mismatch`:** the download was corrupted or altered and was not used.
  Retry; if it persists, contact SHIELD support.
- **`the package at '.../FlutterFramework' cannot be accessed`:** the app uses
  SwiftPM on a Flutter version older than 3.41. Upgrade Flutter or disable SwiftPM
  (see above).
- **Duplicate symbols or frameworks:** remove manually added ShieldFraud pods,
  packages or frameworks.
- **Stale build errors after upgrading:** run `flutter clean`, then build again.

### Maintainers: changing the iOS SDK version

```sh
node scripts/set-ios-sdk-version.js 2.3.0
```

Before changing anything, the script checks that the release is complete: the
version must be tagged in `shieldfraud-spm`, the tag's `Package.swift` must be
readable, and the binary it points to must download and match its SHA-256 checksum.
Otherwise it stops with an error such as
`ShieldFraud 2.3.0 is not tagged in ...` or
`ShieldFraud 2.3.0 is tagged, but its binary ... is not available`, and writes
nothing. It then updates `ios/flutter_shieldfraud/Package.swift`,
`ios/shield_sdk.rb` and `shield-config.json`. It bumps the plugin version by the same
level as the SDK change (SDK 2.2.0 → 2.3.0 bumps the plugin 2.6.0 → 2.7.0) in
`pubspec.yaml`, the podspec, `android/build.gradle` and
`lib/generated/plugin_version_info.dart` (a `+build` suffix is kept). Add the
`CHANGELOG.md` entry by hand. When every pin already names the requested version it
changes nothing and needs no network. `scripts/update-and-run.js` uses the same
script for `iosVersion` and stages only the files it changed. Run the script
tests with:

```sh
node --test scripts/__tests__/set-ios-sdk-version.test.js scripts/__tests__/update-and-run.test.js
ruby scripts/__tests__/shield_sdk_test.rb
```
