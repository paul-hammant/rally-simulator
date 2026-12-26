#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p build
ae build src/check_surfaces.ae --quick -o build/check_surfaces
./build/check_surfaces
if command -v glslangValidator >/dev/null; then
    for shader in verge atlas road driver wake hills workshop meadow shoulder; do
        glslangValidator -l "build/$shader.vert" "build/$shader.frag"
    done
    glslangValidator build/windscreen.frag
else
    echo "Skipping external GLSL validation (glslangValidator unavailable)"
fi
