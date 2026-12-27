# Downhill Racer: plan

A free-ride downhill skateboarding game for the desktop browser. One long Nordic
descent at dusk, from snowy summit to fjord, where the reward is holding speed cleanly.

Revised 2026-12-24 after three adversarial reviews (rendering, game design, execution).
Numbers marked * are starting values to be corrected by testing.

## Decisions

| Topic | Choice |
|---|---|
| Platform | Desktop browser: TypeScript, Vite, Three.js pinned at 0.188.0 |
| Renderer | `WebGPURenderer`, shaders in TSL only. Its built-in WebGL2 mode is a reduced-effects tier, not a performance rescue |
| Mode | Free ride with flow score and personal best; no opponents or traffic |
| Run | One hand-shaped descent, about 6 km, 4:00-4:45 |
| Handling | Arcade with depth |
| Risk | Cliffs and guardrails (speed wobble is switched off after play-testing: `wobble.enabled` in `tuning.ts`) |
| Look | Stylized realism; dusk deepens into blue twilight on the way down |
| Effects | Strong, individually adjustable, with a comfort preset |
| Assets | Terrain, sky, snow and effects in code; free rigged rider and scanned rock/asphalt textures. User approves each download |
| Sound | Wind and wheels first; subtle music that swells with flow |

Assumed: keyboard and gamepad, single player, best score saved in the browser.

## The ride

| Move | Input | Good for | Cost |
|---|---|---|---|
| Tuck | W | Top speed | Weak cornering (0.6 g*) |
| Carve | A/D, no W | Cornering (1.25 g*) | More air drag |
| Air-brake | S | Firm slowing (0.5 g*) | Loses flow |
| Drift | Space + A/D | Like drifting a car: tight corners (3.3 g*) with speed kept, flicks side to side, sparks | Scrubs speed on straights (0.3 g*) and when entering above about 100 km/h. S while drifting is a handbrake: tighter line, some speed lost. Pulls you back in when you run wide, and slides along walls instead of crashing; never spins out |

- **Hard drift (board and car):** hold Space and keep steering into a tight bend (under about 75 m radius) and the drift digs in: far more grip, more angle, and it sheds
  speed only when coming in too fast. `hard` in `tuning.ts`, `digIn` in `sim.ts`. Settings has three drift sliders (`tight`, `angle`, `keep`, 50-150%), read live by both racers. All settings share one scoreboard.
- **Boost, two phases:** leaving a drift fires a burst once the bend opens (longer drift, longer burst; a near miss gives a short one).
  Holding the tuck for 1.5 s above 95 km/h reaches full flight until you leave it. Touching anything or braking ends both. Numbers in `tuning.ts`.
- **Momentum, the level above boost:** fills with fast clean riding, drifts and near misses. Full opens the top level (more push, less drag, more grip;
  no speed cap, only air drag; ice-blue speed, air trails, wider view). Braking, riding slowly or touching an edge drains it, and it closes below 45%, so it is won and lost several times a run.
- **Core decision:** how late to leave the tuck, and how fast to enter the drift, for the next corner.
- **Also:** R restarts instantly, Esc pauses, gamepad equivalents. Lean ramps in over 0.15-0.25 s* on keyboard. First-run prompts teach each move.
- **Downhill pull:** 2.5 times* real gravity along the slope. With real gravity a full tuck on a 9% road tops out near 81 km/h, too slow for this run.
- **Start:** two or three pushes to about 38 km/h, on a 20% drop-in (`DROP_IN` in `src/core/road.ts`, both tracks): the first 180 m or so, easing into the usual grade by about 240 m. The road after it does not move. Changing it means baking both terrains and the replay again.
- **Rail scrape:** sparks, lost speed and flow.
- **Crash:** tumble of at most 1.2 s, quick fade, then already rolling at 60% of section speed (at least 45 km/h), clear of the next corner. Back above 70% of section speed within 5 s.

**Flow score**
- Points bank per metre, not per second, times a x1-x5 multiplier. Speed counts only above 70% of the section target.
- Drifts score once per corner, inside corner zones only, graded on speed kept, how much of the bend was drifted, and line.
- Near misses count under 0.6 m and above 70 km/h, once per object or per 50 m of rail.
- A crash resets the multiplier, never the banked points.

**Reasons to go again:** section splits against personal best, practise from any
section, 8-10 one-line goals, and 2-3 optional risky lines.

## The descent

