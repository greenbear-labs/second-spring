# Second Spring

A third-person game about turning a dead, dusty little planet into a garden. You are GARDENER, a small robot who bought this ugly rock. You start inside your round, walk-in Base, take a tool off the Tool Rack, and work the ground in five stages, one tool each:

1. **Vacuum** the dust carpet (thick patches come up one darker layer at a time, x3 / x5 / x7).
2. **Scrub** the brown dust clouds out of the sky with the Air Scrubber (unlocks when half the Landing Plain is clean). Clouds drop dust piles; more clouds, more piles.
3. **Till**, 4. **Sow**, 5. **Water**, then grass grows, then flowers and trees. These tools unlock once a region is *stable* (clean ground and a mostly clear sky). Seed sown in a region that isn't stable comes up sick and has to be tilled again.

Each region has fixed build pads: a Terraforming Station near its middle (Tool Rack, tank drop-off, a bay for up to 4 bots) and two Air Filters (pull clouds down, clog, empty them for Matter). Bots stay in their region and are upgraded instead of multiplied: speed, nozzle, then jobs (Filter Duty, Tilling, Sowing, Watering). A region with a station, both filters, bots and every job looks after itself and never backslides.

- Installable PWA built for phones held sideways (joystick, big tool button, prompt button); keyboard on desktop (WASD, Space to use, E to interact, M for the map).
- Three.js world with toon shading. The sky over each region clears as its clouds come down.
- Original chiptune music and sound effects synthesised live with Web Audio; no audio files.
- Saves every 30 seconds to the browser (save v4; older saves start fresh), offline progress (100% for 2 hours, then 50%, up to 12 hours), export and import codes.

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
| `src/data.ts` | All balance numbers: tools, upgrades, regions, pads, bots, relics, milestones and log lines |
| `src/sim.ts` | Pure game rules (no DOM), shared by the game and the balance script |
| `src/planet.ts` | The planet grid, regions, dust layers and build pads |
| `src/world.ts` | The 3D planet, GARDENER, the walk-in Base, stations, clouds, soil, grass, camera |
| `src/mapview.ts` | Map & Data panel: globe, region stage cards, progress chart |
| `src/audio.ts` | Music sequencer and sound effects |
| `src/main.ts` | HUD, touch and keyboard input, rack/bench/panel sheets, overlays and the game loop |
| `src/save.ts` | Saving, loading, export and import |

## Hosting

`dist/` is a static site. Any HTTPS static host works (GitHub Pages, Netlify, Cloudflare Pages). The PWA asks for landscape and full screen; on phones held upright it shows a "turn your phone sideways" screen.
