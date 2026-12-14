# Second Spring

A terraforming incremental game. You are GARDENER, a lone unit on a dead, dusty planet: vacuum the dust, build oxygen stations, and bring the world back to life, one phase at a time.

This is the **milestone 2 prototype**: phases 1 (Clear the Dust) and 2 (Make Air).

- Installable PWA built for phones held sideways; also runs in any desktop browser.
- Pixel-shaded planet (one WebGL fragment shader at low resolution) whose haze, sky and clouds follow the game's meters.
- Original chiptune music and sound effects synthesised live with Web Audio; no audio files.
- Saves every 30 seconds to the browser, offline progress (100% for 2 hours, then 50%, up to 12 hours), export and import codes.

## Develop

```bash
npm install
npm run dev            # local dev server
npm run build          # type-check and build the PWA into dist/
npm run build:single   # one self-contained HTML file in dist-single/ for quick previews
npm run balance        # headless bot plays the prototype and reports pacing
```

## Layout

| File | What it holds |
| --- | --- |
| `src/data.ts` | All balance numbers, generators, upgrades, relics, milestones and log lines |
| `src/sim.ts` | Pure game rules (no DOM), shared by the game and the balance script |
| `src/globe.ts` | The planet shader |
| `src/audio.ts` | Music sequencer and sound effects |
| `src/main.ts` | UI, input, overlays and the game loop |
| `src/save.ts` | Saving, loading, export and import |

## Hosting

`dist/` is a static site. Any HTTPS static host works (GitHub Pages, Netlify, Cloudflare Pages). The PWA asks for landscape and full screen; on phones held upright it shows a "turn your phone sideways" screen.
