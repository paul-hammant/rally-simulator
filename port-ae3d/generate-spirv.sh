#!/bin/sh
set -eu
cd "$(dirname "$0")"
mkdir -p build src/rallyspirv
ae build src/generate_spirv.ae --quick -o build/generate_spirv
./build/generate_spirv
