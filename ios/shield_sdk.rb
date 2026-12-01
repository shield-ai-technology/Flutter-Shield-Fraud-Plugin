# ShieldFraud iOS SDK for apps that still integrate Flutter plugins through
# CocoaPods.
#
# From iOS SDK 2.3.0, ShieldFraud is published through Swift Package Manager
# only (https://github.com/shield-ai-technology/shieldfraud-spm); no new
# versions go to CocoaPods trunk. Apps using Flutter's Swift Package Manager
# integration resolve it through flutter_shieldfraud/Package.swift. For apps
# that still use CocoaPods, the podspec vendors the exact binary that the SPM
# release points to: the XCFramework zip is downloaded once, verified against
# the SPM release's SHA-256 checksum and cached inside the plugin directory.
#
# Keep VERSION, URL and CHECKSUM in sync with flutter_shieldfraud/Package.swift
# and shield-config.json; `node scripts/set-ios-sdk-version.js <version>`
# updates all of them from the shieldfraud-spm release tag.

require 'digest'
require 'fileutils'
require 'tmpdir'

# Namespaced so that nothing leaks into CocoaPods' global scope.
module ShieldFraudSDK
  VERSION = '2.2.0'.freeze
  URL = 'https://s3.amazonaws.com/cashshield-sdk/shield-ios-swift-2-2-0.zip'.freeze
  CHECKSUM = 'c1930f7f0ffc1091e153d76c54c5bd80814ee768968d9c4cf1a42b083e08f59b'.freeze

  # Cache directory, relative to this file (and the podspec). Each SDK version
  # gets its own subdirectory, so an SDK change never replaces a framework that
  # another app sharing this plugin directory still references.
  CACHE_DIR = 'Frameworks'.freeze

  # Set to a local copy of the release zip to install without network access
  # (for example on locked-down CI). It must still match CHECKSUM.
  ZIP_ENV = 'SHIELD_FRAUD_XCFRAMEWORK_ZIP'.freeze

  STAMP_FILE = '.shieldfraud-version'.freeze
  LOCK_FILE = '.shieldfraud.lock'.freeze

  module_function

  def log(message)
    if defined?(Pod::UI)
      Pod::UI.puts("[flutter_shieldfraud] #{message}")
    else
      puts("[flutter_shieldfraud] #{message}")
    end
  end

  def fail!(message)
    raise "[flutter_shieldfraud] #{message}"
  end

  # Podspec-relative path of the cached XCFramework for `version`.
  def relative_path(version = VERSION)
    "#{CACHE_DIR}/#{version}/ShieldFraud.xcframework"
  end

  # True when `xcframework` is complete: Info.plist plus a binary in every
  # platform slice. Guards against a cache that was partly deleted.
  def complete?(xcframework)
    return false unless File.file?(File.join(xcframework, 'Info.plist'))

    slices = Dir.children(xcframework).map { |c| File.join(xcframework, c) }.select { |c| File.directory?(c) }
    !slices.empty? && slices.all? { |slice| File.file?(File.join(slice, 'ShieldFraud.framework', 'ShieldFraud')) }
  end

  # Ensures ShieldFraud.xcframework for `version` is cached next to the podspec
  # and returns its podspec-relative path for `vendored_frameworks`. Idempotent:
  # does nothing when a complete copy with the same checksum is cached. The
  # keyword arguments exist for tests; the podspec uses the pinned defaults.
  def xcframework(base_dir = __dir__, version: VERSION, url: URL, checksum: CHECKSUM)
    relative = relative_path(version)
    version_dir = File.join(base_dir, CACHE_DIR, version)
    target = File.join(base_dir, relative)
    stamp_file = File.join(version_dir, STAMP_FILE)
    cached = lambda do
      File.exist?(stamp_file) && File.read(stamp_file).strip == checksum && complete?(target)
    end
    return relative if cached.call

    unless File.writable?(base_dir)
      fail!("#{base_dir} is not writable. CocoaPods apps need ShieldFraud #{version} cached there " \
            "(it is vendored by the plugin pod). Make the plugin directory writable, or use " \
            "Flutter's Swift Package Manager integration.")
    end

    # Serialise concurrent `pod install` runs that share this plugin directory
    # (for example two apps using the same pub cache).
    File.open(File.join(base_dir, LOCK_FILE), File::RDWR | File::CREAT, 0o644) do |lock|
      lock.flock(File::LOCK_EX)
      return relative if cached.call

      Dir.mktmpdir('shieldfraud') do |tmp|
        zip = fetch_zip(tmp, version, url)
        actual = Digest::SHA256.file(zip).hexdigest
        unless actual == checksum
          fail!("ShieldFraud #{version} checksum mismatch (expected #{checksum}, got #{actual}). " \
                'Refusing to use the downloaded binary.')
        end

        extract_dir = File.join(tmp, 'extract')
        FileUtils.mkdir_p(extract_dir)
        fail!("Could not extract ShieldFraud #{version}.") unless system('ditto', '-x', '-k', zip, extract_dir)

        extracted = Dir.glob(File.join(extract_dir, '**', 'ShieldFraud.xcframework')).first
        fail!("ShieldFraud.xcframework not found in #{url}.") unless extracted
        fail!("ShieldFraud.xcframework in #{url} is incomplete.") unless complete?(extracted)

        # Only this version's directory is replaced; other versions stay intact.
        FileUtils.rm_rf(version_dir)
        FileUtils.mkdir_p(version_dir)
        FileUtils.mv(extracted, target)
        File.write(stamp_file, "#{checksum}\n")
      end
    end

    relative
  end

  def fetch_zip(tmp, version, url)
    zip = File.join(tmp, 'ShieldFraud.zip')
    local_zip = ENV[ZIP_ENV]
    if local_zip && !local_zip.empty?
      fail!("#{ZIP_ENV} points to a missing file: #{local_zip}") unless File.file?(local_zip)

      log("Using ShieldFraud #{version} from #{local_zip}")
      FileUtils.cp(local_zip, zip)
    else
      log("Downloading ShieldFraud #{version} (Swift Package Manager release binary)")
      ok = system('curl', '--fail', '--silent', '--show-error', '--location',
                  '--retry', '3', '--connect-timeout', '30',
                  '--output', zip, url)
      unless ok && File.file?(zip)
        fail!("Could not download ShieldFraud #{version} from #{url}. " \
              "Check network access, or set #{ZIP_ENV} to a local copy.")
      end
    end
    zip
  end
end
