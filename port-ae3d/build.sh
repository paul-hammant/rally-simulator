#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p build/resources/fonts
# Respect Ae3D's gitlink without switching the developer's submodule checkout.
engine=../../ae3d
physics=$engine/deps/aephysics
pin=$(git -C "$engine" rev-parse HEAD:deps/aephysics)
if [ "$(git -C "$physics" rev-parse HEAD)" = "$pin" ]; then
    ln -sfn "../$physics" build/physics
else
    echo "Using Ae3D's pinned aephysics $pin from the local Git object store"
    git -C "$physics" archive "$pin" aephysics aether.toml > build/physics.tar
    mkdir -p "build/physics-$pin"
    tar -xf build/physics.tar -C "build/physics-$pin"
    ln -sfn "physics-$pin" build/physics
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
