// Everything written on the screen: riding display, title, pause, settings and results.
import type { FrameInfo, RoadQuery, System, Vehicle } from '../core/types.ts';
import { opponent, COMFORT, DEFAULTS, keepSetup, QUALITY, quality, setup, type Settings, type SettingsValues } from '../core/settings.ts';
import { areaNames } from '../core/road.ts';
import { when, type BoardData } from '../core/scoreboard.ts';
import { MENU, track, TRACKS, type TrackId } from '../core/track.ts';
import { clock, gap, type Best, type RunResult, type Verdict } from '../core/run-log.ts';
import type { MenuInput } from '../core/input.ts';
import { clamp } from '../core/noise.ts';
import { createBackdrop, picture } from './backdrop.ts';

export type Screen = 'ride' | 'title' | 'pause' | 'settings' | 'results' | 'scores';
/** Nobody (0), your ghost (-1), or the rival (1). */
const FOES = '<button data-foe="0">No one</button><button data-foe="-1">Ghost</button><button data-foe="1">Rival</button>';
/** The drawing style buttons, on the title screen and in the settings. */
const STYLES = ['Realistic', 'Cartoon', 'Manga', 'Watercolor'].map((n, i) => `<button data-style="${i}">${n}</button>`).join('');

export interface UiActions { start(): void; resume(): void; restart(): void; title(): void; settings(): void; back(): void; scores(): void; board(t: TrackId, v: Vehicle): BoardData; pick(v: Vehicle): void; go(t: TrackId): void }
export interface Ui extends System {
  /** Settles when there is a picture to show behind the title. */
  readonly ready: Promise<unknown>;
  /** Share loaded, 0 to 1, or null once the game can start. */
  loading(share: number | null): void;
  show(screen: Screen): void;
  /** `foe`: the rival's finishing time, when there was one. */
  results(r: RunResult, v: Verdict | null, foe?: number | null): void;
  /** `ghost`: the one there is to race, and whether it is the player's own. */
  best(b: Best | null, ghost: { time: number; own: boolean } | null): void;
  /** Seconds behind the ghost, negative when ahead, null without one. */
  rival(gap: number | null): void;
  /** The other racer: seconds and metres they are ahead (negative: behind), null without one. */
  race(gap: number | null, metres: number): void;
  /** Which vehicle's name, keys and tips to show. */
  vehicle(v: Vehicle): void;
  /** Pad steps while a menu is open. */
  menu(m: MenuInput): void;
}

/** Metres per second to miles per hour. */
const MPH = 2.23694;
/** Arrow keys first, then the letters that do the same. */
const UP = '<kbd>↑</kbd>', DOWN = '<kbd>↓</kbd>', SIDES = '<kbd>←</kbd> <kbd>→</kbd>', or = (a: string, b: string) => `${a} <i>or</i> ${b}`;
const GO = or(UP, '<kbd>W</kbd>'), STEER = or(SIDES, '<kbd>A</kbd> <kbd>D</kbd>'), SLOW = or(DOWN, '<kbd>S</kbd>'), SPACE = '<kbd>Space</kbd>', REST = [['<kbd>Esc</kbd>', 'Pause'], ['<kbd>R</kbd>', 'Restart']];
const KEYS = [[GO, 'Tuck to go faster'], [STEER, 'Steer'], [SPACE, 'Hold and steer to drift, let go to boost'], [SLOW, 'Brake, or tighten a drift'], ...REST];
const PAD = 'Controller: right trigger tucks, left trigger brakes, A drifts.';
const CAR_KEYS = [[GO, 'Throttle, and keeps a drift going'], [STEER, 'Steer. In a drift: in for more angle, away to straighten'], [SPACE, 'Handbrake: tap to drift, hold for a hard drift'], [SLOW, 'Brake, or tap turning in to kick the tail out'], ...REST];
const CAR_PAD = 'Controller: right trigger throttle, left trigger brakes, A handbrake.';
const SLIDERS: [keyof SettingsValues, string, string, number, number][] = [
  ['tight', 'How tight it turns', 'Drift', 0.5, 1.5], ['angle', 'How far sideways', 'Drift', 0.5, 1.5], ['keep', 'Speed kept in hard drifts', 'Drift', 0.5, 1.5],
  ['blur', 'Speed blur and streaks', 'Motion', 0, 1.3], ['shake', 'Camera shake', 'Motion', 0, 1.5], ['roll', 'Camera lean', 'Motion', 0, 1.5], ['fov', 'View widening', 'Motion', 0, 1.3],
  ['master', 'Overall', 'Sound', 0, 1], ['effects', 'Wind and board', 'Sound', 0, 1], ['music', 'Music', 'Sound', 0, 1],
  ['quality', 'Graphics quality', 'Picture', 0, 2], ['resolution', 'Sharpness (lower runs faster)', 'Picture', 0.5, 1],
];
/** Shown until the road has been finished once. Metres along the road. */
const HINTS: [number, number, string][] = [
  [2, 60, `Hold ${GO} to tuck and pick up speed`], [75, 175, `Steer with ${STEER}`],
  [300, 440, 'Hold <kbd>Space</kbd> and steer to drift. Let go to boost'], [820, 960, 'Ride fast and clean to fill the bar under your speed'],
  [track.hairpins, track.hairpins + 150, 'Hairpins: hold <kbd>Space</kbd> and keep steering in for a hard drift'],
];

