# River Cleaner

A 2D HTML5 Canvas game built with vanilla **HTML**, **CSS**, and **JavaScript**.

## Project Structure

```text
.
├── index.html      # Game shell, canvas element, HUD, and overlays
├── css/
│   └── style.css   # Responsive layout, HUD, and overlay styling
├── js/
│   └── game.js     # Game engine, responsive DPR canvas, loop, and entities
└── README.md
```

## Phase 1 Features

- **Game Engine**: State machine (`menu`, `playing`, `paused`, `gameover`) in `RiverCleanerEngine`.
- **Responsive Canvas**: Scales automatically to the viewport with `devicePixelRatio` support.
- **Game Loop**: Clamped delta-time `requestAnimationFrame` loop.
- **Gameplay**: Steer the cleaner boat with Arrow keys, WASD, or touch/drag to scoop up drifting bottles, cans, and bags before they damage the river's health.
- **HUD & Persistence**: Live score, best score (`localStorage`), river health bar, and pause/restart controls.

## Running Locally

Open [index.html](index.html) directly in a browser, or serve the folder with any static server.
