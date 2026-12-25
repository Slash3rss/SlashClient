#!/usr/bin/env bash
# Builds SlashClient HUD for every game version in versions/ and collects the jars the
# launcher ships in build/bundle: slashclient-hud-<game version>.jar for Fabric, and with the loader's name
# before the version for NeoForge and Forge, where versions/<mc>.properties names the loader's version.
# MC=26.3 ./build-all.sh builds only that game version.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf build/bundle
for f in versions/${MC:-*}.properties; do
  mc=$(basename "$f" .properties)
  echo "== SlashClient mod for Minecraft $mc"
  ./gradlew build bundle -Pmc="$mc" --no-daemon "$@"
  for loader in neoforge forge; do
    grep -q "^${loader}_version=" "$f" || continue
    echo "== SlashClient mod for Minecraft $mc on $loader"
    ./gradlew bundle -Pmc="$mc" -Ploader="$loader" --no-daemon "$@"
  done
done
ls build/bundle
