#!/usr/bin/env bash
# Compile the changed launch XML even when the unrelated web bundle budget
# stops the later APK job. This is resource compilation, not device playback.
set -euo pipefail
sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-}}"
if [[ -z "$sdk" || ! -d "$sdk/build-tools" ]]; then
  echo 'Android SDK build-tools required for launch resource check.' >&2
  exit 1
fi
aapt=$(find "$sdk/build-tools" -type f -name aapt2 | sort -V | tail -n 1)
if [[ -z "$aapt" ]]; then echo 'aapt2 not found.' >&2; exit 1; fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
"$aapt" compile android/app/src/main/res/drawable-v31/fbt_launch_animated.xml -o "$tmp"
"$aapt" compile android/app/src/main/res/values-v31/styles.xml -o "$tmp"
echo 'Android 12+ animated launch resources compiled successfully.'
