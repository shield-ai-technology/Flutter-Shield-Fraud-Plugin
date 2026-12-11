// swift-tools-version: 5.9
// The swift-tools-version declares the minimum version of Swift required to build this package.

import PackageDescription

// Native ShieldFraud iOS SDK version. From 2.3.0 the SDK is published through
// Swift Package Manager only. Keep in sync with ios/shield_sdk.rb (CocoaPods)
// and shield-config.json; use `node scripts/set-ios-sdk-version.js <version>`.
let shieldFraudVersion: Version = "2.2.0"

// Used when the app has Flutter's Swift Package Manager integration enabled
// (the default from Flutter 3.44). `FlutterFramework` is provided by Flutter
// 3.41+. Apps on older Flutter versions, or with SwiftPM disabled, use
// ../flutter_shieldfraud.podspec through CocoaPods instead.
//
// iOS 13.0 here (not ShieldFraud's 12.0): Flutter 3.41+ itself requires iOS 13,
// and Flutter 3.41.x's generated FlutterFramework package declares .iOS("13.0"),
// so 12.0 fails package resolution. The podspec keeps 12.0 for older Flutter.
let package = Package(
    name: "flutter_shieldfraud",
    platforms: [
        .iOS("13.0")
    ],
    products: [
        .library(name: "flutter-shieldfraud", targets: ["flutter_shieldfraud"])
    ],
    dependencies: [
        .package(name: "FlutterFramework", path: "../FlutterFramework"),
        .package(
            url: "https://github.com/shield-ai-technology/shieldfraud-spm.git",
            exact: shieldFraudVersion
        )
    ],
    targets: [
        .target(
            name: "flutter_shieldfraud",
            dependencies: [
                .product(name: "FlutterFramework", package: "FlutterFramework"),
                .product(name: "ShieldFraud", package: "shieldfraud-spm")
            ]
        )
    ]
)
