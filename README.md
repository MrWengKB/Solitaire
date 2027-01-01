# Solitaire (Klondike)

A clean, touch-friendly digital adaptation of classic Klondike Solitaire with zero external dependencies.

- **Live URL:** https://solitaire.mrwengkb.com

## Features

- **Classic 52-Card Klondike Layout:** Stock and Waste piles on the top-left, four suit Foundations on the top-right, and seven Tableau columns below.
- **Draw 1 & Draw 3 Modes:** Switch between 1-Card Deal (Easy) and 3-Card Deal (Classic fanned Waste pile) in Settings or by tapping the mode badge.
- **Unlimited Stock Recycling & Unlimited Undo:** Cycle through the Stock pile in its original order as many times as needed, and step back freely with Undo (`Z` or `Cmd/Ctrl+Z`).
- **Timer Only:** Tracks elapsed game time without a points-based scoring system, plus local win/best-time stats.
- **Auto-Complete:** Automatically appears once all Tableau cards are face-up and both the Stock and Waste piles are empty, animating remaining cards smoothly to the Foundations.

## Controls

- **Single Tap:** Selects a face-up Tableau card and all cards legally stacked beneath it (strictly selection—never auto-moves).
- **Drag & Drop:** Drag any playable card or Tableau section smoothly across the screen; valid drops snap into place and invalid drops spring back smoothly.
- **Double-Tap:** Double-tap the top Waste card or the bottom-most face-up card of a Tableau column to send it to its matching Foundation (shakes briefly if illegal).
- **Tap Stock:** Deals 1 or 3 cards to Waste, or recycles Waste back into Stock when empty (`Space` on desktop).

## Project Structure

```text
Solitaire/
├── index.html          # App layout, modals, and Google Analytics tag
├── style.css           # Felt-green & gold visual theme (matching 13Points)
├── favicon.svg/png/ico # App icons
├── js/
│   ├── engine.js       # Pure Klondike rules engine (zero DOM dependencies)
│   ├── audio.js        # Lightweight Web Audio API sound synthesizer
│   └── app.js          # Pointer drag-and-drop, animations, timer, and UI
└── tests/
    └── engine.test.mjs # Unit tests for core rules and auto-complete
```

## Local Development & Tests

```bash
# Run engine unit tests
node tests/engine.test.mjs

# Serve locally
python3 -m http.server 8080
```
