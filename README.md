# AEON

AEON is a minimalist, endless loop-building puzzle game. Rotate conduits on a grid to close energy loops, earn Resonance, unlock new tile types, expand the board, and discover the anomalies that appear as the continuum evolves.

Live site: [aeon-sable.vercel.app](https://aeon-sable.vercel.app)

## Highlights

- Endless loop puzzle built on a 10x10 grid with 6x6, 8x8, and 10x10 playable tiers.
- 8 epochs, 66 achievements, and persistent progression saved locally.
- Gold conduits, quantum-entangled twins, phase morphers, catalyst prisms, gravity wells, and temporal echoes.
- Toroidal edge wrapping at the final matrix size, with visual seam cues and wrapped loop trails.
- Aeon Constellations: nearby loop centroids form stars, and three linked stars bloom into bonus Resonance and a gold tile.
- Fast Continuum Snap loop animation with optional afterimages, chromatic tracers, and speed layers.
- Responsive desktop and mobile controls, including single-tile touch feedback and tap-up rotation.
- Light minimal and glassmorphism themes, an ambient 3D backdrop, and a Continuum Archive with analytics.

## Controls

| Action | Desktop | Mobile |
| --- | --- | --- |
| Rotate clockwise | Left click | Tap |
| Rotate counterclockwise | Right click or Shift + click | Not available |
| Mute / unmute | `M` | Sound button |
| Fullscreen | `F` | Fullscreen button |
| Open / close Archive | `C` / `Esc` | Archive button |

## Run Locally

There is no build step or package installation. Serve the folder as static files:

```powershell
python -m http.server 8080
```

Then open `http://localhost:8080`.

Any static file server works. Opening `index.html` directly may also work in some browsers, but a local server is recommended so browser storage and assets behave consistently.

## Project Structure

| File | Purpose |
| --- | --- |
| `index.html` | Application shell, HUD, controls, and Archive modal markup. |
| `styles.css` | Layout, themes, cursor, responsive rules, and UI animations. |
| `main.js` | Input handling, HUD sync, Archive rendering, audio controls, and the main loop. |
| `game-core.js` | Board rules, loop detection, scoring, progression, achievements, and save data. |
| `renderer.js` | Canvas rendering, tile animation, loop effects, seams, constellations, and touch feedback. |
| `audio.js` | Procedural Web Audio sound effects. |

## Save Data

Progress is stored in `localStorage` under `aeon_continuum_save_v1`. The save includes the board, Resonance, discoveries, counters, recent loop history, echoes, constellation stars, and board tier. Legacy 6x6 saves are migrated automatically.

Use the Reset Continuum control in the Archive to start over.

## Deployment

The project is deployed as a static Vercel site. To deploy elsewhere, publish the repository root as-is; no build command is required.

For Vercel, import the repository and use the default static settings. Pushing to `main` triggers an automatic deployment.

## Browser Support

AEON targets current evergreen browsers with support for Canvas 2D, Pointer Events, Web Audio, `localStorage`, and the Fullscreen API. Mobile play is optimized for touch input and portrait layouts.

## License

No license has been specified for this repository.
