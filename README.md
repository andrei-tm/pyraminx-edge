# pyraminx-edge

Simulator and optimal solver for the **Pyraminx Edge**, made to help me solve it for the first time and discover new algorithms.

**Live:** https://andrei-tm.github.io/pyraminx-edge/

![Screenshot](screenshot.png)

## Features

- **3D view** – drag to look at any side; every turn is animated.
- **Enter your own puzzle** – pick a color and click stickers on the unfolded map (or on the 3D puzzle). Each color's shade can be changed with a color picker, so it matches your real puzzle. Colors and state are saved in the browser.
- **Solve only part of the puzzle** – blank stickers are ignored by the solver. Leave the corners and centers blank (one click each) to practice the edges only, or color just the pieces you care about on your own puzzle.
- **Optimal solver** – a bidirectional breadth-first search in a Web Worker finds the shortest solution (at most 17 turns), and you can play it step by step. Colorings that cannot be reached by turning are reported.
- Keyboard: `R`, `U`, `Y` (with `Shift` for the reverse turn), `Ctrl+Z` to undo.

## Notation

| Turn | Name           | What moves                                     |
|------|----------------|------------------------------------------------|
| `R`  | Right up       | the right face and the strip next to it        |
| `U`  | Top turn right | everything above the bottom layer              |
| `Y`  | Turn right     | the whole puzzle                               |
| `X'` |                | the same turn the other way (= `X` twice)      |

## Project layout

- `src/puzzle.js` – state, the three move permutations (unchanged from the first version) and the geometry derived from them.
- `src/solver.js` – solver (module and Web Worker).
- `src/app.js`, `src/index.html`, `src/styles.css` – the interface.
- `test/verify.mjs` – checks that the 3D geometry matches the move permutations and that the solver works: `node test/verify.mjs`.

No build step: GitHub Pages serves the files as they are. To run locally, serve the repository folder (for example `python3 -m http.server`) and open `http://localhost:8000/`.
