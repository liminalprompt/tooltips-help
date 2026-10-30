#!/usr/bin/env bash
# Voiceover with Workers AI (Deepgram Aura-2) through the local tts/ Worker. Same lines and timings as vo.sh.
#   cd tts && npx wrangler dev --port 8790   # in another terminal
#   SPEAKER=asteria ./vo-aura.sh
set -euo pipefail
cd "$(dirname "$0")"
SPEAKER="${SPEAKER:-asteria}"
URL="${TTS_URL:-http://localhost:8790}"
mkdir -p audio
LINES=(
"0.3|Someone just left because they didn't know what seconds means."
"4.3|Paste the address."
"8.3|It reads the site and drafts every definition and FAQ, inside your own Cloudflare account."
"15.4|Then you check its work."
"17.3|Keep it, skip it, or fix the wording. Arrow keys. Your words, not the model's."
"26.3|You don't have to do all of them."
"30.3|One click. Tooltips, glossary, help center, search."
"35.6|Same page. Now it explains itself, in the shop's own style."
"41.3|Search only answers from what you approved. Nothing made up."
"47.3|And every AI assistant your customers already use can read the same answers."
"53.4|tooltips dot help."
)
inputs=(); filters=""; mix=""; i=0; chars=0
for entry in "${LINES[@]}"; do
  start="${entry%%|*}"; text="${entry#*|}"
  f="audio/aura$i.mp3"
  python3 -c "import json,sys; print(json.dumps({'text': sys.argv[1], 'speaker': sys.argv[2]}))" "$text" "$SPEAKER" > /tmp/tts-req.json
  if [ "${MIX_ONLY:-}" != "1" ]; then
    code=$(curl -s -o "$f" -w "%{http_code}" -X POST "$URL" -H 'Content-Type: application/json' --data @/tmp/tts-req.json)
    [ "$code" = "200" ] || { echo "line $i failed: http $code"; cat "$f"; exit 1; }
  fi
  dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f")
  chars=$((chars + ${#text}))
  printf 'shot %2d  start %5ss  length %5.2fs  %s\n' "$i" "$start" "$dur" "$text"
  inputs+=(-i "$f"); ms=$(python3 -c "print(int(float('$start')*1000))")
  filters+="[$i]adelay=${ms}|${ms}[a$i];"; mix+="[a$i]"; i=$((i+1))
done
ffmpeg -y -loglevel error "${inputs[@]}" -filter_complex "${filters}${mix}amix=inputs=$i:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=11[out]" -map "[out]" -t 56.5 -c:a aac -b:a 160k audio/vo.m4a
echo "wrote audio/vo.m4a  ($chars characters, about \$$(python3 -c "print(round($chars/1000*0.03,3))") at Aura-2 pricing)"
