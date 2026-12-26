#!/bin/sh
# Rebuilds fonts/*.otf from an installed Inter 4 (Debian: fonts-inter). Needs fontTools.
# One bundled font means one layout on Windows, macOS and Linux: what the tests measure is what users see.
set -e
src=${1:-/usr/share/fonts/opentype/inter}
here=$(cd "$(dirname "$0")/.." && pwd)
ranges=U+0020-007E,U+00A0-024F,U+02C6-02DD,U+0300-0304,U+0370-03FF,U+0400-045F,U+0490-0491,U+1E00-1EFF
ranges=$ranges,U+2010-2027,U+2030-203A,U+2070-208E,U+20AC,U+2116,U+2122,U+2190-2199,U+21C4,U+21D2,U+21D4
ranges=$ranges,U+2202,U+2206,U+220F,U+2211,U+2212,U+2215,U+2219,U+221A,U+221E,U+222B,U+2248,U+2260,U+2264,U+2265
ranges=$ranges,U+25A0-25CF,U+2605,U+2713,U+2717
for w in Regular SemiBold; do
  python -m fontTools.subset "$src/Inter-$w.otf" --unicodes="$ranges" --layout-features= \
    --no-hinting --desubroutinize --name-IDs=0,1,2,13,14 --output-file="$here/fonts/Inter-$w.otf"
done
