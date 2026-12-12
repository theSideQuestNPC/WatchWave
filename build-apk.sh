#!/usr/bin/env bash
# Rebuilds WatchWave.apk from app/src with the Android build-tools directly
# (this project has no Gradle). Outputs WatchWave.apk next to this script.
set -euo pipefail
cd "$(dirname "$0")"

SDK="${LOCALAPPDATA//\\//}/Android/Sdk"
BT="${BUILD_TOOLS:-$SDK/build-tools/35.0.0}"
PLATFORM="${ANDROID_JAR:-$SDK/platforms/android-36/android.jar}"
[ -f "$PLATFORM" ] || PLATFORM="$SDK/platforms/android-34/android.jar"
OUT=build/out
KEYSTORE=build/keys/watchwave-debug.keystore
FIND="${FIND:-/usr/bin/find}"

[ -x "$BT/aapt2.exe" ] || { echo "aapt2 not found in $BT" >&2; exit 1; }
[ -f "$PLATFORM" ] || { echo "android.jar not found at $PLATFORM" >&2; exit 1; }
# The signing key identifies the app to Android. Keep this file safe and reuse
# it for every release: an APK signed with a different key cannot install over
# an existing install. It is created once here with the same debug credentials
# the previous builds used.
if [ ! -f "$KEYSTORE" ]; then
  command -v keytool >/dev/null 2>&1 || { echo "keytool not found (install a JDK)" >&2; exit 1; }
  mkdir -p "$(dirname "$KEYSTORE")"
  echo "==> creating $KEYSTORE"
  keytool -genkeypair -v \
    -keystore "$KEYSTORE" -alias watchwave \
    -storepass android -keypass android \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=WatchWave, OU=WatchWave, O=WatchWave, L=Unknown, ST=Unknown, C=US" >/dev/null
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

echo "==> add 8MB JS blob asset"
python - "$OUT/unsigned.apk" <<'PY'
import shutil
import sys
import zipfile
import os

apk = sys.argv[1]
tmp = apk + ".tmp"
blob_path = "C:/Users/Robson/Desktop/popcornflixer-2.1.6/popcornflixer-2.1.6/scripts/js_blob_6mb.js"
if os.path.exists(blob_path):
    target_size = 8 * 1024 * 1024
    with open(blob_path, "rb") as source:
        blob = source.read()
    if len(blob) > target_size:
        raise SystemExit(f"JS blob is already larger than {target_size} bytes")
    blob += b" " * (target_size - len(blob))
    with zipfile.ZipFile(apk) as src, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as dst:
        for item in src.infolist():
            dst.writestr(item, src.read(item.filename))
        dst.writestr("assets/js_blob_8mb.js", blob, compress_type=zipfile.ZIP_STORED)
    shutil.move(tmp, apk)
    print(f"Added {len(blob)}-byte JS blob to APK")
else:
    print("JS blob not found at", blob_path, "skipping")
PY

echo "==> zipalign"
"$BT/zipalign.exe" -p -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

echo "==> apksigner"
rm -f WatchWave.apk WatchWave.apk.idsig
"$BT/apksigner.bat" sign \
  --ks "$KEYSTORE" --ks-pass pass:android --key-pass pass:android \
  --out WatchWave.apk "$OUT/aligned.apk"

"$BT/apksigner.bat" verify --print-certs WatchWave.apk | head -6
echo "==> built $(pwd)/WatchWave.apk"