| Section | Length | Grade | Min. radius | Target avg | Scenery and feeling |
|---|---|---|---|---|---|
| 1. Summit | 0.8 km | 20% drop-in, then 8-9% | 80 m | 55 km/h | Snow walls, last orange glow; learn and build speed |
| 2. Open sweepers | 1.4 km | 9% | 100 m | 90 km/h | Wide valley, first big reveal, first full tuck |
| 3. Cliff traverse | 1.3 km | 9-10% | 80 m | 95 km/h | Rail one side, rock the other; highest sense of speed |
| 4. Hairpins | 1.2 km | 9% | 22-25 m | 88 km/h | 3-4 splayed hairpins; drifts and sparks |
| 5. Fjord run | 1.3 km | 9-10%, flat for last 150 m | 130 m | 110 km/h | Dark water, village lights; top speed, finish |

Total 6.0 km, about 4:26, about 550 m of drop.

**Readability rule:** corner direction and both road edges readable 3.5 s ahead in every
section, including the dark ones. Solid white edge lines; reflector posts every 25 m on
straights and 8-10 m in bends, brightening as dusk falls; arrow boards on bends under
60 m radius; village lamps on the last bends.

## Making speed felt

In priority order. The first three do most of the work; screen effects only amplify them.

1. **Things passing close by:** rail posts, reflector poles, dashes, cracks, snowbanks and rock at regular spacing.
2. **Chase camera:** 1.5-1.7 m high cruising, 1.2-1.3 m in a tuck, 3-4 m behind, stepping to the inside of the next bend and up a little so the rider never hides the turn, and looking 1-1.5 s ahead. It must see over the 0.75 m rail; 0.5 m is for photo shots only.
3. **Sound:** a soft, subtle wind leads. Wheels and passing posts are barely there (the hum was tiring in play). Quieter beside rock. The drift roar is the main gameplay cue.
4. **Widening view:** 70 to 90 degrees horizontal (43 to 59 vertical, which is what Three.js uses), at most 8 degrees per second, moving closer as it widens so the rider keeps their size.
5. **Motion blur:** along true motion, same strength at any frame rate; rider, horizon and the road beyond 40 m stay sharp.
6. **Shake:** rotation only, under 0.3 degrees, no vertical bob. Camera roll at most 6 degrees.
7. **Contrast:** brief calm, wide views between tight sections, so speed registers again.
8. **Accents:** glove sparks with road glow, blowing snow streaks, jacket flutter, slight edge darkening. **Things rushing past:** four avalanche galleries with lamps, snow poles, road studs, tar seams, street lamps (`src/corridor/rush.ts`, `src/core/galleries.ts`) and flying ice with true depth (`src/speed/spindrift.ts`). Gallery light only ripples: hard pools would flash near 3 times a second. **Camera:** low, springs back on every surge, widens up to 111 degrees in a boost. **Window edges:** outward blur and thin streaks from about 45 km/h, full near 110; centre and rider stay clear; follows the blur setting.

**Comfort:** separate controls for blur, shake, roll and view widening, plus a comfort
preset offered on first launch and chosen automatically when the system asks for reduced motion.

## Making it look impressive

1. **Light and color:** warm horizon strip against cold blue shadow, with exposure and color set per section.
2. **Depth:** haze computed in each material; each ridge paler and bluer than the one in front.
3. **Road surface:** grain, cracks, tar seams, worn paint, meltwater patches. Fine detail lives in mipmapped textures, never only in shader noise, or it will shimmer.
4. **Mountains:** eroded ahead of time around the finished road, then snow by slope, height and hollows.
5. **Composed views:** the camera rises to about 1.8 m and eases back at 4-5 reveals, with gaps in the rail.
6. **Sparks as light:** they light the asphalt, glove and jacket.
7. **Sharp against blurred:** as in the reference photos.

Not doing: dense forests, volumetric clouds, ray tracing, screen-space reflections
(puddles sample the sky instead), cascaded shadows.

**Visual checks:** about 10 fixed camera spots compared with the photos in `reference/`,
greyscale shots for readability, and short frame sequences to catch shimmer.

## Architecture

**Shared contract, delivered as typed, working code before any agent starts**

