# Farming Simulator 2 — Browser Edition

A standalone browser conversion project for the original Farming Simulator 2 Scratch game.

## Run locally
1. Install Node.js (version 20 or newer recommended).
2. Clone this repository.
3. Run npm install.
4. Run npm run dev and open the local URL printed by Vite.

## Build
- npm run typecheck checks TypeScript.
- npm run build creates the production site in dist/.
- npm run preview previews the production build.

## Project layout
- Farming Simulator 2 REUPLOAD.sb3 — original Scratch source project (kept unchanged).
- src/main.ts — project loading, asset extraction, and stage renderer.
- src/style.css — browser game shell and responsive layout.

## Current status
This is the first browser foundation. It reads the original SB3 archive in the browser, loads project data and costume assets, and renders the stage and visible sprites. It is not yet a complete Scratch runtime: block execution, menus, interactions, sound, saving, and online features still need to be implemented and tested.

The original SB3 is intentionally kept unchanged as the source of truth. No online/server functionality is included yet.