// Made-up ride states for each named pose, shared by the turntable and the tests.
import type { RideState } from '../src/core/types.ts';
export const POSE_NAMES = ['stand', 'tuck', 'tuckL', 'tuckR', 'carveL', 'carveR', 'slideL', 'slideR', 'brake', 'push', 'wobble', 'crash'];
export function applyPose(r: RideState, pose: string, time: number, phase?: number): RideState {
  Object.assign(r, { mode: 'riding', speed: 20, lean: 0, tuck: 0, brake: 0, slide: 0, slideDir: 0, slideAngle: 0, push: 0, wobble: 0, crashTime: 0, yaw: 0, time });
  switch (pose) {
    case 'tuck': r.tuck = 1; r.speed = 30; break;
    case 'tuckL': r.tuck = 1; r.lean = -0.8; r.speed = 28; break;
    case 'tuckR': r.tuck = 1; r.lean = 0.8; r.speed = 28; break;
    case 'carveL': r.lean = -1; break;
    case 'carveR': r.lean = 1; break;
    case 'slideL': case 'slideR': { const s = pose === 'slideL' ? -1 : 1, k = Math.min(1, time * 5); r.slideDir = s; r.slide = k; r.slideAngle = s * k; r.lean = s * 0.6 * k; r.speed = 15; break; }
    case 'brake': r.brake = 1; break;
    case 'push': r.push = phase ?? (time / 0.9) % 1; r.speed = 5; break;
    case 'wobble': r.wobble = 0.9; r.speed = 31; break;
    case 'crash': { const t = phase === undefined ? time - 1 : time < 1 ? 0 : Math.min(time - 1, phase * 1.2); if (t > 0) { r.crashTime = t; r.mode = 'crashed'; r.speed = Math.max(0, 14 * (1 - t / 1.2)); } else { r.tuck = 0.5; r.wobble = 0.9; r.speed = 14; } break; }
  }
  return r;
}