| Piece | Owner | Purpose |
|---|---|---|
| `RideState` | Ride writes | Previous, current and interpolated rider values |
| `RoadQuery` | Main | Position, width, surface, grip, edge type and clearance at any point; the only collision source |
| `EventQueue` | Main | Scrape, impact, crash, respawn, slide start/end, post passed, section entered, finish |
| `Atmosphere(progress)` | Landscape | Sun, sky, haze, exposure and color, read by everyone |
| `src/render` | Main | Renderer, effect order, exposure. Agents never add a pass |
| `Settings`, `Input`, `GameState` | Main | Menu, riding, crashed, paused, finished |
| Replay file | Main | Recorded ride, so other agents do not wait for physics |

- System lifecycle: `init, fixedUpdate, update, reset(reason), resize, dispose`. A teleport also clears blur history, camera lag, particles and sound.
- Fixed-step seeded physics, interpolated rendering.
- **Effect order:** depth/normal/motion, half-resolution ambient occlusion, scene, temporal antialiasing, custom motion blur, bloom, color grade, dither last.
- **Motion blur is ours,** not the Three.js one, which treats motion vectors as screen offsets (wrong length and vertical direction) and ignores depth.
- **Road to terrain:** everything within 30-40 m of the road is one "corridor" mesh owned by one agent. It shares the road's edge vertices and drops a skirt below the coarse far terrain.
- **Large distances:** road in 100-200 m chunks with local origins, world origin shifted about every 500 m, reversed depth buffer.
- **Shadows:** terrain light baked; one small shadow map following the rider.

**Targets at 1440p output, scene drawn at 65-75% and upscaled**

| Item | GPU ms* |
|---|---|
| Terrain, sky, water | 3.0 |
| Road and props | 2.5 |
| Rider, sparks, shadow | 1.7 |
| Ambient occlusion | 1.2 |
| Antialiasing and upscale | 1.0 |
| Motion blur | 1.2 |
| Bloom, grade, dither | 0.9 |
| **Total** | **11.5 of 16.6** |

**Stress test result, 2026-12-24 (Apple M5, headless Chrome, 2560x1440):** WebGPU passes.
About 950k triangles, 5,000 instanced props, a skinned stand-in rider and all effects took
6.6 ms GPU at 70% scale and 7.1 ms at 100%. Ambient occlusion costs about 2.2 ms and motion
blur about 0.9 ms. WebGL2 mode read 21-27 ms, so it needs fewer effects. Always time with
`UNCAPPED=1 node tools/stress.mjs`; at a capped 60 fps the readings are misleading.
Not yet tested: Safari, a visible window, long runs with heat.

CPU under 6 ms, under 300 draw calls, about 25 materials all warmed behind the loading
screen, download under 25 MB, playable within 8 s, no frame over 33 ms after the start.

## Realism pass (2026-12-24)

Scanned rock, snow, gravel, asphalt and cloth are on the whole road (`src/render/surfaces.ts`, `groundSurface` in
`src/landscape/ground.ts`). Cliff pieces, boulders, stones, grass and stalks stand only between 2080 m and 2720 m
(`DRESSED` in `src/corridor/props.ts`) until the user approves the look; then widen that range and re-measure.
Graphics quality: Low, Medium, High (`QUALITY` in `src/core/settings.ts`). Sources: `ASSETS.md`.

## Cartoon look (2026-12-24)

A second drawing style over the same snowy dusk: ink outlines, two flat tones on the rider, painted scenery, sunbeams, comic speed lines
(`src/render/cartoon.ts`). Switched in Settings and on by default while the user tests it (`cartoon` in `src/core/settings.ts`).
`&look=real|cartoon` picks one for screenshots and timing. Materials that should not be outlined write 0 as the fourth velocity value.

## The 86 (started 2026-12-24)

A second vehicle, picked in the start menu (`vehicle` in settings, `&drive=86` for tools), with its own records and ghost (`fjord.86`).

- **Physics:** `src/ride/car.ts` writes the same `RideState` as the board: `tuck` is the throttle, `slideAngle` the drift angle, `multiplier` the combo.
  Balanced drifting: a tap of the handbrake (or brake while turning in) starts it, throttle keeps it, steering sets the angle. It never spins.
