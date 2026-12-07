# pupper-fetch.github.io

Project page for **Pupper plays fetch** (CS 123): https://pupper-fetch.github.io

Plain HTML, CSS and JavaScript, with no build step. GitHub Pages serves the `main` branch as is,
so a push to `main` goes live in about a minute. Force-reload (Cmd+Shift+R) to see it.

## Editing

```bash
git clone https://github.com/pupper-fetch/pupper-fetch.github.io
cd pupper-fetch.github.io
git pull                            # every time before you start
python3 -m http.server 8000         # preview at http://localhost:8000
python3 tools/check_site.py         # must print PASS before you push
git add -A && git commit -m "..." && git push
```

For bigger changes, open a pull request instead of pushing straight to `main`.

## Layout

| Path | What it is |
|---|---|
| `index.html` | The whole page. Sections: `#fsm`, `#perception`, `#pickup`, `#locomotion`, `#videos` |
| `static/css/style.css` | All styles. Colour tokens are on `:root`, with dark mode under `prefers-color-scheme` |
| `static/js/loops.js` | Autoplaying silent loops (`video[data-loop]`): adds a Pause button, honours reduced motion, plays only on screen |
| `static/js/fsm.js` | The clickable state machine (Fetch / Self-play, Play through) |
| `static/js/grasp.js` | The grasp demo. It mirrors `so101_pickup/pick_ball.py` in the code repo (gains, tolerances, grip) |
| `static/js/reel.js` | The video reel: Previous/Next, thumbnails, arrow keys |
| `static/images/`, `static/videos/` | Media. Every video has a `.jpg` poster with the same name |
| `static/slides.pdf` | The slides |
| `tools/check_site.py` | Site checker (needs `ffprobe`: `brew install ffmpeg`) |

## Adding media

Videos are H.264 MP4 with **no audio track** and a poster image.

```bash
# Loop clip (cut, speed up 1.5x, 960 px wide)
ffmpeg -ss 11 -to 17 -i in.mov -vf "setpts=PTS/1.5,scale=960:-2" \
  -c:v libx264 -crf 26 -preset slow -pix_fmt yuv420p -movflags +faststart -an static/videos/name.mp4
# Poster: one frame
ffmpeg -ss 2 -i static/videos/name.mp4 -frames:v 1 -q:v 3 static/videos/name.jpg
```

How to use them in `index.html`:
- **Silent loop:** `<video data-loop autoplay muted loop playsinline poster="...">`
- **Full video with controls:** `<video controls preload="none" poster="..." aria-label="what it shows">`

## What the checker enforces

- Every local file reference exists, with matching capitalisation, since Pages is case-sensitive.
- Every `#link` has a matching id.
- All five section ids are present.
- Every video has a source and a poster, and no audio track.
- Autoplay videos are `muted playsinline data-loop`.
- Full videos are `preload="none"` with an `aria-label`.
- Size limits:
  - 5 MB for a loop
  - 20 MB for a full video
  - 50 MB for any one file
  - 100 MB for the whole site
