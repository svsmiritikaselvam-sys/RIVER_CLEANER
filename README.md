# River Cleaner

A colorful 2D HTML5 Canvas game built with vanilla **HTML**, **CSS**, and **JavaScript**.

## Project Structure

```text
.
├── index.html      # Game shell, canvas, main menu, dashboard, HUD, and overlays
├── css/
│   └── style.css   # Responsive design, animations, transitions, and theme
├── js/
│   └── game.js     # Complete game engine, entities, wildlife AI, hazards, audio
└── README.md
```

## Complete Features

- **Main Menu & Navigation**: Custom SVG logo, **Play**, **Tutorial Level**, **Polluted River (Medium)**, **Heavily Polluted (Hard)**, **Dashboard**, **Instructions**, **Settings**, and **Exit**.
- **Player Dashboard (`localStorage`)**: Editable player profile & avatar initials, rank badges, total/best score, coins, waste breakdown (`bottles`, `cans`, `bags`), aquatic safety %, unlocked levels (1–6), completed missions, and progress bar.
- **Colorful 2D River Environment**: Flowing gradients, wave bands, sunlight glints, lily pads with blossoms, mossy shoreline rocks with foam, wooden footbridges, swaying trees/grass/wildflowers, and drifting butterflies.
- **Animated River-Cleaner Character**: Leaning boat, bobbing eco-character in safety vest and cap, animated arms, and an extendable **scoop net** that sweeps toward waste.
- **Smooth Controls & Collision**: Accelerated 2D **Arrow / WASD** movement, drag/touch steering, dual **hull + scoop net** collision detection, and **`E` / `F`** nearby-waste **cleaning pulse** (limited charges by mode).
- **Floating Garbage & Power-Ups**: Plastic bottles, cans, bags, wrappers, cups, and tires with varied sizes and ripple animations, plus **Cleaning Boost**, **Speed Boost**, **Protective Shield**, and **Bonus Coins**.
- **Wildlife & Safety Objectives**: Interactive fish, turtles, and ducklings that flee from your boat/pulse; disturbing them reduces safety points while clean streaks earn bonus rewards.
- **Hazards & Currents**: Floating logs, directional water currents, and dangerous toxic oil slicks in non-tutorial modes.
- **Live HUD & Scoring**: Score, countdown timer, waste counter, river health bar, environmental safety meter, mission progress bar, level-based score multipliers (`1×`–`2×`), time bonuses, and penalties.
- **Audio & Transitions**: Web Audio API synthesized sound effects and gentle ambient flowing river sound (toggleable in Settings), plus smooth overlay fade transitions.

## Controls

- **Move**: Arrow keys, `WASD`, or drag / touch on the river
- **Cleaning Pulse**: `E` or `F`
- **Pause / Resume**: `P` or `Space`

## Running Locally

Open [index.html](index.html) directly in any modern browser.