const CAR_HINTS: [number, number, string][] = [
  [2, 60, `Hold ${GO} for throttle`], [75, 175, `Steer with ${STEER}`],
  [300, 440, `Tap <kbd>Space</kbd> and steer into the bend, then stay on ${GO}`], [560, 720, 'Steer away from the bend to straighten up and boost out'],
  [track.hairpins, track.hairpins + 150, 'Hairpins: hold <kbd>Space</kbd> and keep steering in for a hard drift'],
];

export function createUi(parent: HTMLElement, road: RoadQuery, settings: Settings, act: UiActions): Ui {
  const el = document.createElement('div'); el.className = 'ui'; parent.appendChild(el); const backdrop = createBackdrop(parent);
  el.innerHTML = `
  <div class="hud">
    <div class="left"><div class="time">0:00.00</div><div class="section"></div><div class="split"></div><div class="rival"></div></div>
    <div class="race" hidden><b></b><span></span></div>
    <div class="points"><b>0</b><span>×1.0</span></div>
    <div class="pops" aria-live="polite"></div><div class="hint"></div>
    <div class="speed"><b>0</b> mph<div class="gauge"><i></i></div></div>
  </div>
  <section class="menu title" hidden><h1>Downhill Racer</h1>
    <div class="choices">
      <div class="choice"><h2 id="h-track">Track</h2><span class="note place"></span>
        <div class="tracks pick" role="group" aria-labelledby="h-track">${MENU.map((id) => TRACKS[id]).map((t) => `<button data-track="${t.id}"><img alt="" width="360" height="203"><span>${t.name}</span></button>`).join('')}</div></div>
      <div class="choice"><h2 id="h-vehicle">Vehicle</h2>
        <div class="pick" role="group" aria-labelledby="h-vehicle"><button data-ride="board">Longboard</button><button data-ride="86">AE86</button></div></div>
      <div class="choice"><h2 id="h-foe">Race against</h2><span class="note foe"></span>
        <div class="pick" role="group" aria-labelledby="h-foe">${FOES}</div></div>
      <div class="choice"><h2 id="h-style">Art style</h2>
        <div class="pick" role="group" aria-labelledby="h-style">${STYLES}</div></div>
    </div>
    <nav><button class="go" data-do="start"><i></i><span>Ride</span></button><button data-do="scores">Best times</button><button data-do="settings">Settings</button></nav>
    <p class="best"></p>
    <footer><dl></dl><p class="quiet"></p></footer></section>
  <section class="menu pause" hidden><h2>Paused</h2>
    <nav><button data-do="resume">Carry on</button><button data-do="restart">Restart</button><button data-do="settings">Settings</button><button data-do="title">Quit to title</button></nav></section>
  <section class="menu settings" hidden><h2>Settings</h2><div class="sliders"></div>
    <nav class="row"><button data-set="full">Full effects</button><button data-set="comfort">Reduced motion</button><button data-do="back">Done</button></nav></section>
  <section class="menu results" hidden><h2>Finished</h2><div class="sheet"></div>
    <nav class="row"><button data-do="start">Ride again</button><button data-do="scores">Best times</button><button data-do="settings">Settings</button><button data-do="title">Title</button></nav></section>
  <section class="menu scores" hidden><h2>Best times</h2>
    <div class="pick" role="group" aria-label="Track">${MENU.map((id) => TRACKS[id]).map((t) => `<button data-scores="${t.id}">${t.name}</button>`).join('')}</div>
    <div class="tables"></div><nav class="row"><button data-do="back">Done</button></nav></section>`;
  const $ = <T extends HTMLElement = HTMLElement>(q: string) => el.querySelector<T>(q)!;
  const speed = $('.speed b'), gauge = $('.gauge i'), section = $('.section'), time = $('.time'), split = $('.split'), rival = $('.rival'), points = $('.points b'), times = $('.points span'), pops = $('.pops'), hint = $('.hint'), hud = $('.hud');
  let hints = HINTS, screen: Screen = 'ride', best: Best | null = null, hinted = -1, splitAt = -9, wasPoints = '', wasTime = '', wasRival = '', wasRace = '', leading = 0;

  // ---- Settings ----
  const sliders = new Map<keyof SettingsValues, HTMLInputElement>();
  let group = '';
  for (const [key, label, part, lo, hi] of SLIDERS) {
    if (part !== group) { const h = document.createElement('h3'); h.textContent = group = part; $('.sliders').appendChild(h); }
    const row = document.createElement('label'), name = document.createElement('span'), input = document.createElement('input'), out = document.createElement('output');
    name.textContent = label; Object.assign(input, { type: 'range', min: String(lo), max: String(hi), step: key === 'quality' ? '1' : '0.05' });
    input.addEventListener('input', () => { const n = Number(input.value); settings.set(key === 'quality' ? { quality: n, resolution: QUALITY[n].resolution } : { [key]: n }); });
    row.append(name, input, out); $('.sliders').appendChild(row); sliders.set(key, input);
  }
  const styles = document.createElement('div'); styles.className = 'pick styles'; styles.setAttribute('role', 'group'); styles.setAttribute('aria-label', 'Drawing style');
  styles.innerHTML = STYLES;
  { const h = document.createElement('h3'); h.textContent = 'Drawing style'; $('.sliders').append(h, styles); }
  const race = document.createElement('div'); race.className = 'pick styles'; race.setAttribute('role', 'group'); race.setAttribute('aria-label', 'Race against'); race.innerHTML = FOES;
  { const h = document.createElement('h3'); h.textContent = 'Race against (from the next start)'; $('.sliders').append(h, race); }
  let spirit: { time: number; own: boolean } | null = null; // the ghost there is to race
  const bests = () => {
    const ghost = opponent(settings.values) === 'ghost'; $('.results [data-do=start]').textContent = ghost && spirit ? 'Race the ghost' : 'Ride again';
    $('.best').textContent = best ? `Your best here: ${clock(best.time)}, ${Math.round(best.score).toLocaleString('en')} points` : '';
    $('.note.foe').textContent = !ghost ? '' : !spirit ? 'Finish a run first to get a ghost' : `${spirit.own ? 'Your best run' : 'A run to beat'}: ${clock(spirit.time)}`;
  };
  const MOTION = ['blur', 'shake', 'roll', 'fov'] as const, motion = (v: Partial<SettingsValues>) => settings.set(Object.fromEntries(MOTION.map((k) => [k, v[k] ?? DEFAULTS[k]])));

  // ---- Best times ----
  const RACERS: [Vehicle, string][] = [['board', 'Longboard'], ['86', 'AE86']];
  function scores(id: TrackId): void {
    const boards = RACERS.map(([v]) => act.board(id, v)), now = Date.now(), newest = Math.max(1, ...boards.flatMap((b) => [...b.runs, ...b.areas].map((e) => e?.at ?? 0)));
    const cell = (e: { time: number; at: number } | null | undefined, rival: { time: number } | null | undefined) => e ? `<td class="${rival && e.time < rival.time ? 'ahead' : ''}"><b>${clock(e.time)}</b><small${now - e.at < 9e5 && e.at === newest ? ' class="fresh"' : ''}>${when(e.at, now)}</small></td>` : '<td class="none">No time yet</td>';
    const row = (name: string, pick: (b: BoardData) => { time: number; at: number } | null | undefined, kind = '') => `<tr class="${kind}"><th scope="row">${name}</th>${boards.map((b, i) => cell(pick(b), pick(boards[1 - i]))).join('')}</tr>`;
    const heads = RACERS.map(([, n]) => `<th scope="col">${n}</th>`).join(''), most = Math.min(5, Math.max(...boards.map((b) => b.runs.length)));
    $('.tables').innerHTML = `<table><thead><tr><th scope="col">Area</th>${heads}</tr></thead><tbody>${row('Full run', (b) => b.runs[0], 'full')}${areaNames(id).map((n, i) => row(n, (b) => b.areas[i])).join('')}</tbody></table>
      <table><thead><tr><th scope="col">Top runs</th>${heads}</tr></thead><tbody>${most ? Array.from({ length: most }, (_, i) => `<tr><th scope="row">${i + 1}</th>${boards.map((b) => { const e = b.runs[i]; return e ? `<td><b>${clock(e.time)}</b><small>${when(e.at, now)}</small></td>` : '<td class="none"></td>'; }).join('')}</tr>`).join('') : '<tr><td class="none" colspan="3">Finish a run and it will show up here</td></tr>'}</tbody></table>`;
    for (const b of el.querySelectorAll<HTMLElement>('[data-scores]')) b.setAttribute('aria-pressed', String(b.dataset.scores === id));
  }

  // ---- Title screen ----
  // A choice shows at once. A picture fades over the game while the change happens behind it, and only the last of several quick choices is carried out.
  let chosen: TrackId = track.id, look = settings.values.cartoon, car = false, live = false, done = 0, waiting = false, queued: (() => void) | null = null;
  const press = (kind: string, value: string) => { for (const b of el.querySelectorAll<HTMLElement>(`.title [data-${kind}]`)) b.setAttribute('aria-pressed', String(b.dataset[kind] === value)); };
  const thumbs = () => { for (const b of el.querySelectorAll<HTMLElement>('.title [data-track]')) { const id = b.dataset.track as TrackId, src = picture(id, id === chosen ? look : setup(id).cartoon, true), i = b.querySelector('img')!; if (i.getAttribute('src') !== src) i.src = src; } };
  const place = () => { press('track', chosen); $('.place').textContent = TRACKS[chosen].place; };
  const paper = () => { el.classList.toggle('manga', look === 2); el.classList.toggle('wash', look === 3); };
  const go = () => $('.title [data-do=start]').querySelector('span')!;
  const settle = () => { const q = queued; queued = null; q?.(); };
  const change = async (apply: () => void) => {
    queued = apply; if (!(await backdrop.cover(chosen, look)) || queued !== apply) return;
    settle(); if (chosen === track.id && live) void backdrop.reveal();
  };
  /** Leaves a copy of this screen for the next page to show while it starts: see index.html. */
  const hold = () => {
    const copy = parent.cloneNode(true) as HTMLElement; copy.removeAttribute('id'); for (const x of copy.querySelectorAll('canvas, .menu:not(.title), .hud')) x.remove();
    for (const i of copy.querySelectorAll('img')) i.decoding = 'sync';
    try { sessionStorage.setItem('downhill.hold', copy.outerHTML); } catch { /* storage blocked */ }
  };
  const everything = () => {
    if (chosen === track.id) { settings.set({ cartoon: look }); act.pick(car ? '86' : 'board'); return; }
    keepSetup(chosen, { vehicle: +car, cartoon: look }); try { sessionStorage.setItem('downhill.switch', '1'); } catch { /* storage blocked */ }
    live = false; done = 0; name(); hold(); act.go(chosen);
  };
  const choose = (b: HTMLElement) => {
    const { track: t, ride, style } = b.dataset;
    if (t) { if (t === chosen) return; chosen = t as TrackId; const own = setup(chosen); car = own.vehicle === 1; look = own.cartoon; place(); press('ride', car ? '86' : 'board'); press('style', String(look)); thumbs(); paper(); name(); }
    else if (ride) { if (car === (ride === '86')) return; car = !car; press('ride', ride); }
    else if (style) { if (look === +style) return; look = +style; press('style', style); thumbs(); paper(); }
    void change(everything);
  };
  place();
  const unwatch = settings.watch((v) => { const foe = opponent(v) === 'rival' ? 1 : opponent(v) ? -1 : 0; bests(); for (const b of el.querySelectorAll<HTMLElement>('[data-foe]')) b.setAttribute('aria-pressed', String(+b.dataset.foe! === foe)); for (const b of el.querySelectorAll<HTMLElement>('[data-style]')) b.setAttribute('aria-pressed', String(+b.dataset.style! === v.cartoon)); if (!queued) { look = v.cartoon; paper(); thumbs(); } for (const [k, i] of sliders) { i.value = String(v[k]); (i.nextElementSibling as HTMLOutputElement).value = k === 'quality' ? quality(v).name : `${Math.round(v[k] * 100)}%`; } });
  /** The Ride button. Pressed before the game is ready, it starts as soon as the picture in front of it has cleared; pressed again, it does not. */
  const ride = () => {
    if (chosen !== track.id && queued) { try { sessionStorage.setItem('downhill.eager', '1'); } catch { /* storage blocked */ } settle(); return; }
    settle(); if (!live) { waiting = !waiting; name(); } else void backdrop.reveal().then((clear) => { if (clear && screen === 'title') act.start(); });
  };
  /** Up and down go from row to row, left and right along one, choosing as they go. */
  const steer = (x: number, y: number) => {
    const rows = [...el.querySelectorAll<HTMLElement>('.title .pick, .title nav')], at = document.activeElement as HTMLElement | null, row = rows.findIndex((r) => r.contains(at));
    if (row < 0) { rows[rows.length - 1].querySelector('button')!.focus(); return; }
    if (y) { const next = rows[clamp(row + y, 0, rows.length - 1)]; if (next !== rows[row]) (next.querySelector<HTMLElement>('[aria-pressed=true]') ?? next.querySelector('button')!).focus(); return; }
    const all = [...rows[row].querySelectorAll<HTMLElement>('button')], next = all[clamp(all.indexOf(at!) + x, 0, all.length - 1)];
    if (next !== at) { next.focus(); if (rows[row].matches('.pick')) next.click(); }
  };

  // ---- Menus ----
  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button'); if (!b) return;
    if (b.closest('.title') && (b.dataset.track || b.dataset.ride || b.dataset.style)) { choose(b); return; }
    if (b.closest('.title') && b.dataset.do === 'start') { ride(); return; }
    if (b.dataset.foe) settings.set({ rival: Math.max(0, +b.dataset.foe), ghost: +(b.dataset.foe === '-1') }); else if (b.dataset.style) settings.set({ cartoon: +b.dataset.style }); else if (b.dataset.scores) scores(b.dataset.scores as TrackId); else if (b.dataset.set) motion(b.dataset.set === 'full' ? DEFAULTS : COMFORT); else act[b.dataset.do as Exclude<keyof UiActions, 'pick' | 'go' | 'board'>]();
  });
  const open = () => (screen === 'ride' ? null : el.querySelector<HTMLElement>(`.menu.${screen}`));
  const move = (by: number) => {
    const all = [...(open()?.querySelectorAll<HTMLElement>('button, input') ?? [])]; if (!all.length) return;
    const i = all.indexOf(document.activeElement as HTMLElement); all[i < 0 ? 0 : (i + by + all.length) % all.length].focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (!open()) return;
    const slider = document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'range', code = e.code;
    const by = code === 'ArrowDown' || code === 'KeyS' ? 1 : code === 'ArrowUp' || code === 'KeyW' ? -1 : slider ? 0 : code === 'ArrowRight' || code === 'KeyD' ? 1 : code === 'ArrowLeft' || code === 'KeyA' ? -1 : 0;
    if (by && screen === 'title') { const up = /Up|Down|KeyW|KeyS/.test(code); steer(up ? 0 : by, up ? by : 0); e.preventDefault(); return; }
    if (by) { move(by); e.preventDefault(); }
  };
  addEventListener('keydown', onKey);

  function pop(text: string, kind = ''): void {
    const p = document.createElement('div'); p.className = `pop ${kind}`; p.textContent = text; pops.prepend(p);
    while (pops.children.length > 3) pops.lastElementChild!.remove();
    p.addEventListener('animationend', () => p.remove());
  }
  // Manga: sounds drawn as big ragged letters, tilted, near the edge of the picture. Placed in turn, so two never land on each other.
  let shouts = 0, shoutAt = -9;
  function shout(text: string, now: number, wait = 0.9): void {
    if (settings.values.cartoon !== 2 || now - shoutAt < wait) return; shoutAt = now;
    const p = document.createElement('div'), k = shouts++ % 4; p.className = 'shout'; p.setAttribute('aria-hidden', 'true');
    p.innerHTML = [...text].map((c, i) => `<i style="font-size:${(1 + i * 0.16).toFixed(2)}em;transform:rotate(${[-7, 5, -3, 8][(i + k) % 4]}deg) translateY(${[0, -9, 5, -4][(i + k) % 4]}%)">${c}</i>`).join('');
    Object.assign(p.style, [{ left: '5%', top: '20%', rotate: '-11deg' }, { right: '5%', top: '24%', rotate: '9deg' }, { left: '6%', bottom: '24%', rotate: '7deg' }, { right: '6%', bottom: '28%', rotate: '-9deg' }][k]);
    hud.append(p); while (hud.querySelectorAll('.shout').length > 2) hud.querySelector('.shout')!.remove(); p.addEventListener('animationend', (e) => { if (e.target === p) p.remove(); });
  }
  const name = () => { go().textContent = live ? (car ? 'Drive' : 'Ride') : `${waiting ? 'Starts when ready' : 'Loading'} ${Math.round(done * 100)}%`; };
  const plus = (n?: number) => (n ? ` +${Math.round(n)}` : '');

  return {
    ready: Promise.all([backdrop.cover(track.id, look), ...[...el.querySelectorAll('img')].map((i) => Promise.race([i.decode().catch(() => {}), new Promise((r) => setTimeout(r, 500))]))]),
    loading(share) {
      const b = $('.title .go'); live = share === null; b.classList.toggle('busy', !live);
      if (live) { name(); if (waiting) ride(); else if (!queued) void backdrop.reveal(); waiting = false; for (const t of Object.keys(TRACKS) as TrackId[]) new Image().src = picture(t, t === track.id ? look : setup(t).cartoon); return; } // the other tracks' pictures, for a quick change
      done = Math.max(done, share!); b.style.setProperty('--done', done.toFixed(3)); name();
    },
    show(s) {
      if (s === 'scores') scores(track.id);
      screen = s; hud.hidden = s !== 'ride' && s !== 'pause'; el.classList.toggle('dim', s !== 'ride');
      for (const m of el.querySelectorAll<HTMLElement>('.menu')) m.hidden = !m.classList.contains(s);
      let back = false; if (s === 'title') try { back = !!sessionStorage.getItem('downhill.switch'); if (!live && sessionStorage.getItem('downhill.eager')) { waiting = true; name(); } sessionStorage.removeItem('downhill.switch'); sessionStorage.removeItem('downhill.eager'); } catch { /* storage blocked */ } // a new track was just picked: stay on it
      const f = open()?.querySelector<HTMLElement>(s === 'settings' ? 'input' : back ? '[data-track][aria-pressed=true]' : 'nav button'); if (f) f.focus(); else (document.activeElement as HTMLElement | null)?.blur();
    },
    best(b, ghost) { best = b; spirit = ghost; bests(); },
    vehicle(v) {
      car = v === '86'; hints = car ? CAR_HINTS : HINTS; hinted = -1;
      $('.title dl').innerHTML = (car ? CAR_KEYS : KEYS).map(([k, t]) => `<div><dt>${k}</dt><dd>${t}</dd></div>`).join('');
      $('.title .quiet').textContent = car ? CAR_PAD : PAD; name(); press('ride', v);
    },
    rival(gap) {
      const t = gap === null ? '' : `Ghost ${Math.abs(gap) < 0.05 ? '' : gap < 0 ? '−' : '+'}${Math.abs(gap).toFixed(1)}`;
      if (t === wasRival) return; rival.textContent = wasRival = t; rival.className = `rival ${Math.abs(gap ?? 0) < 0.05 ? '' : gap! < 0 ? 'up' : 'down'}`;
    },
    race(gap, metres) {
      const box = $('.race'); if (gap === null) { if (wasRace) { box.hidden = true; wasRace = ''; leading = 0; } return; }
      // Side by side the place stays as it was, so it does not flicker.
      const now = metres > 1.5 ? 2 : metres < -1.5 ? 1 : leading || (metres > 0 ? 2 : 1), t = `${Math.abs(gap) < 0.05 ? 'Side by side' : `${Math.abs(gap).toFixed(1)} s ${metres > 0 ? 'behind' : 'ahead'}`}`, all = now + t;
      if (leading && now !== leading) pop(now === 1 ? 'You take the lead' : 'Rival takes the lead', now === 1 ? '' : 'bad'); leading = now;
      if (all === wasRace) return; wasRace = all; box.hidden = false; box.className = `race ${now === 1 ? 'up' : 'down'}`; box.children[0].textContent = now === 1 ? '1st' : '2nd'; box.children[1].textContent = t;
    },
    results(r, v, foe) {
      const from = v?.before ?? null, line = (k: string, x: string) => `<div><dt>${k}</dt><dd>${x}</dd></div>`;
      const names = road.sections.map((q) => q.name), won = !!foe && r.time <= foe;
      $('.results h2').textContent = foe ? (won ? 'You won' : 'Rival won') : 'Finished';
      $('.sheet').innerHTML = `${foe ? `<p class="verdict">${Math.abs(r.time - foe).toFixed(2)} s ${won ? 'ahead of' : 'behind'} the rival</p>` : ''}
        <div class="big"><div><small>Time</small><b>${clock(r.time)}</b><em>${v?.newTime ? (from ? `New best, ${gap(r.time - from.time)}` : 'First time on the board') : from ? `Best ${clock(from.time)}` : ''}</em></div>
        <div><small>Score</small><b>${Math.round(r.score).toLocaleString('en')}</b><em>${v?.newScore ? (from ? 'New best' : '') : from ? `Best ${Math.round(from.score).toLocaleString('en')}` : ''}</em></div></div>
        <div class="cols"><dl>${line('Top speed', `${Math.round(r.top * MPH)} mph`)}${line('Full momentum', `${r.rush.toFixed(0)} s`)}${line('Clean drifts', String(r.drifts))}${line('Longest drift', `${r.longest.toFixed(1)} s`)}${line('Near misses', String(r.nearMisses))}${line('Crashes', String(r.crashes))}</dl>
        <dl>${r.splits.map((t, i) => { const was = from?.splits[i], d = was === undefined ? null : t - was; return line(names[i] ?? '', `${clock(t)}${d === null ? '' : ` <i class="${d <= 0 ? 'up' : 'down'}">${gap(d)}</i>`}`); }).join('')}</dl></div>`;
    },
    menu(m) {
      if (screen === 'title') { if (m.x || m.y) steer(m.y ? 0 : m.x, m.y); } else if (m.y) move(m.y);
      const f = document.activeElement;
      if (m.x && screen !== 'title') { if (f instanceof HTMLInputElement && f.type === 'range') { f.value = String(Number(f.value) + m.x * 0.1); f.dispatchEvent(new Event('input')); } else move(m.x); }
      if (m.ok && f instanceof HTMLButtonElement && open()?.contains(f)) f.click();
    },
    update({ ride, events, paused, time: now }: FrameInfo) {
      backdrop.frame(); if (screen === 'title' || paused) return;
      const { boost: b, rush: r } = ride, tone = (white: number, amber: number, ice: number) => Math.round((white + (amber - white) * b) * (1 - r) + ice * r);
      speed.textContent = String(Math.round(ride.speed * MPH));
      speed.style.transform = `scale(${(1 + 0.22 * b + 0.2 * r).toFixed(3)})`; speed.style.color = `rgb(${tone(255, 255, 130)},${tone(255, 195, 222)},${tone(255, 105, 255)})`;
      gauge.style.transform = `scaleX(${ride.momentum.toFixed(3)})`; gauge.style.background = r > 0.5 ? '#82deff' : '#fff';
      const t = clock(ride.time), p = Math.floor(ride.score).toLocaleString('en');
      if (t !== wasTime) time.textContent = wasTime = t;
      if (p !== wasPoints) points.textContent = wasPoints = p;
      times.textContent = `×${ride.multiplier.toFixed(1)}`; times.style.opacity = String(0.45 + 0.55 * (ride.multiplier - 1) / 4);
      section.textContent = road.sections[ride.section]?.name ?? '';
      for (const e of events) { // the usual comic words: a screech, a roar, a bang, a rush of air
        if (e.type === 'slideStart' && ride.speed > 12) shout('ギャアア', now); else if (e.type === 'boost') shout(e.phase === 3 ? 'ゴオオオ' : 'ドン', now); else if (e.type === 'impact') shout('ガッ', now); else if (e.type === 'crash') shout('ドガッ', now, 0); else if (e.type === 'nearMiss') shout('ヒュッ', now);
      }
      for (const e of events) switch (e.type) {
        case 'slideEnd': if (e.quality > 0.1) pop(`${e.quality > 0.85 ? 'Perfect drift' : e.quality > 0.55 ? 'Great drift' : 'Drift'}${plus(e.points)}`); break;
        case 'nearMiss': pop(`Near miss${plus(e.points)}`); break;
        case 'boost': if (e.phase === 3) pop('Full momentum', 'ice'); break;
        case 'crash': pop('Crashed', 'bad'); break;
        case 'bump': shout('ドン', now); break;
        case 'section': { const was = wasRival ? undefined : best?.splits[e.index - 1]; if (was !== undefined) { const d = ride.time - was; split.textContent = gap(d); split.className = `split ${d <= 0 ? 'up' : 'down'}`; splitAt = now; } } break;
      }
      if (now - splitAt > 4 && split.textContent) split.textContent = '';
      const h = best || ride.mode !== 'riding' ? -1 : hints.findIndex(([a, z]) => ride.s >= a && ride.s < z);
      if (h !== hinted) { hinted = h; if (h >= 0) hint.innerHTML = hints[h][2]; hint.classList.toggle('on', h >= 0); }
    },
    reset() { pops.replaceChildren(); split.textContent = ''; splitAt = -9; },
    dispose() { removeEventListener('keydown', onKey); unwatch(); backdrop.dispose(); el.remove(); },
  };
}
