#!/bin/sh
# Bounded wall-clock driving trials with separate startup measurements.
set -eu
cd "$(dirname "$0")"
frames=${AE3D_FRAMES:-1800}
for view in 1 3; do
    log="build/profile-$view.log"
    echo "View $view, $frames frames"
    RALLY_BENCH=0 RALLY_PROFILE=1 RALLY_VIEW="$view" AE3D_FRAMES="$frames" \
        ./build/rally >"$log" 2>&1 || { cat "$log"; exit 1; }
    awk '
    /^rally: [0-9]+ FPS,/ {
        if (++samples == 1) { print "First interval", $2, "FPS,", $4, "ticks/s"; next }
        if (samples == 2 || $2 < low) low=$2
        if (samples == 2 || $2 > high) high=$2
        if (samples == 2 || $4 < slow) slow=$4
        if (samples == 2 || $4 > fast) fast=$4
        if ($2 < 30) dips++
        total += $2
    }
    END {
        if (samples < 2) { print "Too few intervals to report"; exit 1 }
        printf "%d further intervals, %.1f mean FPS (%d to %d), %d below 30, %d to %d ticks/s\n",samples-1,total/(samples-1),low,high,dips,slow,fast
    }' "$log"
done
