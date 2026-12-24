#!/bin/sh
# On a fixed-size display so the camera projection matches across shots.
# xvfb-run -a ./port-ae3d/check-exterior.sh
set -eu
cd "$(dirname "$0")"
capture() {
    AE3D_API=opengl AE3D_FRAMES=1 AE3D_TICK=60 RALLY_BENCH=0 RALLY_VIEW=1 \
        RALLY_SHADERS=1 RALLY_HUD=0 RALLY_QUALITY=2 RALLY_EXTERIOR="$2" \
        RALLY_GLOSS="$3" AE3D_SNAPSHOT="$PWD/build/$1.png" ./build/rally
}
capture coverage 0 0
capture daylight 1 0
capture gloss 1 1
python3 tools/check_exterior.py
