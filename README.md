# Fairy Arena

Fast, bright, physics-driven fairy combat in a glass-dome sky arena.

You fly, aim, and blast rivals onto a hungry cloud while the match escalates round by round. Fairy Arena is built as a web game with a strong gameplay core, reproducible tuning, and a clean codebase for contributors.

## Why Fairy Arena

- Instant action: no account, no launcher, no menus maze.
- Mouse-first controls: easy to start, hard to master.
- Emergent physics chaos: knockback, recoil, near-miss saves, clutch recoveries.
- Designed for iteration: runtime tuning, arena config, modular systems.
- Browser-native: Three.js + Vite, quick local setup, easy deployment.
- Complete, finished game: despite a minimal UI, Fairy Arena includes a full progression loop with escalating tempo and difficulty across rounds.
- Extensible arenas: you can author new arena configurations (JSON) and preview them in the Arena Editor — note that alternative arena layouts were not exhaustively tested during development.
- Difficulty tuning: developers can adjust difficulty by changing arena geometry, initial character counts for the first round, per-round speed/acceleration scaling, cloud aggression and speed, and many other runtime parameters exposed in the dev UI or in `public/game-tuning.json`.

## Gameplay Snapshot

- Objective: push enemy fairies onto the cloud.
- Match structure: multi-round progression with increasing intensity.
- Combat: momentum-based shots, recoil, splash interactions, direct hits.
- Arena: configurable dimensions and shape presets (default: `spherical` arena — width 62.5, depth 62.5, height 25; wall texture `glass-grid`; ceiling texture `ion-mesh`; trail length ~10m).
- UX: attract screen, pause/settings menu, respawn flow, HUD with kill feed.

## Controls

Desktop:
- Left click: shoot
- Mouse move: fly and aim
- Right click or Space: open menu / pause

Mobile or touchpad:
- Touch drag: look and fly
- Tap gesture: shoot

## Tech Stack

- Engine and rendering: Three.js
- Tooling: Vite
- Testing: Vitest
- Language: JavaScript ES modules

## Quick Start

Requirements:
- Node.js 20.3+

Install and run:

```bash
npm install
npm run dev
```

Build production bundle:

```bash
npm run build
npm run preview
```

Run tests:

```bash
npm run test
```

## Project Structure

- src/core: game bootstrap, renderer, physics, input, runtime tuning, arena config
- src/entities: player, bots, rockets, cloud monster
- src/systems: combat, weapon logic, particles, scoring, effects, AI helpers
- src/ui: HUD, pause menu, start flow, respawn and overlays
- public: static assets and runtime JSON defaults
- scripts: model generation and compression helpers
- tests: gameplay and system-level tests

## Tuning and Game Feel

Two JSON files in public are central to balancing:

- public/game-tuning.json: movement, damage, cloud behavior, audio and pacing values
- public/arena-config.json: arena dimensions, shape, texture and round defaults

In development mode, the game can persist runtime adjustments for rapid balancing loops.

## Developer Tools

- Toggle dev UI: press `F9` / `F10` (available in development builds only; the dev UI is disabled in production).
- What the dev UI exposes:
	- **Runtime Tuning panel** — adjust flight speed, bot speed, shot power, cloud aggression, audio styles, master volume and other balance values in real time.
	- **Arena Editor & Preview** — edit arena shape, dimensions, textures, trail length and visual/collision offsets and preview changes instantly.
	- **Tuning save** — when running the dev server, saved tuning can be persisted back to the project's JSON defaults (used as the project's default tuning when deployed).

Notes:
- Changes saved from the dev UI can be written to the development server and, if committed/deployed, become the defaults used by production builds.
- In production, the server-side save is disabled; users can still store per-browser overrides in `localStorage` (these localStorage overrides persist only for that browser/profile and survive reloads).

## Performance Notes

The project includes practical optimizations for browser play:

- instanced particle rendering
- reusable vector pools to reduce allocations
- lightweight HUD overlays and efficient updates
- camera and FX scaling paths for smoother frame time

## Contributing

Contributions are welcome.

Recommended flow:

1. Fork the repo
2. Create a feature branch
3. Keep commits focused and small
4. Add or update tests for behavior changes
5. Open a pull request with before/after notes

When changing gameplay values, include short rationale and reproducible scenarios.

## Roadmap Ideas

- more arena variants and biome themes
- improved bot personalities and tactical diversity
- replay and highlight capture tools
- optional ranked rulesets and presets
- accessibility improvements for readability and input comfort

## Origins & Credits

- Built for [#Vibejam](https://x.com/hashtag/Vibejam) 2026, organized by @levelsio — https://x.com/levelsio
- Released as part of [#ossvibejam](https://x.com/hashtag/ossvibejam), organized by @nicoletteduclar (https://x.com/nicoletteduclar) and @wavedash (https://x.com/wavedash)
- Development assisted by GitHub Copilot Chat in VS Code.
- 3D models were produced using agent-assisted workflows and optimized for an older desktop; the developer pushed the project to make the most of the hardware available during development.
- Inspirations: the game's aerial mechanics and fast tempo draw inspiration from classic arena shooters — notably Nexuiz's space maps with jump ramps and floor-shot boosts — and many hours spent playing Quake and Quake 3 Arena.

## License

MIT. See LICENSE.