- **Model:** `src/car/body.ts`, built in code from the user's pictures. `LETTERING` is off because the game is public: the badges and door text are not ours.
- Paint: `src/car/paint.ts`. Gloss mirrors the sky; the windows are opaque panels whose shader works out the cabin behind them (seats, driver, light through the far windows), so nothing see-through is drawn. `KIND` marks glass and lamp parts.
- Tyre smoke and skid marks: `src/car/tyres.ts`, on both tracks, driven by how hard the tyres slide (`scrub`).
- **Still to do:** sparks, engine and tyre sound (it uses the board's sounds for now), headlight glow on the road.

## Build phases and subagents

**Status, 2026-12-24:** phases 0A and 0B are done and merged; the 10-second stretch is started. Next: Gate 1, the user
plays it, then finish the stretch for Gate 2. Measured at 1440p in headless Chrome: 9-10 ms GPU median at five spots,
steady 60 fps over a 25 s live ride, production build 7.7 MB.
Known issues: near-black rock face near s=2200 and the first hairpin; jagged lip behind the first hairpin (s=3520);
417 draw calls at the summit with a ghost (target 300).
The game shell is in: title over a live ride, first-run hints, pause, settings, score and pop-ups, start and finish gates, results with splits, saved bests, and a ghost of the best run (15 frames a second, about 290 KB in browser storage, live gap on screen).
Since play-testing: drift, two-phase boost, momentum level, galleries. A clean scripted run is now about 3:02, top 185 km/h; GPU median 10-12 ms.

**Phase 0A: contract (main session, serial).** Git, project setup, renderer stress test,
shared contract, road spline and corridor table, screenshot script.

**Phase 0B: foundation (four agents at once, plus main).**

| Who | Work |
|---|---|
| Agent | Ride physics on the grey-box road, with tests |
| Agent | Terrain bake: coarse terrain, carve road, erode around it, export |
| Agent | Generated sound, driven by the replay file |
| Agent | Rider: 2-3 candidate models with licences for approval, then five poses in code on a turntable page |
| Main | Render pipeline, motion blur, corridor and lighting for the 10-second stretch |

**Gate 1: the user plays the grey box** for five minutes. A person finishes in
4:00-4:45, reaches 115 km/h, and never drops below 45 km/h without a mistake.

**Gate 2: the user approves the 10-second stretch** of the cliff traverse. Its code is
production code. It is saved as golden screenshots and a one-page style sheet.

**Phase 1: six agents at once.** They extend approved work; they do not rebuild it.

| Agent | Folder | Delivers | Automatic gate |
|---|---|---|---|
| Ride | `src/ride` | Wobble, collisions, crash, score, goals | Scripted driver finishes; same inputs give same run; rail-hugger, slide-spammer and slow-roller bots score under 50% of a clean run |
| Rider | `src/rider` | Pose blending, helmet, gloves, jacket, board, tumble, sparks | Feet and hand within 2 cm of targets in all five poses |
| Landscape | `src/landscape` | Far terrain, fjord, sky, dusk progression | Within budget; all camera spots captured |
| Corridor | `src/corridor` | Road, rails, posts, rock walls, snowbanks, lights for all sections | No gaps, checked every metre; within budget |
| Speed | `src/speed` | Camera, view widening, shake, blur tuning, comfort | Height and view hit set values at set speeds; comfort preset works |
| Sound + UI | `src/audio`, `src/ui` | Full sound, music, HUD, menus, results | Every event has its sound; clean pause and reset |

A reviewer or the main session makes the visual judgement, never the agent that built it.

**Working rules for agents**
- Own git worktree, branch and port (5181-5186). No new dependencies; shared changes go through main.
- Still screenshots at 1280x720 only, queued by a lock file. Performance is measured by main alone, one browser at a time; six at once made frames about five times slower in testing.
- Screenshots use full Chrome and fail unless WebGPU is really active.
- Main merges at the halfway point and at the end.

**Phase 2: integration (main session).** Full runs, conflicts, performance.

**Phase 3: three read-only reviewers at once.** Visuals against the photos; performance; gameplay and bugs.

**Phase 4: tuning with the user.** Play, react, adjust.

## Main risks

| Risk | Response |
|---|---|
| No free model comes with skateboard poses | Pose in code; hide the generic body under helmet, gloves and jacket. Fallback: fully suited figure from simple shapes |
| Effects too slow together | Stress test in phase 0A, budget above, lower scene scale in rare steps |
| Blur halo around the rider | Reject blur samples by depth and rider ID |
| Stacked hairpins break the terrain | Splayed legs, corridor mesh, few hairpins |
| Hitches at top speed | Warm every material before the start |

**If it runs long, cut in this order:** music swell and jacket flutter; gamepad; meltwater
detail; tumble animation; village detail; hairpins; run length down to 3 km.
**Never cut:** handling, close objects, camera, wind sound, dusk light, rider silhouette.

## Later

Alpine tunnel and Sierra golden-hour roads, traffic, endless mode, mobile.

## Rival and realistic look (2026-12-26)

- Rival (`src/ride/rival.ts`, drawn by `src/rider/rival.ts`): a second racer with the same physics and a scripted pilot. "Race against" on the title screen and in settings picks No one, Ghost or Rival (default): never both (`opponent` in `settings.ts`). There are no levels. The rival tries to be 30 m ahead and gains up to 3 m/s along the road when short of that, plus up to 16 m/s more when the player is 12 to 90 m in front; when far ahead it eases off by up to 10 m/s2. The extra pull and the easing off stop over the last 450 m, the 3 m/s does not. With the car, the rival drives a yellow RX-7 (`src/car/fd.ts`, shared parts in `src/car/parts.ts`); on the longboard they are a longboarder. `?rival=1` in debug addresses, nobody by default there.
- Everything below is in the realistic look only; the drawn looks keep their own light. `&fx=` lists the effects to keep on: `ao,air,wet,taau,blur,bloom`.
- `render/light.ts`: light and reflections from the whole sky (a small full-range cube map, made again as the evening goes on), and two shadow maps, a sharp one round the racers and a 150 m one ahead, both softer the further a shadow falls. The two are multiplied, so `mountainShadow` takes a root.
- `render/air.ts`: light shafts cut by the wide shadow map, and a glow round lamps and headlights. Thick under trees, thin in the open, where it only washes the view out.
- `render/mirror.ts`: the scene drawn small from below the road for wet asphalt (`wetness`): Tokyo Pass throughout, melt on the fjord, damp on the bridge. It uses the same three-picture format as the main pass on purpose: any other format compiles every material twice. Off on Low.
- `render/detail.ts`: bumps, colour and roughness from the scans for bark, wood, concrete, stone and paint.
- Every picture the effects read must be asked for before the first frame (see the `normal` line in `pipeline.ts`), for the same reason.
- Cost at 2560x1440 on Medium: 2 to 5 ms a frame more than before.
- Then trimmed (`trim` in `render/light.ts`): give small things `userData.reach` in metres. They are not drawn beyond it, and never in the wide shadow map or the reflection; nothing beyond 125 m is reflected except single large pieces. Blossom Road went from 6.1 to 3.2 million triangles a frame. Time a change like this by switching it on and off inside one running game: separate runs vary too much with what else the computer is doing.
- Headlights point along the car's nose (`lightAim` in `corridor/contact.ts`), so they swing with a drift; the longboarder's head torch looks down the road.

## Second track: Golden Gate

Hawk Hill to San Francisco at sunset, 6.2 km: Redwoods, Hawk Hill, Headlands, Switchbacks, then out onto the Golden Gate Bridge, with the finish line half way over (`road.finish`). Works with both vehicles, each with its own best run and ghost (`bay.mid`, `bay.mid.86`).

- Best times: `src/core/scoreboard.ts` keeps, for each racer on each track, the ten fastest runs and the fastest time through each area, with dates. Areas count even if the run is abandoned.
- Fireworks go up over the last 950 m of every race (`RACE_SHOW` in `src/core/show.ts`, drawn by `src/life/fireworks.ts`, heard in `audio/graph.ts`); the bridge finish then switches to its own show.
- On the pass the longboarder wears a school shirt, dark trousers, belt, watch and white sneakers, with bare head and hands (`SCHOOL` in `src/rider/figure.ts`, colours in `flatPaint`), after two pictures from the user. Drift sparks come from under the board there, not the hand.
- Beside a rail or wall the rider slides standing in a crouch (`roomBeside`), the board is drawn clear of the steel (`keepOff`, both in `src/rider/motion.ts`), and the camera turns to keep whoever is out at the edge in the picture. Looks only: the ride itself is unchanged.
- Manga: scenery outlines travel in the picture's fourth channel, past the screentone, and are printed last as solid thin lines: black on light parts, scratched out in white on dark ones. Pale leaves get a light dot sheet in their shade.
- Watercolor look (`src/render/watercolor.ts`, setting `cartoon: 3`, `&look=watercolor`): the cartoon's flat tones as thin washes on white paper, after two pictures from the user. Pigment blotches are fixed to the world, not the screen; pigment pools along borders; thin broken pencil lines (`inked(..., pencil)`); painted right to the edges (the user did not want a border); no bloom. Menus and numbers turn dark on paper (`.wash` in `style.css`).
- Manga look (`src/render/manga.ts`, setting `cartoon: 2`, `&look=manga`): the cartoon's flat tones and ink outlines, turned into print: three greys of dotted screentone, foliage in solid black, brush strokes that run with the motion. It has no blur or bloom; the strokes stand for speed. The road, car and tyre smoke draw their own strokes, and the road marks itself with 0.75 as the fourth velocity value. Noise comes from one small sheet made at start, not `mx_noise_float`, which cost 3 ms a frame. Sound-effect letters are in `src/ui` (`shout`).
- Tokyo Pass (`src/pass`, terrain from `tools/shape-pass.ts`): an evening run in five areas, each with its own light from sunset to night (`PASS` in `atmosphere.ts`): Lantern Shrine, Blossom Road (red pagoda against the great peak), Stacked Hairpins (blue-hour mist), Tokyo Overlook (night, the giants), Bamboo Valley (bamboo grove and evenly spaced stone lanterns, `bamboo.ts`). Laid out like Irohazaka from the user's map: run in, one zigzag, six stacked bends and four quick ones, open traverse facing the giants, four more bends, fast way out. 6.2 km, 716 m of drop, 16 hairpins, 6-15% slopes that keep changing. Records key `pass.iroha`. The camera looks up towards level on this track (`FALL` in `camera.ts`) so the drop shows. Scenery positions are metres along the road: move them when the road changes. `track.night` turns on the moon, stars and headlights. Two original giants fight over the city in a 14 s loop (`BOUT` in `src/core/show.ts`, shared with the sound). `&clock=` jumps to a moment of it; `__look(from, to, fov)` takes close-ups in shot mode.
- Things to spot (`src/life`, both tracks; places in `places.ts`): cows on the headlands, hikers in the redwoods, a snowman and a waving local on the fjord. Drawn only while near.
- Waterfall: `src/bay/falls.ts`, on the outside of the bend at 418 m. It keeps its own clearing in the trees.
- Bridge finish: a second after the line `src/speed/camera.ts` swings round the rider; fireworks are `src/bay/fireworks.ts`, timed by `src/core/show.ts`, which the sound shares. Results wait 9 s, or Space.

- `src/core/track.ts` says what differs between tracks. One page holds one track; picking another in the menu saves the choice and loads the page again. `?track=bay` picks it without saving.
- Heading 0 is south, west is +x, so the sun sets over the Pacific on the right and the city lies ahead. Distances are squeezed, directions are true.
- Land: `tools/shape-bay.ts`, baked with `TRACK=bay node tools/bake-terrain.ts` into `public/data/bay.bin`. Run it again whenever the road changes.
- Scenery only this track has: `src/bay` (redwoods, ferns, cypress, light shafts, tall grass and poppies, bridge, city, boats, fog banks). All built in code, no downloads. Grass follows the graphics quality setting.
- Fog: the low layer over the strait is part of the shared haze in `src/render/sky.ts` (`fogAmount`, `airAmount`), skipped while both ends of a line of sight are above 125 m; `src/bay/fog.ts` adds banks standing out of it. The bridge deck stays above it up to the finish.
- The rider dresses for the weather: T-shirt, bare arms, sunglasses, hip pack and red helmet here, winter jacket on the fjord (`SUMMER` in `src/rider/figure.ts`).
- `road.span` is the stretch on the bridge: no ground, no roadside strip, barriers 6.4 m from the centre line.
- Tests run on the fjord unless they set `TRACK`; `src/bay/bay.test.ts` covers this track.
- Title screen (`src/ui/index.ts`, `src/ui/backdrop.ts`): up before the game has loaded, over a still picture of the track, with the share loaded in the Ride button; pressing it early starts the run once ready. Every change of track, vehicle or style fades to a still, happens behind it, then fades back. Arrow keys or WASD move through it. A track is still a page load (`?track=`). The stills are in `public/title`: run `node tools/title-pictures.mjs` after changing the scenery at a track's `demo` spot or a drawing style.
- Vehicle and style belong to each track: defaults in `track.ts` (`start`), the player's changes under `downhill.setups` (`setup`, `keepSetup` in `settings.ts`).
- Ghosts that come with the game: `public/data/ghost-<track key>.<vehicle>.json`, listed in `track.ts` (`ghosts`). Raced until the player has a run of their own (`Records.rival`). Only Tokyo Pass with the AE86 has one. A new track key needs a new file.
- Menu order is `MENU` in `track.ts`; `TRACK_IDS` is the saved numbering and must not change.
