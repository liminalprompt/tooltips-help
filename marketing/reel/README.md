# Reel renderer

Turns `../reel-script-setup-flow.md` into `reel.mp4` (1080×1920, 24 fps, 56.5 s) with no video editor.

- `reel.html` draws every shot as a function of time. `window.seek(t)` sets the screen for second `t`. Scenes are hand-built mockups of the real admin UI, a fictional shop page, the glossary page, the help center, and `llms.txt`.
- `vo-aura.sh` records each voiceover line with Workers AI (Deepgram Aura-2) through the throwaway Worker in `tts/` (run `npx wrangler dev --port 8790` there first; under two cents per full pass). `vo.sh` is the fallback using the macOS speech synthesizer (`say`, voice Samantha), places each clip at its shot's start time, and mixes them to `audio/vo.m4a`. Lines live at the top of the script.
- `render.mjs` opens `reel.html` in headless Chromium, captures one frame per tick, and runs ffmpeg to assemble the video with the voiceover.
- `preview.mjs` renders a handful of timestamps to `preview/` for checking layout before a full render.

```bash
npm install
npx playwright install chromium
./vo.sh
node render.mjs          # or: node render.mjs 30 55  (fps, seconds)
```

Requires ffmpeg and macOS (for `say`). Swap `vo.sh` for a recorded human voice by dropping an `audio/vo.m4a` in place; the renderer uses whatever is there.

Rendered output and intermediate frames are not committed.
