### 3.0.0

- Bump native iOS version to 2.3.0
- Bump native Android version to 2.10.1
- iOS: resolve the native ShieldFraud SDK through Swift Package Manager. From iOS SDK 2.3.0, ShieldFraud is no longer published to CocoaPods.
  - Adds `ios/flutter_shieldfraud/Package.swift` for Flutter's Swift Package Manager integration (Flutter 3.41+).
  - CocoaPods apps keep working without Podfile changes: the podspec vendors the checksum-verified binary from the `shieldfraud-spm` release instead of depending on the `ShieldFraud` pod.
  - The iOS plugin class is now `SwiftPluginShieldfraudPlugin`; the Objective-C `PluginShieldfraudPlugin` wrapper was removed.
  - Adds `scripts/set-ios-sdk-version.js` to update the iOS SDK version in all places it is pinned.

### 2.6.0

- Bump native iOS version to 2.2.0
- Bump native Android version to 2.9.1

### 2.5.0

- Bump native iOS version to 2.1.0
- Bump native Android version to 2.8.0

### 2.4.1

- Bump native Android version to 2.7.0

### 2.4.0

- Bump native iOS version to 2.0.0

### 2.3.1

- Bump native iOS version to 1.5.59
- Bump native Android version to 2.6.1

### 2.3.0

- Bump native iOS version to 1.5.58
- Bump native Android version to 2.6.0
- Support to send user Id together with Fingerprint call
- Bug Fixes

### 2.2.1

- Bug Fixes

### 2.2.0

- Bump native iOS version to 1.5.57
- Bump native Android version to 2.5.0
- Bug Fixes

### 2.1.1

- Bug Fixes

### 2.1.0

- Bug Fixes

### 2.0.0

- Added support for flutter 3.x and Dart 3.x

### 1.0.15

- Added support for Staging environment.

### 1.0.14

- Minor bug fixes and changes for iOS and Android
- Added support for AGP v8.x

### 1.0.13

- Fixed Flutter sdk referencing removed variable

### 1.0.12

- Implemented BlockedDialog for iOS & Android

### 1.0.11

- Minor Bug Fix for iOS
- Bump native iOS version to 1.5.29

### 1.0.10

- Minor Bug Fix for iOS
- Bump native iOS version to 1.5.28

### 1.0.9

- Bump native Android and iOS versions to 1.6.+ and 1.5.25

### 1.0.8

- Fix crash for android plugin with getDeviceResult 
- Bump native Android and iOS versions to 1.5.35 and 1.5.22

### 1.0.7

- Bump native Android and iOS versions to 1.5.34 and 1.5.21

### 1.0.6

- Bump native Android and iOS versions to 1.5.29 and 1.5.16

## 1.0.5

- Fix android plugin not working with FlutterFragmentActivity

## 1.0.4

- Update the android native sdk to 1.5.26 and ios native sdk to 1.5.14

## 1.0.3

- Handle fatal error if session ID is accessed before sdk is initialized
- Expose a variable to check whether sdk is already initialized or not

## 1.0.2

- Fix a discrepancy between flutter and native sdks for setting Environment

## 1.0.1

- Add a method to manually send device signature

## 1.0.0

- Initial release
