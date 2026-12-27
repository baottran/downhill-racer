# Downhill Racer

A downhill racing game for desktop browsers. Take a longboard or an AE86 down three mountain roads, drift through the bends, and race a rival or the ghost of your best run.

![The three tracks, and the manga look](docs/tracks.jpg)

**Tracks:** Fjord (Norway, winter dusk), Golden Gate (San Francisco, sunset), Tokyo Pass (Japan, sunset to night).

**Looks:** realistic, cartoon, manga and watercolor. Each track opens with its own vehicle and look (Fjord: longboard, realistic; Golden Gate: longboard, realistic; Tokyo Pass: AE86, manga). Change them on the title screen, and the track remembers.

## Controls

| | Keys |
|---|---|
| Steer | ← / → or A / D |
| Tuck (longboard) or accelerate | ↑ or W |
| Brake | ↓ or S |
| Drift | hold Space and steer, let go to boost |
| Restart, pause | R, Esc |

A gamepad works too. Best with a recent version of Chrome and a dedicated or Apple graphics chip.

## Run it

Needs Node 24 or newer.

```bash
npm install
npm run dev      # http://localhost:5173
npm test
npm run build    # the finished site, in dist/
```

The build works from any address, including a subfolder.

## Publishing

`.github/workflows/publish.yml` tests and builds every push, and puts `main` on GitHub Pages. In the repository, set **Settings → Pages → Source** to **GitHub Actions** once.

## Credits

Made with [three.js](https://threejs.org). The scanned rocks, snow and road are CC0, listed in [ASSETS.md](ASSETS.md). Everything else is generated in code.
