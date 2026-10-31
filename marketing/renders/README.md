# Renders

Finished reels are not kept in git: a render is a few MB and is regenerated from the script and brand kit, so the folder is ignored apart from this file. Keep renders here locally and note them in the table.

| File | Script | Voice | Notes |
|---|---|---|---|
| (local only) `reel-2026-10-30-orion.mp4` | `../reel-script-setup-flow.md` as of 2026-10-30 | Aura-2 Orion | First full render, 56.5 s. Superseded by the new brand kit. |

To rerun after tightening the script: edit the shot table in the script, mirror any timing or text changes in `../reel/reel.html` (scenes) and `../reel/vo-aura.sh` (lines and start times), then from `../reel`: start the tts Worker, `SPEAKER=orion ./vo-aura.sh`, `node render.mjs`. Copy the result here with a new date.
