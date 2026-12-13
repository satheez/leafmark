#!/bin/bash
# Builds Leafmark.app from the Swift package.
#
#   ./build.sh            build into ./build/Leafmark.app
#   ./build.sh --run      build, then open the app
#   ./build.sh --install  build, copy to /Applications, then open it
#   ./build.sh --zip      build, then make ../dist/Leafmark-<version>-mac.zip for a release
#
# LEAFMARK_VERSION=1.2.0 sets the version shown in the app (default: the one in Resources/Info.plist).
# LEAFMARK_UNIVERSAL=1 builds one app for both Apple silicon and Intel Macs (used for releases).
# SIGN_IDENTITY="Developer ID Application: …" signs with a real certificate; otherwise the app is signed ad-hoc.
#
# Needs Xcode or the Command Line Tools (Swift 5.9 or later) on macOS 14 or later.
# The preview renderer is already built into ../renderer/dist; rebuild it only if you change ../renderer.

set -euo pipefail
cd "$(dirname "$0")"

APP_NAME="Leafmark"
BUILD_DIR="build"
APP="$BUILD_DIR/$APP_NAME.app"
WEB="../renderer/dist"

if [[ ! -f "$WEB/leafmark.js" ]]; then
    echo "error: the preview renderer is missing. Run: (cd ../renderer && npm install && npm run build)" >&2
    exit 1
fi

ARCH_FLAGS=()
if [[ "${LEAFMARK_UNIVERSAL:-}" == "1" ]]; then ARCH_FLAGS=(--arch arm64 --arch x86_64); fi

echo "→ Compiling (release)…"
swift build -c release ${ARCH_FLAGS[@]+"${ARCH_FLAGS[@]}"}
BIN_DIR="$(swift build -c release ${ARCH_FLAGS[@]+"${ARCH_FLAGS[@]}"} --show-bin-path)"

echo "→ Assembling $APP"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN_DIR/$APP_NAME" "$APP/Contents/MacOS/$APP_NAME"
cp -X Resources/Info.plist "$APP/Contents/Info.plist"   # -X: don't copy download/quarantine attributes
printf 'APPL????' > "$APP/Contents/PkgInfo"
if [[ -n "${LEAFMARK_VERSION:-}" ]]; then
    /usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $LEAFMARK_VERSION" "$APP/Contents/Info.plist"
fi
cp -R "$WEB" "$APP/Contents/Resources/web"
cp ../docs/Syntax-Showcase.md ../THIRD_PARTY_NOTICES.md "$APP/Contents/Resources/"

echo "→ Making the app icon"
ICONSET="$BUILD_DIR/AppIcon.iconset"
rm -rf "$ICONSET"
mkdir -p "$ICONSET"
for size in 16 32 128 256 512; do
    sips -z $size $size Resources/AppIcon.png --out "$ICONSET/icon_${size}x${size}.png" >/dev/null
    double=$((size * 2))
    sips -z $double $double Resources/AppIcon.png --out "$ICONSET/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"
rm -rf "$ICONSET"

# Strip extended attributes (quarantine flags, Finder info) so nothing in the bundle looks downloaded.
xattr -cr "$APP"

IDENTITY="${SIGN_IDENTITY:--}"
if [[ "$IDENTITY" == "-" ]]; then
    echo "→ Signing ad-hoc"
    codesign --force --sign - "$APP"
else
    echo "→ Signing with: $IDENTITY"
    codesign --force --options runtime --timestamp --sign "$IDENTITY" "$APP"
fi
codesign --verify --strict "$APP"
echo "✓ Built $APP"

case "${1:-}" in
    --run)
        open "$APP"
        ;;
    --install)
        echo "→ Installing to /Applications"
        osascript -e "quit app \"$APP_NAME\"" >/dev/null 2>&1 || true
        sleep 1
        rm -rf "/Applications/$APP_NAME.app"
        ditto --noextattr "$APP" "/Applications/$APP_NAME.app"
        open "/Applications/$APP_NAME.app"
        echo "✓ Installed /Applications/$APP_NAME.app"
        ;;
    --zip)
        VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$APP/Contents/Info.plist")"
        mkdir -p ../dist
        ZIP="../dist/$APP_NAME-$VERSION-mac.zip"
        rm -f "$ZIP"
        ditto -c -k --keepParent "$APP" "$ZIP"
        echo "✓ Packaged $ZIP"
        ;;
esac
