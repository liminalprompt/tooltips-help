#!/usr/bin/env bash
# Records the voiceover with the macOS speech synthesizer, one clip per shot, then mixes them at their start times.
set -euo pipefail
cd "$(dirname "$0")"
VOICE="${VOICE:-Samantha}"
RATE="${RATE:-178}"
mkdir -p audio
# start_seconds|line
LINES=(
"0.3|Someone just left because they didn't know what seconds means."
"4.3|Paste the address."
"8.3|It reads the site and drafts every definition and FAQ, inside your own Cloudflare account."
"14.3|Then you check its work."
"17.3|Keep it, skip it, or fix the wording. Arrow keys. Your words, not the model's."
"26.3|You don't have to do all of them."
"30.3|One click. Tooltips, glossary, help center, search."
"34.7|Same page. Now it explains itself, in the shop's own style."
"41.3|Search only answers from what you approved. Nothing made up."
"47.3|And every AI assistant your customers already use can read the same answers."
"52.3|tooltips dot help."
)
inputs=(); filters=""; mix=""
i=0
for entry in "${LINES[@]}"; do
  start="${entry%%|*}"; text="${entry#*|}"
  f="audio/vo$i.aiff"
  say -v "$VOICE" -r "$RATE" -o "$f" "$text"
  dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f")
  printf 'shot %2d  start %5ss  length %5.2fs  %s\n' "$i" "$start" "$dur" "$text"
  inputs+=(-i "$f")
  ms=$(python3 -c "print(int(float('$start')*1000))")
  filters+="[$i]adelay=${ms}|${ms}[a$i];"
  mix+="[a$i]"
  i=$((i+1))
done
ffmpeg -y -loglevel error "${inputs[@]}" -filter_complex "${filters}${mix}amix=inputs=$i:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[out]" -map "[out]" -t 55 -c:a aac -b:a 160k audio/vo.m4a
echo "wrote audio/vo.m4a"
