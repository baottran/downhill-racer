import type { InputState } from './types.ts';

export type Action = 'restart' | 'pause' | 'confirm';

export class Input {
  readonly state: InputState = { steer: 0, tuck: 0, brake: 0, slide: false };
  private keys = new Set<string>();
  private listeners: ((a: Action) => void)[] = [];
  private padWas: boolean[] = [];

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'KeyR') this.fire('restart');
      if (e.code === 'Escape') this.fire('pause');
      if (e.code === 'Enter') this.fire('confirm');
    });
    target.addEventListener('keyup', (e) => this.keys.delete(e.code));
    target.addEventListener('blur', () => this.keys.clear());
  }
  on(l: (a: Action) => void): void { this.listeners.push(l); }
  private fire(a: Action): void { for (const l of this.listeners) l(a); }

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
      if (now[0] && !this.padWas[0]) this.fire('confirm');
      this.padWas = now;
    }
    return st;
  }
}
