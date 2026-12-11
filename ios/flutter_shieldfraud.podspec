#
# To learn more about a Podspec see http://guides.cocoapods.org/syntax/podspec.html.
# Run `pod lib lint flutter_shieldfraud.podspec` to validate before publishing.
#
# Apps using Flutter's Swift Package Manager integration build this plugin from
# flutter_shieldfraud/Package.swift instead, and this podspec is not used.
#
require File.join(__dir__, 'shield_sdk')

Pod::Spec.new do |s|
  s.name             = 'flutter_shieldfraud'
  s.version          = '3.0.0'
  s.summary          = 'flutter plugin for Shield SDK'
  s.description      = <<-DESC
A new flutter plugin project.
                       DESC
  s.homepage         = 'https://shield.com'
  s.license          = { :file => '../LICENSE' }
  s.author           = { 'Shield' => 'mobilesdk@shield.com' }
  s.source           = { :path => '.' }
  s.source_files = 'flutter_shieldfraud/Sources/flutter_shieldfraud/**/*.swift'
  s.dependency 'Flutter'
  # ShieldFraud iOS is published through Swift Package Manager only from 2.3.0.
  # CocoaPods apps get the same SPM release binary, vendored; see shield_sdk.rb.
  s.vendored_frameworks = ShieldFraudSDK.xcframework
  s.platform = :ios, '12.0'
  # Flutter.framework does not contain a i386 slice.
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'EXCLUDED_ARCHS[sdk=iphonesimulator*]' => 'i386' }
  s.swift_version = '5.7'
end
