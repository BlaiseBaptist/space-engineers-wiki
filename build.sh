#!/usr/bin/env bash
# Rebuild the wiki: pull the Space Engineers Dedicated Server definitions (unless NO_PULL=1), dump game data,
# generate the static site.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/opt/rustup/bin:/opt/homebrew/bin:$HOME/.local/bin:$PATH"
# One build at a time: concurrent runs share build/next and would clobber each other.
mkdir -p build
if ! mkdir build/.lock 2>/dev/null; then
  pid="$(cat build/.lock/pid 2>/dev/null || true)"
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then echo "another build (pid $pid) is running" >&2; exit 1; fi
  rm -rf build/.lock && mkdir build/.lock
fi
echo $$ > build/.lock/pid
trap 'rm -rf build/.lock' EXIT
if [[ "${NO_PULL:-}" != 1 ]]; then scripts/pull-data.sh; fi
[[ -f vendor/se1/BUILDID ]] || { echo "vendor/se1 is empty: run scripts/pull-data.sh first" >&2; exit 1; }
[[ -d node_modules/fast-xml-parser ]] || npm ci --silent || npm install --silent
rm -rf build/next && mkdir -p build/next
# The static server (packages/wiki-serve, shared by every wiki); deploy.sh restarts it.
cargo build -q --release --manifest-path packages/wiki-serve/Cargo.toml
node dumper/dump.mjs vendor/se1 build/data.json
OUT=build/next node gen/gen.mjs
# atomic-ish swap so the live site never serves a half-built tree
rm -rf build/old; [[ -d build/site ]] && mv build/site build/old; mv build/next build/site; rm -rf build/old
echo "built Space Engineers build $(cat vendor/se1/BUILDID) at $(date)"
