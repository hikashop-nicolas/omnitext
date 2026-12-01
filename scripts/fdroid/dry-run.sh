#!/usr/bin/env bash
# Build app.omnitext the way F-Droid's servers do, in the buildserver image, from a local
# fdroiddata checkout. Use it before pushing a recipe change, and to produce the APK that is
# signed as the recipe's reference binary (scripts/fdroid/sign-apk.sh).
#   scripts/fdroid/dry-run.sh [fdroiddata-dir] [appid:versionCode]
#
# The checkout is mounted at /home/vagrant on purpose. fdroid builds in build/<appid> under the
# working directory, so the absolute path of the sources ends up compiled into the binaries:
# onnxruntime embeds 640 of them (abseil's assertions carry __FILE__). F-Droid's buildserver and
# its CI both build in /home/vagrant/build/app.omnitext, so anywhere else produces a different
# binary and the reference comparison fails. The flags match the ones fdroiddata's CI uses.
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd)"
dir="${1:-$HOME/dev/omnitext-fdroid-dryrun}"
# The version build.gradle gives F-Droid builds, unless one is named.
target="${2:-app.omnitext:$(sed -n 's/^def fdroidVersionCode = //p' "$repo/android/app/build.gradle")}"
cd "$dir"
# fdroid reads SOURCE_DATE_EPOCH from the app checkout before it would clone it, so a missing
# one crashes the run. CI inherits the clone from a previous job; make it here instead.
appid="${target%%:*}"
if [ ! -d "build/$appid" ]; then
  git clone "$(sed -n 's/^Repo: *//p' "metadata/$appid.yml")" "build/$appid"
fi
# fdroidserver's image pinned by digest (the :master tag as of 2026-12-01), so two dry runs build
# with the same tools. Refresh it when fdroiddata's CI moves on: docker buildx imagetools inspect.
IMAGE="${FDROID_IMAGE:-registry.gitlab.com/fdroid/docker-executable-fdroidserver@sha256:bfafb88b9df30051d960d82a84707122cb94685b1bbcf10169c531bc3d43e84d}"
echo "dry run start: $(date +%H:%M:%S), $target"
# Each entry separately: a single mount over /home/vagrant would hide the image's own
# fdroidserver, which lives there.
mounts=()
for e in build config config.yml logs metadata repo srclibs tmp unsigned; do
  [ -e "$e" ] && mounts+=(-v "$PWD/$e:/home/vagrant/$e")
done
# The end markers print whatever happens: a failing run is the one whose log gets read.
set +e
docker run --rm "${mounts[@]}" -w /home/vagrant "$IMAGE" \
  build --verbose --test --refresh-scanner --on-server --no-tarball "$target"
status=$?
echo "exit: $status"
echo "dry run end: $(date +%H:%M:%S)"
exit $status
