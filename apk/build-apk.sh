#!/usr/bin/env bash
# Rebuilds WatchWave.apk from app/src with the Android build-tools directly
# (this project has no Gradle). Outputs WatchWave.apk and the versioned release
# asset WatchWave-<version>.apk next to this script.
set -euo pipefail
cd "$(dirname "$0")"

ENV_FILE="${WATCHWAVE_ENV_FILE:-../.env}"
if [ -f "$ENV_FILE" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    case "$line" in ''|\#*) continue ;; *=*) ;; *) continue ;; esac
    name="${line%%=*}"
    value="${line#*=}"
    value="${value%\"}"
    value="${value#\"}"
    value="${value%\'}"
    value="${value#\'}"
    case "$name" in
      WATCHWAVE_KEYSTORE)
        [ -n "${WATCHWAVE_KEYSTORE+x}" ] || export "WATCHWAVE_KEYSTORE=$value"
        ;;
      WATCHWAVE_KEY_ALIAS)
        [ -n "${WATCHWAVE_KEY_ALIAS+x}" ] || export "WATCHWAVE_KEY_ALIAS=$value"
        ;;
      WATCHWAVE_KEYSTORE_PASSWORD)
        [ -n "${WATCHWAVE_KEYSTORE_PASSWORD+x}" ] || export "WATCHWAVE_KEYSTORE_PASSWORD=$value"
        ;;
      WATCHWAVE_KEY_PASSWORD)
        [ -n "${WATCHWAVE_KEY_PASSWORD+x}" ] || export "WATCHWAVE_KEY_PASSWORD=$value"
        ;;
    esac
  done < "$ENV_FILE"
fi

SDK="${LOCALAPPDATA//\\//}/Android/Sdk"
BT="${BUILD_TOOLS:-$SDK/build-tools/35.0.0}"
PLATFORM="${ANDROID_JAR:-$SDK/platforms/android-36/android.jar}"
[ -f "$PLATFORM" ] || PLATFORM="$SDK/platforms/android-34/android.jar"
OUT=build/out
VERSION_NAME="$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' app/src/main/AndroidManifest.xml | head -n1)"
[ -n "$VERSION_NAME" ] || { echo "Android versionName missing from AndroidManifest.xml" >&2; exit 1; }
RELEASE_APK="WatchWave-${VERSION_NAME}.apk"
USER_HOME="${USERPROFILE:-$HOME}"
USER_HOME="${USER_HOME//\\//}"
KEYSTORE="${WATCHWAVE_KEYSTORE:-$USER_HOME/.watchwave/watchwave-release.keystore}"
KEY_ALIAS="${WATCHWAVE_KEY_ALIAS:-watchwave}"
export WATCHWAVE_KEYSTORE_PASSWORD="${WATCHWAVE_KEYSTORE_PASSWORD:-android}"
export WATCHWAVE_KEY_PASSWORD="${WATCHWAVE_KEY_PASSWORD:-$WATCHWAVE_KEYSTORE_PASSWORD}"
FIND="${FIND:-/usr/bin/find}"

[ -x "$BT/aapt2.exe" ] || { echo "aapt2 not found in $BT" >&2; exit 1; }
[ -f "$PLATFORM" ] || { echo "android.jar not found at $PLATFORM" >&2; exit 1; }
# The signing key identifies the app to Android. Reuse a persistent key across
# checkouts; never generate a replacement silently, as Android will reject it.
if [ ! -f "$KEYSTORE" ]; then
  echo "Signing keystore not found at $KEYSTORE; refusing to create a new signing identity." >&2
  echo "Set WATCHWAVE_KEYSTORE to the existing WatchWave keystore." >&2
  exit 1
fi

rm -rf "$OUT"
mkdir -p "$OUT/res" "$OUT/classes" "$OUT/dex"

echo "==> aapt2 compile"
"$BT/aapt2.exe" compile --dir app/src/main/res -o "$OUT/res/resources.zip"

