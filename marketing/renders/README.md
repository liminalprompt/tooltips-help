# Renders

Snapshots of finished reels. Small enough to keep in git.

| File | Script | Voice | Notes |
|---|---|---|---|
| `reel-2026-10-30-orion.mp4` | `../reel-script-setup-flow.md` as of 2026-10-30 | Aura-2 Orion | First full render, 56.5 s |
| `vo-2026-10-30-orion.m4a` | same | same | The mixed voiceover on its own |

To rerun after tightening the script: edit the shot table in the script, mirror any timing or text changes in `../reel/reel.html` (scenes) and `../reel/vo-aura.sh` (lines and start times), then from `../reel`: start the tts Worker, `SPEAKER=orion ./vo-aura.sh`, `node render.mjs`. Copy the result here with a new date.
