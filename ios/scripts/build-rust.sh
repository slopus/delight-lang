#!/bin/bash
# Builds a Delight app as the Rust half of the iOS host:
# ios/build/DelightCore.xcframework, holding `delight staticlib` for the iOS
# device, the Apple-silicon simulator and macOS (for `swift test`), with
# ffi/include as module DelightCore.
#
#   ios/scripts/build-rust.sh [app.dl ...]   # default: counter, todo and feed
#
# Run it before `xcodegen`, `xcodebuild` or `xtool dev`: Package.swift only
# offers the app product once the xcframework exists. The Xcode app target runs
# it again before each build, so a changed .dl is picked up.
set -euo pipefail

ios="$(cd "$(dirname "$0")/.." && pwd)"
repo="$(dirname "$ios")"
if [ $# -gt 0 ]; then
    apps=("$@")
elif [ -n "${DELIGHT_APP:-}" ]; then
    apps=("$DELIGHT_APP")
else
    apps=("$repo/examples/counter.dl" "$repo/examples/todo.dl" "$repo/examples/feed.dl")
fi
out="$ios/build/DelightCore.xcframework"
# Rust target, xcframework slice, platform, platform variant.
slices=(
    "aarch64-apple-ios ios-arm64 ios -"
    "aarch64-apple-ios-sim ios-arm64-simulator ios simulator"
    "aarch64-apple-darwin macos-arm64 macos -"
)

# Xcode runs scripts with a minimal PATH.
export PATH="$HOME/.cargo/bin:/opt/homebrew/opt/rustup/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
command -v cargo >/dev/null || { echo "error: cargo not found; install Rust with rustup" >&2; exit 1; }
# Xcode's own SDK settings would send cargo's host build to the iOS SDK.
unset SDKROOT IPHONEOS_DEPLOYMENT_TARGET MACOSX_DEPLOYMENT_TARGET

if command -v rustup >/dev/null; then
    installed="$(rustup target list --installed)"
    for slice in "${slices[@]}"; do
        read -r target _ <<<"$slice"
        grep -qx "$target" <<<"$installed" || rustup target add "$target"
    done
fi

cd "$repo"
cargo build -q --release -p delight
delight="$repo/target/release/delight"

rm -rf "$out.tmp"
mkdir -p "$out.tmp"
plist="$out.tmp/Info.plist"
cat >"$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>AvailableLibraries</key>
	<array>
EOF
for slice in "${slices[@]}"; do
    read -r target id platform variant <<<"$slice"
    mkdir -p "$out.tmp/$id/Headers"
    "$delight" staticlib "${apps[@]}" --release --target "$target" -o "$out.tmp/$id/libdelight_app.a" >/dev/null
    cp ffi/include/delight.h ffi/include/module.modulemap "$out.tmp/$id/Headers/"
    {
        printf '\t\t<dict>\n'
        printf '\t\t\t<key>%s</key>\n\t\t\t<string>%s</string>\n' \
            BinaryPath libdelight_app.a HeadersPath Headers LibraryIdentifier "$id" \
            LibraryPath libdelight_app.a SupportedPlatform "$platform"
        if [ "$variant" != - ]; then
            printf '\t\t\t<key>SupportedPlatformVariant</key>\n\t\t\t<string>%s</string>\n' "$variant"
        fi
        printf '\t\t\t<key>SupportedArchitectures</key>\n\t\t\t<array>\n\t\t\t\t<string>arm64</string>\n\t\t\t</array>\n'
        printf '\t\t</dict>\n'
    } >>"$plist"
done
cat >>"$plist" <<EOF
	</array>
	<key>CFBundlePackageType</key>
	<string>XFWK</string>
	<key>XCFrameworkFormatVersion</key>
	<string>1.0</string>
</dict>
</plist>
EOF

rm -rf "$out"
mv "$out.tmp" "$out"
echo "built $out from ${apps[*]#"$repo/"}"
