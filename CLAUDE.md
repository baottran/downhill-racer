# Downhill Racer

Read `PLAN.md` for the design. `src/core/types.ts` is the shared contract; read it before writing any system.

- **Ownership:** each system stays in its own folder. `src/core`, `src/render`, `src/main.ts`, `package.json` and `tools/shot.mjs` belong to the main session. If you need a change there, describe it in your report.
- **Imports:** use `.ts` extensions. No enums, namespaces or constructor parameter properties (Node runs these files directly). `src/core` and `src/ride` must not import three.
- **Shaders:** TSL only, no raw WGSL or GLSL. For noise and textures use `worldPos` from `src/render/sky.ts`, never `positionWorld`: the world is shifted to stay near the camera.
- **World objects:** add them to `view.world`, never to the scene. Give rider and board materials `mrtNode = keepSharp`.
- **Randomness:** seeded only (`rng` in `src/core/noise.ts`).
- **Three.js is 0.188.0 and newer than most examples online.** Check `node_modules/three/src` when unsure.
- **Checks:** `npm run typecheck`, `npm test`, `PORT=<yours> node tools/shot.mjs name "s=2700&speed=28&shot=90&hud=0"` then look at `shots/name.png`.
- **Frame timing:** only the main session measures it, with nothing else running.
