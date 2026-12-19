#!/usr/bin/env bash
# Fetch Space Engineers game data on war (Linux x86_64; steamcmd doesn't run natively on this Mac),
# then copy just the definitions and English text into vendor/se1.
# War downloads the free Space Engineers Dedicated Server (Steam app 298740) anonymously with steamcmd
# in ~/.local/opt/steamcmd (installed on first use). Set DATA_HOST to use another Linux box.
set -euo pipefail
cd "$(dirname "$0")/.."
host="${DATA_HOST:-war}"
ssh "$host" 'bash -s' <<'REMOTE'
set -euo pipefail
sc="$HOME/.local/opt/steamcmd"
if [[ ! -x "$sc/steamcmd.sh" ]]; then
  mkdir -p "$sc" && curl -fsSL https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz | tar xz -C "$sc"
fi
"$sc/steamcmd.sh" +@sSteamCmdForcePlatformType windows +force_install_dir "$HOME/game-data/se1-ds" \
  +login anonymous +app_update 298740 +quit >/dev/null
grep -m1 '"buildid"' "$HOME/game-data/se1-ds/steamapps/appmanifest_298740.acf" | tr -dc 0-9 > "$HOME/game-data/se1-ds/Content/Data/BUILDID"
REMOTE
mkdir -p vendor/se1
# Definitions only: skip prefabs, scenarios, particles, audio and other languages.
rsync -a --delete --delete-excluded --prune-empty-dirs \
  --exclude='Prefabs/' --exclude='Scenarios/' --exclude='Particles*' --exclude='Audio*' --include='*/' \
  --include='Localization/MyTexts.resx' --include='Localization/CoreTexts/MyCoreTexts.resx' --exclude='Localization/**' \
  --include='*.sbc' --include='BUILDID' --exclude='*' \
  "$host:game-data/se1-ds/Content/Data/" vendor/se1/
echo "pulled Space Engineers build $(cat vendor/se1/BUILDID) from $host"
