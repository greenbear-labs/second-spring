# Second Spring

A third-person terraforming game with an incremental heart. You are GARDENER, a little robot on a dead, dusty planet: walk around the tiny globe, vacuum up dust piles, carry your tank home to the Base, and spend the Matter on better gear, helper machines and oxygen stations until the sky turns blue.

This is the **milestone 2 prototype**: phases 1 (Clear the Dust) and 2 (Make Air).

- Installable PWA built for phones held sideways (joystick plus VAC button); keyboard on desktop (WASD, Space, E, B).
- Three.js world rendered at low resolution with toon shading for a chunky pixel look. Sky, fog, haze and dust piles follow the game's meters.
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
| `src/world.ts` | The 3D planet, GARDENER, Base, machines, piles, camera |
| `src/audio.ts` | Music sequencer and sound effects |
| `src/main.ts` | HUD, touch and keyboard input, shop sheets, overlays and the game loop |
| `src/save.ts` | Saving, loading, export and import |

## Hosting

`dist/` is a static site. Any HTTPS static host works (GitHub Pages, Netlify, Cloudflare Pages). The PWA asks for landscape and full screen; on phones held upright it shows a "turn your phone sideways" screen.
