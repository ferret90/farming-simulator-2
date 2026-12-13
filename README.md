# Farming Simulator 2 (browser port)

A faithful browser port of the Scratch game **Farming Simulator 2** — not TurboWarp, not an embedded Scratch
player. The game's sprites, costumes, sounds and scripts are extracted from the original project and run on a
small Scratch-compatible runtime written in TypeScript (Canvas 2D, zero runtime dependencies).

**Credit:** original game by **CharlieN00b1234** (see the in-game Credits screen). If the original was shared on
scratch.mit.edu it is CC BY-SA 2.0, so keep this attribution and license any derivative the same way.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # headless test of the real game logic (virtual clock, no browser)
npm run build      # -> dist/ (static site)
```

Pushing to `main` deploys to GitHub Pages via `.github/workflows/deploy.yml`
(repo Settings → Pages → Source: **GitHub Actions**).

## How it works

| Piece | Where |
|---|---|
| Extractor + Scratch→TypeScript transpiler | `tools/extract.mjs` |
| Generated per-sprite scripts (readable, editable) | `src/generated/scripts/*.ts` |
| Sprite/costume/sound/variable data | `src/generated/manifest.ts` |
| Scratch runtime (threads, broadcasts, layers, fencing, picking, ask…) | `src/runtime/` |
| Browser layer (canvas, audio, fonts, input box) | `src/web/` |

The runtime copies Scratch's behaviour on purpose: 30 fps frames, loop-per-frame yielding, the "redraw
requested" rule, restart-on-retrigger hats, front-to-back hat order, sprite fencing, pixel-accurate clicks that
ignore transparent and fully ghosted pixels, and Scratch's number/string comparison and list-index rules.

**The generated scripts are a starting point, not a build artifact.** Once you start changing the game
(online features, new content), edit them directly. Re-running the extractor overwrites them.
`tools/extract-report.json` lists the 161 loose scratch-pad blocks that no event ever ran (skipped).

```bash
node tools/extract.mjs path/to/Farming_Simulator_2_REUPLOAD.sb3   # [--keep-data] [--keep-wav]
```

## To do before it looks identical to Scratch

1. **Fonts.** Scratch costumes use Scratch's built-in fonts (Sans Serif, Serif, Handwriting, Marker, Curly,
   Pixel, Scratch). Put the font files in `public/fonts/` named `Marker.woff2` (or `.woff/.ttf/.otf`), etc. —
   they come from the `scratch-render-fonts` package. Until then the game uses system fallback fonts.
2. Pixelate / brightness effects are approximated (ghost and colour are exact enough).
3. List monitors and slider monitors aren't drawn (none are visible in the original).
4. Speech-bubble styling is close but not pixel-identical.

## About the "online" features

In the Scratch version, accounts, saves, chat, feedback and leaderboards are simulated with Scratch lists
(nothing was really online; clans/events/search are "coming soon" stubs). Those lists are emptied in this repo
so other people's test usernames and messages aren't published (`--keep-data` restores them). The real server
(accounts, cloud saves, leaderboards, chat, trading) is new work — planned in `server/`.
