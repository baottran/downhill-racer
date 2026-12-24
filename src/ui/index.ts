import type { RoadQuery, System } from '../core/types.ts';
/** Bare HUD: speed, section, prompts. */
export function createUi(parent: HTMLElement, road: RoadQuery): System & { message(text: string): void } {
  const el = document.createElement('div'); el.className = 'hud';
  el.innerHTML = '<div class="speed"><b>0</b> km/h</div><div class="section"></div><div class="msg"></div>'; parent.appendChild(el);
  const speed = el.querySelector('b')!, section = el.querySelector<HTMLElement>('.section')!, msg = el.querySelector<HTMLElement>('.msg')!;
  return {
    update({ ride }) { speed.textContent = String(Math.round(ride.speed * 3.6)); section.textContent = road.sections[ride.section]?.name ?? ''; },
    message(t) { msg.textContent = t; },
    dispose() { el.remove(); },
  };
}
