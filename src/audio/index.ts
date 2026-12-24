// Live sound: starts on the first key, click or pad press, sleeps with the tab, and never stops the game if it fails.
import type { RideState, RoadQuery, System } from '../core/types.ts';
import type { Settings } from '../core/settings.ts';
import { makeNoises, type Noises } from './buffers.ts';
import { SoundGraph } from './graph.ts';

/** Pass the road to hear walls, posts and blocks go by. */
export function createAudio(settings: Settings, road?: RoadQuery): System {
  let noises: Noises | null = null, ctx: AudioContext | null = null, graph: SoundGraph | null = null, broken = typeof AudioContext === 'undefined';
  let sleep: ReturnType<typeof setTimeout> | undefined, last: RideState | null = null;
  const fail = (e: unknown) => {
    if (!broken) console.warn('Sound is off:', e);
    broken = true; graph = null; void ctx?.close().catch(() => {}); ctx = null;
  };
  const wake = () => { if (ctx && !document.hidden && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => { /* not allowed yet: the next press tries again */ }); };
  const start = () => {
    if (broken) return;
    if (ctx) { wake(); return; }
    try {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      graph = new SoundGraph(ctx, noises ??= makeNoises(), road); graph.setVolumes(settings.values);
      if (last) graph.reset('start', last);
      wake();
    } catch (e) { fail(e); }
  };
  const visibility = () => {
    if (!ctx || !graph) return;
    clearTimeout(sleep);
    graph.setAudible(!document.hidden);
    if (document.hidden) sleep = setTimeout(() => { if (document.hidden) ctx?.suspend().catch(() => {}); }, 120); else wake();
  };
  // Browsers do not announce pad presses, so look until sound is running.
  const padPressed = () => { try { return navigator.getGamepads?.().some((p) => p?.buttons.some((b) => b.pressed)) ?? false; } catch { return false; } };
  let unwatch = () => {}, listening = false;
  const listen = () => {
    if (listening || typeof document === 'undefined') return;
    listening = true;
    addEventListener('keydown', start, true); addEventListener('pointerdown', start, true); addEventListener('touchend', start, true); document.addEventListener('visibilitychange', visibility);
    unwatch = settings.watch((v) => graph?.setVolumes(v));
  };
  return {
    init() { listen(); if (!broken) try { noises ??= makeNoises(); } catch (e) { fail(e); } },
    update(frame) {
      last = frame.ride;
      if (broken) return;
      if (ctx?.state !== 'running') { if (padPressed()) start(); return; }
      try { graph?.update(frame); } catch (e) { fail(e); }
    },
    reset(reason, ride) { last = ride; if (!broken) try { graph?.reset(reason, ride); } catch (e) { fail(e); } },
    dispose() {
      removeEventListener('keydown', start, true); removeEventListener('pointerdown', start, true); removeEventListener('touchend', start, true); document.removeEventListener('visibilitychange', visibility);
      listening = false; clearTimeout(sleep); unwatch(); graph?.dispose(); graph = null; noises = null; last = null;
      void ctx?.close().catch(() => {}); ctx = null; broken = true;
    },
  };
}
