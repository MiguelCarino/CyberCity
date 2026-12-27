#!/bin/bash
# The standing fixture set, and the byte-compare CONTRACT.md asks for before anything ships.
#
#   tools/fixtures.sh <out-dir> [jobs]        render the set from THIS tree into <out-dir>
#   tools/fixtures.sh --diff <dirA> <dirB>    byte-compare two rendered sets
#
# The procedure: render the set from the tree you are starting from (a `git worktree` or a
# `git archive HEAD | tar -x -C <dir>` copy has its own tools/fixtures.sh), make the change, render
# again, --diff. A change that is not meant to move a frame must come back "0 differ"; one that
# is meant to must say which fixtures it moved and why.
#
# What is in it, 70 frames, every world in each: night / dusk / noon at seeds 3, 7 and 42 (frame
# 300, 200x60, the grid every ladder was fitted on); night and noon at 300x95 on the browser's own
# 6x11 cell, so frame.D and the density LODs are exercised; a free-running clock and weather 25
# seconds into the walk; a dusk frame with the underpainting off (the glyph layer alone); a small
# portrait grid and a short wide one at the two stops the first group skips; and the weather
# presets that put the most on screen. The UNDER line is part of every dump, so the underpainting
# is compared too.
#
# It is a regression net and not a proof: it sees the cells these 70 poses put on screen. A painter
# refactor wants tools/paint-digest.cjs as well, which drives the three painter entry points over
# a few million inputs no walk would reach.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"

if [ "${1:-}" = "--diff" ]; then
  A="${2:?usage: fixtures.sh --diff <dirA> <dirB>}"; B="${3:?usage: fixtures.sh --diff <dirA> <dirB>}"
  same=0; differ=0; missing=0
  for f in "$A"/*.txt; do
    n="$(basename "$f")"
    if [ ! -f "$B/$n" ]; then missing=$((missing + 1)); echo "MISSING $n"; continue; fi
    if cmp -s "$f" "$B/$n"; then same=$((same + 1)); else differ=$((differ + 1)); echo "DIFF    $n"; fi
  done
  echo "fixtures: $same identical, $differ differ, $missing missing"
  [ "$differ" -eq 0 ] && [ "$missing" -eq 0 ]
  exit $?
fi

OUT="${1:?usage: fixtures.sh <out-dir> [jobs]   |   fixtures.sh --diff <dirA> <dirB>}"
JOBS="${2:-4}"
mkdir -p "$OUT"
LIST="$OUT/fixtures.list"
: > "$LIST"
for w in cyber west moon japan; do
  wf=""; [ "$w" != cyber ] && wf="--$w"
  for tm in night dusk noon; do
    for s in 3 7 42; do
      echo "${w}_${tm}_s${s}_f300_200x60|$s 300 200 60 $wf --time=$tm" >> "$LIST"
    done
  done
  for tm in night noon; do
    echo "${w}_${tm}_s7_f120_300x95|7 120 300 95 $wf --time=$tm --cell=6x11" >> "$LIST"
  done
  echo "${w}_free_s11_f1500_200x60|11 1500 200 60 $wf" >> "$LIST"
  echo "${w}_dusk_s5_f200_200x60_u0|5 200 200 60 $wf --time=dusk --under=0" >> "$LIST"
  echo "${w}_morning_s9_f240_78x60|9 240 78 60 $wf --time=morning --cell=10x18" >> "$LIST"
  echo "${w}_afternoon_s9_f240_120x40|9 240 120 40 $wf --time=afternoon" >> "$LIST"
done
for wx in storm downpour mist rain; do echo "cyber_night_s42_f400_${wx}|42 400 200 60 --time=night --weather=$wx" >> "$LIST"; done
for wx in dust thunder squall; do echo "west_dusk_s42_f400_${wx}|42 400 200 60 --west --time=dusk --weather=$wx" >> "$LIST"; done
for wx in typhoon kiri shower; do echo "japan_dusk_s42_f400_${wx}|42 400 200 60 --japan --time=dusk --weather=$wx" >> "$LIST"; done

export ROOT OUT
xargs -P "$JOBS" -I{} bash -c 'l="{}"; name="${l%%|*}"; args="${l#*|}"; node "$ROOT/tools/headless.cjs" $args > "$OUT/$name.txt" 2> "$OUT/$name.err" || echo "FAILED $name"' < "$LIST"
n=$(ls "$OUT"/*.txt 2>/dev/null | wc -l)
echo "fixtures: $n rendered into $OUT"
[ "$n" -eq "$(wc -l < "$LIST")" ]
