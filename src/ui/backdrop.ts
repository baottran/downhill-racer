// A still picture of the road behind the title screen. It is there before the game has loaded, and it covers the moment
// when the track, the vehicle or the drawing style changes. Pictures come from tools/title-pictures.mjs.
import { asset } from '../core/asset.ts';
import type { TrackId } from '../core/track.ts';

const LOOKS = ['real', 'cartoon', 'manga', 'watercolor'];
export const picture = (track: TrackId, look: number, small = false): string => asset(`title/${track}-${LOOKS[look] ?? 'cartoon'}${small ? '-s' : ''}.webp`);
/** Milliseconds a picture takes to fade in. The style sheet has the same number. */
const FADE = 320;

export interface Backdrop {
  /** Fades to this picture. Resolves true once it hides everything behind it, or false if another picture was asked for since. */
  cover(track: TrackId, look: number): Promise<boolean>;
  /** Fades out, once the game behind has drawn a few frames in good time. Resolves true as it starts to, or false if it was covered again first. */
  reveal(): Promise<boolean>;
  /** Call once for each frame the game draws. */
  frame(): void;
  dispose(): void;
}

export function createBackdrop(parent: HTMLElement): Backdrop {
  const el = document.createElement('div'); el.className = 'backdrop'; el.setAttribute('aria-hidden', 'true'); parent.prepend(el);
  let ask = 0, smooth = -1, since = 0, last = 0, clear = false, told: ((clear: boolean) => void)[] = [];
  const tell = (v: boolean) => { for (const t of told.splice(0)) t(v); };
  return {
    async cover(track, look) {
      const mine = ++ask, img = new Image(), src = picture(track, look), first = !el.children.length; smooth = -1; clear = false; tell(false);
      img.src = src; await Promise.race([img.decode().catch(() => {}), new Promise((r) => setTimeout(r, first ? 1500 : 500))]);
      if (mine !== ask) return false;
      if (first) img.className = 'on'; // nothing to fade from
      el.append(img); void img.offsetWidth; img.classList.add('on'); el.classList.remove('off');
      if (!first) await new Promise((r) => setTimeout(r, FADE + 40));
      if (mine !== ask) return false;
      while (el.children.length > 1) el.firstElementChild!.remove(); return true;
    },
    reveal() { if (clear) return Promise.resolve(true); if (smooth < 0) { smooth = 0; since = last = performance.now(); } return new Promise((r) => told.push(r)); },
    frame() {
      if (smooth < 0) return; const now = performance.now(); smooth = now - last < 70 ? smooth + 1 : 0; last = now;
      if (smooth > 5 || now - since > 3000) { smooth = -1; clear = true; el.classList.add('off'); tell(true); }
    },
    dispose() { el.remove(); },
  };
}