echo "==> aapt2 link"
"$BT/aapt2.exe" link \
  -o "$OUT/unsigned.apk" \
  -I "$PLATFORM" \
  --manifest app/src/main/AndroidManifest.xml \
  --min-sdk-version 23 \
  --target-sdk-version 35 \
  --auto-add-overlay \
  "$OUT/res/resources.zip"

echo "==> javac"
"$FIND" app/src/main/java -name '*.java' > "$OUT/sources.txt"
javac -nowarn -source 8 -target 8 \
  -bootclasspath "$PLATFORM;$BT/core-lambda-stubs.jar" \
  -d "$OUT/classes" @"$OUT/sources.txt"

echo "==> d8"
"$FIND" "$OUT/classes" -name '*.class' > "$OUT/classes.txt"
"$BT/d8.bat" --lib "$PLATFORM" --min-api 23 --output "$OUT/dex" @"$OUT/classes.txt"

echo "==> package classes.dex"
python - "$OUT/unsigned.apk" "$OUT/dex/classes.dex" <<'PY'
import shutil
import sys
import zipfile

apk, dex = sys.argv[1], sys.argv[2]
tmp = apk + ".tmp"
with zipfile.ZipFile(apk) as src, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as dst:
    for item in src.infolist():
        dst.writestr(item, src.read(item.filename))
    dst.write(dex, "classes.dex")
shutil.move(tmp, apk)
PY

echo "==> add 9MB JS blob asset"
python - "$OUT/unsigned.apk" <<'PY'
import shutil
import sys
import zipfile
import os

apk = sys.argv[1]
tmp = apk + ".tmp"
blob_path = "../scripts/js_blob_9mb.js"
expected_blob_size = 9 * 1024 * 1024
if not os.path.isfile(blob_path):
    raise SystemExit(f"JS blob not found: {blob_path}")
if os.path.getsize(blob_path) != expected_blob_size:
    raise SystemExit(f"Expected a 9 MiB JS blob, got {os.path.getsize(blob_path)} bytes")
with zipfile.ZipFile(apk) as src, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as dst:
    for item in src.infolist():
        dst.writestr(item, src.read(item.filename))
    dst.write(blob_path, "assets/js_blob_9mb.js", compress_type=zipfile.ZIP_STORED)
    blob = dst.getinfo("assets/js_blob_9mb.js")
    if blob.file_size != expected_blob_size or blob.compress_type != zipfile.ZIP_STORED:
        raise SystemExit("The JS blob must be stored uncompressed at exactly 9 MiB")
shutil.move(tmp, apk)
print("Added verified uncompressed 9 MiB JS blob to APK")
PY

echo "==> zipalign"
"$BT/zipalign.exe" -p -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

echo "==> apksigner"
rm -f WatchWave.apk WatchWave.apk.idsig "$RELEASE_APK"
"$BT/apksigner.bat" sign \
  --ks "$KEYSTORE" --ks-key-alias "$KEY_ALIAS" \
  --ks-pass env:WATCHWAVE_KEYSTORE_PASSWORD \
  --key-pass env:WATCHWAVE_KEY_PASSWORD \
  --out WatchWave.apk "$OUT/aligned.apk"

"$BT/apksigner.bat" verify --print-certs WatchWave.apk | head -6
python - WatchWave.apk <<'PY'
import os
import sys
import zipfile

apk = sys.argv[1]
expected_blob_size = 9 * 1024 * 1024
with zipfile.ZipFile(apk) as archive:
    blob = archive.getinfo("assets/js_blob_9mb.js")
    if blob.file_size != expected_blob_size or blob.compress_type != zipfile.ZIP_STORED:
        raise SystemExit("Signed APK is missing the uncompressed 9 MiB JS blob")
apk_size = os.path.getsize(apk)
if apk_size < expected_blob_size:
    raise SystemExit(f"Signed APK is unexpectedly small: {apk_size} bytes")
print(f"Verified signed APK size: {apk_size} bytes")
PY
cp WatchWave.apk "$RELEASE_APK"
echo "==> built $(pwd)/WatchWave.apk and $(pwd)/$RELEASE_APK"
