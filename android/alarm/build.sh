#!/usr/bin/env bash
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")" && pwd)
input=$(realpath "$1")
mode=${2:-preview}
if [[ "$mode" != preview && "$mode" != upgrade ]]; then
  echo 'Expected preview or upgrade' >&2
  exit 2
fi
tools=${FOCUS_ANDROID_TOOLS:?Set to the directory containing apktool.jar, android-16 and platform}
sdk="$tools/android-16"
android="$tools/platform/android-36/android.jar"
apktool="$tools/apktool.jar"
stage=$(mktemp -d "$root/build-${mode}.XXXXXX")
output="$root/../../releases"
mkdir -p "$output" "$stage/classes" "$stage/dex"
java -jar "$apktool" d -f -p "$tools/framework" -o "$stage/app" "$input"
cp -r "$root/../../app/ui/." "$stage/app/assets/ui/"
python3 "$root/patch.py" "$stage/app" "$mode"
python3 "$root/render-tones.py" "$stage/app/assets"
core_stubs="$sdk/core-lambda-stubs.jar"
java -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -Xlint:-options \
  -bootclasspath "$android:$core_stubs" -d "$stage/classes" "$root/src/io/focusroom/app/"*.java
(cd "$stage/classes" && zip -qr "$stage/timer.zip" .)
"$sdk/d8" --min-api 26 --lib "$android" --output "$stage/dex" "$stage/timer.zip"
cp "$input" "$stage/timer.apk"
(cd "$stage/dex" && zip -q "$stage/timer.apk" classes.dex)
java -jar "$apktool" d -r -o "$stage/timer" "$stage/timer.apk"
cp "$stage/timer/smali/io/focusroom/app/"*.smali "$stage/app/smali/io/focusroom/app/"
java -jar "$apktool" b --aapt "$sdk/aapt2" -p "$tools/framework" -o "$stage/unsigned.apk" "$stage/app"
"$sdk/zipalign" -p -f 4 "$stage/unsigned.apk" "$stage/aligned.apk"
if [[ "$mode" == preview ]]; then
  signing_dir=${FOCUS_ANDROID_FIREBASE_SIGNING_DIR:?Set to a private directory for the new Android signing key}
  keystore="$signing_dir/focus-firebase.p12"
  password="$signing_dir/focus-firebase.pass"
  alias=focus-firebase
  if [[ ! -f "$keystore" ]]; then
    umask 077
    mkdir -p "$signing_dir"
    openssl rand -hex 24 > "$password"
    keytool -genkeypair -alias "$alias" -keyalg RSA -keysize 3072 -sigalg SHA256withRSA -validity 10000 \
      -dname 'CN=Focus, O=Focus' -storetype PKCS12 -keystore "$keystore" -storepass:file "$password" -noprompt
  fi
  release="$output/focus-android-1.5.0-firebase.apk"
else
  keystore=${FOCUS_SIGNING_KEYSTORE:?Set to the original Focus Android keystore}
  password=${FOCUS_SIGNING_PASSWORD_FILE:?Set to a private file containing the keystore password}
  alias=${FOCUS_SIGNING_ALIAS:-focus}
  release="$output/focus-android-1.5.0.apk"
fi
"$sdk/apksigner" sign --ks "$keystore" --ks-key-alias "$alias" --ks-pass "file:$password" --out "$stage/signed.apk" "$stage/aligned.apk"
"$sdk/apksigner" verify --verbose "$stage/signed.apk"
if [[ "$mode" == upgrade ]]; then
  signer() { "$sdk/apksigner" verify --print-certs "$1" | awk '/certificate SHA-256 digest/ { print $NF }'; }
  if [[ $(signer "$input") != "$(signer "$stage/signed.apk")" ]]; then
    echo 'The selected signing key does not match the installed Focus release.' >&2
    exit 1
  fi
fi
install -m 644 "$stage/signed.apk" "$release"
printf '%s\n' "$release"
