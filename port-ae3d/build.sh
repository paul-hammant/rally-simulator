#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p build/aephysics build/resources/fonts
# bc7ce26 defines articulation_dof_count twice. Keep the free-joint-aware
# definition in a build-local copy. Never modify the engine checkout.
physics=../../ae3d/deps/aephysics
cp -R "$physics/aephysics" "$physics/aether.toml" build/aephysics/
file=build/aephysics/aephysics/articulation/module.ae
if [ "$(grep -c '^articulation_dof_count(' "$file")" = 2 ]; then
    awk '/^articulation_dof_count\(/ { skip = (++count == 1) } !skip; /^}/ { skip = 0 }' "$file" > "$file.tmp"
    mv "$file.tmp" "$file"
fi
cp ../../ae3d/resources/fonts/PT_Sans* build/resources/fonts/
mkdir -p build/effects
cp effects/*.wav build/effects/
python3 tools/art.py
python3 tools/coupe.py
ae build src/check.ae -o build/check
./build/check
ae build src/check_controller.ae --quick -o build/check_controller
./build/check_controller
./check-shaders.sh
./generate-spirv.sh
ae build src/main.ae "$@" -o build/rally.next
mv build/rally.next build/rally
