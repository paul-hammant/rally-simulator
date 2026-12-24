#!/bin/sh
# Run on a desktop or with xvfb-run -a ./port-ae3d/smoke.sh.
set -eu
cd "$(dirname "$0")"
./build/check
for view in 1 2 3 4 5; do
    shot="$PWD/build/view-$view-$$.png"
    RALLY_VIEW="$view" AE3D_FRAMES=5 AE3D_SNAPSHOT="$shot" ./build/rally
    test -s "$shot"
    mv "$shot" "build/view-$view.png"
done
python3 tools/check_views.py
