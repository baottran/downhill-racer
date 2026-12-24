import type { InputState } from './types.ts';

export type Action = 'restart' | 'pause';
/** One step per press: x and y are -1, 0 or 1. */
export interface MenuInput { x: number; y: number; ok: boolean; back: boolean }

export class Input {
  readonly state: InputState = { steer: 0, tuck: 0, brake: 0, slide: false };
  private keys = new Set<string>();
  private listeners: ((a: Action) => void)[] = [];
  private padWas: boolean[] = [];
  private stickWas = [0, 0];
  /** False while a menu is open: keys then belong to the page. */
  riding = true;

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (this.riding && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'KeyR') this.fire('restart');
      if (e.code === 'Escape') this.fire('pause');
    });
    target.addEventListener('keyup', (e) => this.keys.delete(e.code));
    target.addEventListener('blur', () => this.keys.clear());
  }
  on(l: (a: Action) => void): void { this.listeners.push(l); }
  private fire(a: Action): void { for (const l of this.listeners) l(a); }

  /** Call when a menu opens or closes, so a key held across the change does nothing. */
  hand(riding: boolean): void { this.riding = riding; this.keys.clear(); }

  /** Pad steps through a menu. Keys are handled by the page itself. */
  menu(): MenuInput {
    const pad = navigator.getGamepads?.().find((p) => p?.connected), m: MenuInput = { x: 0, y: 0, ok: false, back: false };
    if (!pad) return m;
    const now = pad.buttons.map((b) => b.pressed), hit = (i: number) => !!now[i] && !this.padWas[i], stick = [0, 1].map((i) => (Math.abs(pad.axes[i] ?? 0) > 0.6 ? Math.sign(pad.axes[i]) : 0));
    m.x = +hit(15) - +hit(14) || (stick[0] !== this.stickWas[0] ? stick[0] : 0); m.y = +hit(13) - +hit(12) || (stick[1] !== this.stickWas[1] ? stick[1] : 0);
    m.ok = hit(0); m.back = hit(1) || hit(9); this.padWas = now; this.stickWas = stick;
    return m;
  }

  poll(): InputState {
    const k = (...c: string[]) => (c.some((x) => this.keys.has(x)) ? 1 : 0), st = this.state;
    st.steer = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft');
    st.tuck = k('KeyW', 'ArrowUp'); st.brake = k('KeyS', 'ArrowDown'); st.slide = !!k('Space');
    const pad = navigator.getGamepads?.().find((p) => p?.connected);
    if (pad) {
      const x = pad.axes[0] ?? 0, dead = 0.12;
      if (Math.abs(x) > dead) st.steer = Math.sign(x) * ((Math.abs(x) - dead) / (1 - dead)) ** 1.5;
      st.tuck = Math.max(st.tuck, pad.buttons[7]?.value ?? 0);
      st.brake = Math.max(st.brake, pad.buttons[6]?.value ?? 0);
      st.slide ||= !!pad.buttons[0]?.pressed;
      const now = pad.buttons.map((b) => b.pressed);
      if (now[3] && !this.padWas[3]) this.fire('restart');
      if (now[9] && !this.padWas[9]) this.fire('pause');
      this.padWas = now;
    }
    return st;
  }
}
