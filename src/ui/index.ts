import type { RoadQuery, System } from '../core/types.ts';
/** Bare HUD: speed, momentum, section, prompts. The number glows amber in a boost and ice blue at the top level. */
export function createUi(parent: HTMLElement, road: RoadQuery): System & { message(text: string): void } {
  const el = document.createElement('div'); el.className = 'hud';
  el.innerHTML = '<div class="speed"><b>0</b> km/h<div class="gauge"><i></i></div></div><div class="section"></div><div class="msg"></div>'; parent.appendChild(el);
  const speed = el.querySelector('b')!, gauge = el.querySelector<HTMLElement>('.gauge i')!, section = el.querySelector<HTMLElement>('.section')!, msg = el.querySelector<HTMLElement>('.msg')!;
  return {
    update({ ride }) {
      const { boost: b, rush: r } = ride, tone = (white: number, amber: number, ice: number) => Math.round((white + (amber - white) * b) * (1 - r) + ice * r);
      speed.textContent = String(Math.round(ride.speed * 3.6));
      speed.style.cssText = `display:inline-block;transform-origin:100% 80%;transform:scale(${(1 + 0.22 * b + 0.2 * r).toFixed(3)});color:rgb(${tone(255, 255, 130)},${tone(255, 195, 222)},${tone(255, 105, 255)})`;
      gauge.style.transform = `scaleX(${ride.momentum.toFixed(3)})`; gauge.style.background = r > 0.5 ? '#82deff' : '#fff';
      section.textContent = road.sections[ride.section]?.name ?? '';
    },
    message(t) { msg.textContent = t; },
    dispose() { el.remove(); },
  };
}
