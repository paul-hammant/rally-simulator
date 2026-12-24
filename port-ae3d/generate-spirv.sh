#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p build src/rallyspirv
ae build src/generate_spirv.ae --quick -o build/generate_spirv
./build/generate_spirv
if command -v spirv-val >/dev/null; then
    for binary in build/quotegen/windscreen.*.spv build/quotegen/stage_program_*.spv; do
        spirv-val "$binary"
    done
fi
