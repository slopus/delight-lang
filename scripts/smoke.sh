#!/usr/bin/env bash
# Tries a built binary on the system it is for: scripts/smoke.sh <binary>
set -euo pipefail
cd "$(dirname "$0")/.."
binary="$1"

version="$("$binary" --version)"
expected="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' package.json)"
[[ "$version" == *"$expected"* ]] || { echo "version is '$version', not $expected" >&2; exit 1; }

mkdir -p .context
out="$(mktemp -d .context/smoke-XXXXXX)"
trap 'rm -rf "$out"' EXIT
for name in todos flags; do
  "$binary" generate "examples/$name/app.delight" > "$out/$name.json"
  diff "examples/$name/app.json" "$out/$name.json"
done
"$binary" generate -o "$out/editor" delight/api delight/store
diff -r tree-sitter "$out/editor"
"$binary" format --check examples
"$binary" verify examples delight/api delight/store
echo "$binary $version works"
