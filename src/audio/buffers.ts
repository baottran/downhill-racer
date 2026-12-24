// Raw noise, made once and looped for ever. Every layer filters one of these.
import { rng } from '../core/noise.ts';

export interface Noises { white: AudioBuffer; pink: AudioBuffer; brown: AudioBuffer; grain: AudioBuffer; slow: AudioBuffer }

const RATE = 48000, RMS = 0.25;

function normalize(a: Float32Array): void {
  let sum = 0, mean = 0;
  for (const v of a) mean += v;
  mean /= a.length;
  for (const v of a) sum += (v - mean) ** 2;
  const k = RMS / Math.sqrt(sum / a.length);
  for (let i = 0; i < a.length; i++) a[i] = (a[i] - mean) * k;
}

/** Fills a buffer, blending the end into the start so the loop point cannot be heard. */
function looped(seconds: number, channels: number, make: (n: number, channel: number) => Float32Array): AudioBuffer {
  const n = Math.round(seconds * RATE), fade = 4800;
  const buf = new AudioBuffer({ length: n, numberOfChannels: channels, sampleRate: RATE });
  for (let c = 0; c < channels; c++) {
    const raw = make(n + fade, c), out = raw.slice(0, n);
    for (let i = 0; i < fade; i++) { const k = i / fade; out[i] = raw[i] * Math.sqrt(k) + raw[n + i] * Math.sqrt(1 - k); }
    normalize(out);
    buf.getChannelData(c).set(out);
  }
  return buf;
}

export function makeNoises(): Noises {
  const white = looped(3.1, 2, (n, c) => { const r = rng(101 + c); return Float32Array.from({ length: n }, () => r() * 2 - 1); });
  const pink = looped(5.3, 2, (n, c) => {
    const r = rng(211 + c), out = new Float32Array(n);
    let a = 0, b = 0, d = 0;
    for (let i = 0; i < n; i++) {
      const w = r() * 2 - 1;
      a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; d = 0.57 * d + w * 1.0526913;
      out[i] = a + b + d + w * 0.1848;
    }
    return out;
  });
  const brown = looped(6.7, 2, (n, c) => {
    const r = rng(307 + c), out = new Float32Array(n);
    let a = 0;
    for (let i = 0; i < n; i++) { a = 0.996 * a + (r() * 2 - 1) * 0.06; out[i] = a; }
    return out;
  });
  // Asphalt: thousands of small stones of uneven size. Played faster as the board goes faster, so it follows distance.
  const grain = looped(4.3, 1, (n) => {
    const r = rng(401), out = new Float32Array(n);
    let a = 0;
    for (let i = 0; i < n; i++) {
      if (r() < 0.012) a += (r() * 2 - 1) * (0.4 + 1.2 * r() ** 3);
      a *= 0.86; out[i] = a + (r() * 2 - 1) * 0.05;
    }
    return out;
  });
  // Gusts: a smooth random curve within -1 to 1, about four turns a second at normal speed.
  const slow = new AudioBuffer({ length: 8000 * 17, numberOfChannels: 1, sampleRate: 8000 });
  const r = rng(503), knots = Array.from({ length: 17 * 8 }, () => r() * 2 - 1), d = slow.getChannelData(0);
  for (let i = 0; i < d.length; i++) {
    const x = i / 1000, k = Math.floor(x), f = x - k, w = f * f * (3 - 2 * f);
    d[i] = knots[k] * (1 - w) + knots[(k + 1) % knots.length] * w;
  }
  return { white, pink, brown, grain, slow };
}
