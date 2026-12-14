#!/usr/bin/env bash
# Build one standalone game binary and place it in its platform package.
set -euo pipefail

name="${1:?usage: build-binary.sh <linux-x64|darwin-arm64|darwin-x64>}"
root="$(cd "$(dirname "$0")/.." && pwd)"

if [ ! -d "$root/packages/$name" ]; then
  echo "unknown platform package: $name" >&2
  exit 1
fi

cd "$root/game"
uv sync --frozen --group packaging
uv run --no-sync pyinstaller packaging/opencode-snake-game.spec \
  --noconfirm --clean --distpath "$root/.binaries"

mkdir -p "$root/packages/$name/bin"
cp "$root/.binaries/opencode-snake-game" "$root/packages/$name/bin/opencode-snake-game"
chmod +x "$root/packages/$name/bin/opencode-snake-game"

"$root/packages/$name/bin/opencode-snake-game" --version
