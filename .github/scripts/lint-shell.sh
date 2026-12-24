#!/usr/bin/env bash
# Lints the workflows, the scripts inside them and the repository's shell scripts.
# Runs in CI on Linux x64. Elsewhere: install both tools, then run the last two lines.
set -euo pipefail

tools=$(mktemp -d)
trap 'rm -rf "$tools"' EXIT

# Usage: download <url> <sha256> <tar option>
download() {
  curl -fsSL --retry 3 -o "$tools/archive" "$1"
  echo "$2  $tools/archive" | sha256sum --check --quiet
  tar -x "$3" -f "$tools/archive" -C "$tools"
}

download https://github.com/rhysd/actionlint/releases/download/v1.7.12/actionlint_1.7.12_linux_amd64.tar.gz \
  8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8 -z
download https://github.com/koalaman/shellcheck/releases/download/v0.11.0/shellcheck-v0.11.0.linux.x86_64.tar.xz \
  8c3be12b05d5c177a04c29e3c78ce89ac86f1595681cab149b65b97c4e227198 -J

"$tools/shellcheck-v0.11.0/shellcheck" -x bin/*.sh .github/scripts/*.sh
"$tools/actionlint" -shellcheck "$tools/shellcheck-v0.11.0/shellcheck"
