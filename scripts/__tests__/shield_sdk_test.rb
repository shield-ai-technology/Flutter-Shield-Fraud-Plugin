# Unit tests for ios/shield_sdk.rb (CocoaPods download of the ShieldFraud SPM
# release binary). They run offline against generated zips.
#
#   ruby scripts/__tests__/shield_sdk_test.rb
require 'minitest/autorun'
require 'digest'
require 'fileutils'
require 'tmpdir'
require_relative '../../ios/shield_sdk'

class ShieldSdkTest < Minitest::Test
  SDK = ShieldFraudSDK

  def setup
    @tmp = Dir.mktmpdir('shield-sdk-test')
    @base = File.join(@tmp, 'ios')
    FileUtils.mkdir_p(@base)
    @old_env = ENV[SDK::ZIP_ENV]
  end

  def teardown
    ENV[SDK::ZIP_ENV] = @old_env
    FileUtils.chmod_R('u+w', @tmp)
    FileUtils.rm_rf(@tmp)
  end

  # Builds a release-style zip with a two-slice ShieldFraud.xcframework, returns [path, sha256].
  def make_zip(name, marker, slices: %w[ios-arm64 ios-arm64_x86_64-simulator])
    src = File.join(@tmp, "src-#{name}")
    xc = File.join(src, 'ShieldFraud.xcframework')
    slices.each do |slice|
      fw = File.join(xc, slice, 'ShieldFraud.framework')
      FileUtils.mkdir_p(fw)
      File.write(File.join(fw, 'ShieldFraud'), marker)
    end
    FileUtils.mkdir_p(xc)
    File.write(File.join(xc, 'Info.plist'), '<plist/>')
    zip = File.join(@tmp, "#{name}.zip")
    assert system('ditto', '-c', '-k', '--keepParent', xc, zip)
    [zip, Digest::SHA256.file(zip).hexdigest]
  end

  def install(version, zip, checksum, url: 'https://invalid.example/never-downloaded.zip')
    ENV[SDK::ZIP_ENV] = zip
    result = nil
    capture_io { result = SDK.xcframework(@base, version: version, url: url, checksum: checksum) }
    result
  end

  def binary(version, slice = 'ios-arm64')
    File.read(File.join(@base, SDK.relative_path(version), slice, 'ShieldFraud.framework', 'ShieldFraud'))
  end

  def test_pinned_values_are_consistent
    assert_match(/\A\d+\.\d+\.\d+\z/, SDK::VERSION)
    assert SDK::URL.end_with?("shield-ios-swift-#{SDK::VERSION.tr('.', '-')}.zip")
    assert_match(/\A[0-9a-f]{64}\z/, SDK::CHECKSUM)
  end

  def test_defines_no_global_helpers
    refute Object.private_method_defined?(:shield_fraud_xcframework)
    refute Object.const_defined?(:SHIELD_IOS_SDK_VERSION)
  end

  def test_installs_and_returns_versioned_podspec_relative_path
    zip, sum = make_zip('a', 'v1')
    assert_equal 'Frameworks/1.0.0/ShieldFraud.xcframework', install('1.0.0', zip, sum)
    assert_equal 'v1', binary('1.0.0')
    assert_equal sum, File.read(File.join(@base, 'Frameworks', '1.0.0', '.shieldfraud-version')).strip
  end

  def test_reuses_cache_without_reading_the_source_again
    zip, sum = make_zip('a', 'v1')
    install('1.0.0', zip, sum)
    FileUtils.rm_f(zip) # a second call that needed the zip would now fail
    out, = capture_io { SDK.xcframework(@base, version: '1.0.0', url: 'https://invalid.example/x.zip', checksum: sum) }
    assert_equal '', out
    assert_equal 'v1', binary('1.0.0')
  end

  def test_version_change_keeps_the_previous_version_intact
    zip1, sum1 = make_zip('a', 'v1')
    zip2, sum2 = make_zip('b', 'v2')
    install('1.0.0', zip1, sum1)
    install('1.1.0', zip2, sum2)
    assert_equal 'v1', binary('1.0.0'), 'an app still on 1.0.0 must keep its framework'
    assert_equal 'v2', binary('1.1.0')
  end

  def test_reinstalls_a_partly_deleted_cache
    zip, sum = make_zip('a', 'v1')
    install('1.0.0', zip, sum)
    FileUtils.rm_rf(File.join(@base, SDK.relative_path('1.0.0'), 'ios-arm64_x86_64-simulator', 'ShieldFraud.framework'))
    install('1.0.0', zip, sum)
    assert_equal 'v1', binary('1.0.0', 'ios-arm64_x86_64-simulator')
  end

  def test_reinstalls_when_the_checksum_changes_for_the_same_version
    zip1, sum1 = make_zip('a', 'v1')
    zip2, sum2 = make_zip('b', 'v1-rebuilt')
    install('1.0.0', zip1, sum1)
    install('1.0.0', zip2, sum2)
    assert_equal 'v1-rebuilt', binary('1.0.0')
  end

  def test_rejects_checksum_mismatch_and_keeps_existing_cache
    zip, sum = make_zip('a', 'v1')
    install('1.0.0', zip, sum)
    bad, = make_zip('evil', 'tampered')
    err = assert_raises(RuntimeError) { install('1.1.0', bad, sum) }
    assert_match(/checksum mismatch/, err.message)
    assert_equal 'v1', binary('1.0.0')
    refute File.exist?(File.join(@base, 'Frameworks', '1.1.0'))
  end

  def test_rejects_an_incomplete_xcframework_in_the_zip
    zip, sum = make_zip('a', 'v1', slices: [])
    err = assert_raises(RuntimeError) { install('1.0.0', zip, sum) }
    assert_match(/incomplete/, err.message)
  end

  def test_rejects_missing_override_zip
    err = assert_raises(RuntimeError) { install('1.0.0', File.join(@tmp, 'missing.zip'), 'a' * 64) }
    assert_match(/points to a missing file/, err.message)
  end

  def test_rejects_zip_without_xcframework
    empty = File.join(@tmp, 'empty')
    FileUtils.mkdir_p(File.join(empty, 'Other'))
    File.write(File.join(empty, 'Other', 'x'), 'x')
    zip = File.join(@tmp, 'empty.zip')
    assert system('ditto', '-c', '-k', empty, zip)
    err = assert_raises(RuntimeError) { install('1.0.0', zip, Digest::SHA256.file(zip).hexdigest) }
    assert_match(/ShieldFraud.xcframework not found/, err.message)
  end

  def test_reports_download_failure
    ENV[SDK::ZIP_ENV] = nil
    err = assert_raises(RuntimeError) do
      capture_subprocess_io do
        SDK.xcframework(@base, version: '1.0.0', url: 'https://127.0.0.1:9/none.zip', checksum: 'a' * 64)
      end
    end
    assert_match(/Could not download ShieldFraud 1.0.0/, err.message)
    refute File.exist?(File.join(@base, 'Frameworks'))
  end

  def test_fails_clearly_when_plugin_directory_is_read_only
    zip, sum = make_zip('a', 'v1')
    FileUtils.chmod('a-w', @base)
    err = assert_raises(RuntimeError) { install('1.0.0', zip, sum) }
    assert_match(/is not writable/, err.message)
  end

  def test_read_only_directory_is_fine_once_cached
    zip, sum = make_zip('a', 'v1')
    install('1.0.0', zip, sum)
    FileUtils.chmod('a-w', @base)
    assert_equal 'Frameworks/1.0.0/ShieldFraud.xcframework', install('1.0.0', zip, sum)
  end

  def test_concurrent_installs_share_one_extraction
    zip, sum = make_zip('a', 'v1')
    helper = File.expand_path('../../ios/shield_sdk.rb', __dir__)
    script = "require #{helper.inspect}; " \
             "print ShieldFraudSDK.xcframework(#{@base.inspect}, version: '1.0.0', " \
             "url: 'https://invalid.example/x.zip', checksum: #{sum.inspect})"
    env = { SDK::ZIP_ENV => zip }
    procs = Array.new(4) { IO.popen(env, ['ruby', '-e', script], err: File::NULL) }
    results = procs.map { |io| out = io.read; io.close; [out, $?.success?] }
    assert results.all? { |out, ok| ok && out.end_with?('Frameworks/1.0.0/ShieldFraud.xcframework') }, results.inspect
    assert_equal 'v1', binary('1.0.0')
    assert_equal 1, Dir.glob(File.join(@base, '**', 'ShieldFraud.xcframework')).size
  end
end
