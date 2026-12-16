#!/bin/sh
# Fills fastlane/ (read by F-Droid) from texts.txt and the captured images: fastlane.sh <shots dir>
# The long description stays English only there: it carries the full network disclosure.
set -e
here=$(cd "$(dirname "$0")" && pwd); out="$here/../../fastlane/metadata/android"
for dir in "$1"/*/; do
  l=$(basename "$dir"); img="$out/$l/images"
  mkdir -p "$img/phoneScreenshots"; rm -f "$img"/phoneScreenshots/* "$img"/featureGraphic.*
  for i in 1 2 3 4 5 6; do
    [ -f "$dir$i.jpg" ] || continue
    ffmpeg -v error -y -i "$dir$i.jpg" -vf scale=720:-2 -q:v 5 "$img/phoneScreenshots/$i.jpg"
  done
  cp "$dir/featureGraphic.jpg" "$img/"
  [ "$l" = en-US ] || awk -v l="$l" '$0=="@@ " l {n=NR} n && NR==n+2 {print; exit}' "$here/texts.txt" > "$out/$l/short_description.txt"
done
