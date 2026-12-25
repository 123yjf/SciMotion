#!/bin/bash
# Build a local Apple Silicon app using only the public runtime.
set -euo pipefail
cd "$(dirname "$0")"
export COPYFILE_DISABLE=1

if [[ $(uname -s) != Darwin || $(uname -m) != arm64 ]]; then
    echo "The desktop app requires an Apple Silicon Mac." >&2
    exit 1
fi
mode=${1:-release}
case "$mode" in
    debug) name=SciMotionDebug; flags=(-D DEBUG) ;;
    release) name=SciMotion; flags=(-O -whole-module-optimization) ;;
    *) echo "Usage: $0 [release|debug]" >&2; exit 2 ;;
esac
mkdir -p Build
stage=$(mktemp -d "$PWD/Build/stage.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
app="$stage/$name.app"
res="$app/Contents/Resources"
engine="$res/engine"
mkdir -p "$app/Contents/MacOS" "$engine"/{assets/starter,scripts,node_modules/@napi-rs}

node --check Support/worker.cjs
node Support/icon.cjs
iconutil -c icns Build/Workshop.iconset -o "$res/Workshop.icns"
cp -X Support/{worker.cjs,gateway.cjs,receipts.cjs,production.cjs,render.sb} "$res/"
cp -X Support/Info.plist "$app/Contents/"
if [[ "$mode" == debug ]]; then
    /usr/libexec/PlistBuddy -c 'Set :CFBundleIdentifier org.scimotion.studio.debug' "$app/Contents/Info.plist"
fi
plutil -lint "$app/Contents/Info.plist"
cp -X ../engine/{GUIDE.md,package.json} "$engine/"
cp -X ../engine/scripts/{studio,ink}.cjs "$engine/scripts/"
cp -X ../engine/assets/starter/{episode.json,scene.cjs} "$engine/assets/starter/"
cp -XR ../engine/node_modules/@napi-rs/{canvas,canvas-darwin-arm64} "$engine/node_modules/@napi-rs/"
cp -X ../LICENSE ../NOTICE "$res/"
swiftc -swift-version 5 "${flags[@]}" -target arm64-apple-macosx14.0 \
    -file-prefix-map "$PWD"=. -module-name SciMotion Sources/*.swift -o "$app/Contents/MacOS/SciMotion"
codesign --force --sign - --timestamp=none "$app"
codesign --verify --strict "$app"
# The installed app is independent of this local build.
out="$PWD/Build/$name.app"
if [[ -e "$out" ]]; then mv "$out" "$stage/previous.app"; fi
mv "$app" "$out"
echo "Built macos/Build/$name.app"
