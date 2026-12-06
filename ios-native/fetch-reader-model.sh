#!/bin/sh
set -eu

base_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
assets="$base_dir/RAGScholar/RAGScholar/ReadingAssets"
checksum=603db5325307d34a0f181bf5e9df954826d4f7a107e9a06996abede535f27cbf
url=https://github.com/nikolaitennant/rag_scholar/releases/download/ios-reader-model-v1/rag-scholar-ios-reader-v1.zip
if [ -f "$assets/.asset-version" ] && [ "$(cat "$assets/.asset-version")" = "$checksum" ] &&
   [ -s "$assets/PassageModel.mlpackage/Data/com.apple.CoreML/weights/weight.bin" ] && [ -s "$assets/passage-vocab.txt" ]; then
  exit 0
fi
staging=$(mktemp -d "${TMPDIR:-/tmp}/rag-reader.XXXXXXXX")
trap 'rm -rf "$staging"' EXIT HUP INT TERM
curl --fail --location --silent --show-error --retry 3 --proto '=https' -o "$staging/assets.zip" "$url"
(cd "$staging" && printf '%s  assets.zip\n' "$checksum" | shasum -a 256 --check)
unzip -q "$staging/assets.zip" -d "$staging/model"
mkdir -p "$assets"
cp -R "$staging/model/." "$assets/"
printf '%s\n' "$checksum" > "$assets/.asset-version"
