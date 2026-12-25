#!/bin/sh
# Checks the types first, then takes pictures: sh shots.sh out.jpg 1 2 3
npx tsc --noEmit 2>&1 | head -20 | grep . && exit 1
timeout 115 node shots.mjs "$@" 2>&1 | grep -v "X4122\|Program Info" | head -14 | cut -c1-400
