// The shared contract. Only the main session changes this file.
//
// Units: metres, seconds, radians. Speed is m/s.
// World: x right, y up, forward at heading 0 is -z. Sea level is y = 0.
// Road space: s = distance along the road, d = lateral offset, positive to the RIDER'S RIGHT.
// Curvature is positive for right-hand bends.
//
// Modules that never touch the screen (core, ride) must not import three, so they run in Node.

export interface Vec3 { x: number; y: number; z: number }

export type EdgeType =
  | 'snow'    // ploughed snowbank: soft scrape
  | 'verge'   // gravel and grass: rolls out, slows the rider
  | 'rail'    // steel guardrail: scrape or hard hit
  | 'rock'    // rock wall: scrape or hard hit
  | 'blocks'  // low stone blocks, keeps the view open: hard hit
  | 'drop';   // nothing there: leaving the road is a crash

export interface Edge {
  type: EdgeType;
  /** Distance from the centre line to the thing you hit (or, for verge and drop, where the ground gives out). */
  offset: number;
}

export interface Section {
  id: 'summit' | 'sweepers' | 'cliff' | 'hairpins' | 'fjord' | 'redwoods' | 'hawkhill' | 'headlands' | 'switchbacks' | 'bridge' | 'shrine' | 'blossom' | 'overlook' | 'stack' | 'valley';
  name: string;
  start: number;
  end: number;
  /** Target average speed, m/s. Used by scoring and respawn. */
  targetSpeed: number;
}

export interface Corner { start: number; apex: number; end: number; radius: number; dir: 1 | -1 }

export interface RoadSample {
  s: number; x: number; y: number; z: number;
  heading: number;
  /** 1 / radius, positive right. */
  curvature: number;
  /** Positive number = downhill, e.g. 0.09. */
  grade: number;
  /** Sideways tilt, positive when the right side is lower. */
  bank: number;
  halfWidth: number;
  /** Unit vectors: along the road, to the right, and out of the surface. */
  forward: Vec3; right: Vec3; up: Vec3;
}

export interface RoadQuery {
  readonly length: number;
  readonly sections: readonly Section[];
  readonly corners: readonly Corner[];
  /** Where the finish line is. The road runs on past it, so there is room to roll out. */
  readonly finish: number;
  /** The stretch carried by a bridge, if there is one: no ground, no roadside strip. */
  readonly span: readonly [number, number] | null;
  sample(s: number, out?: RoadSample): RoadSample;
  /** World position of a point on (or beside) the road plane. */
  toWorld(s: number, d: number, height?: number, out?: Vec3): Vec3;
  /** side: -1 left, 1 right. The only collision source. */
  edge(s: number, side: -1 | 1): Edge;
  sectionAt(s: number): Section;
  /** How far the corridor mesh reaches from the centre line on this side. Beyond it is landscape. */
  extent(s: number, side: -1 | 1): number;
  /** Intended ground height (world y) inside the corridor. The terrain bake locks to this. */
  shoulderHeight(s: number, d: number): number;
  /** Closest point on the road to a world position. */
  nearest(x: number, z: number): { s: number; d: number; dist: number };
}

export interface TerrainQuery { height(x: number, z: number): number }

export type RideMode = 'ready' | 'riding' | 'crashed' | 'finished';

/** Everything about the rider at one instant. Written by Ride only. */
export interface RideState {
  time: number;
  mode: RideMode;
  s: number;
  d: number;
  speed: number;
  /** Direction of travel relative to the road, positive right. */
  yaw: number;
  /** Body lean, -1 full left to 1 full right. */
  lean: number;
  tuck: number;      // 0-1
  brake: number;     // 0-1, standing up into the wind
  slide: number;     // 0-1, how committed the slide is
  slideDir: number;  // -1 or 1 while sliding, else 0
  /** Board angle away from the direction of travel, signed. */
  slideAngle: number;
  /** 0-1. Lit by leaving a drift, a near miss, or holding a tuck. */
  boost: number;
  /** 0-1. Fills with fast, clean riding. Full opens the top level, `rush`, which lasts until momentum runs low. */
  momentum: number;
  rush: number;
  push: number;      // 0-1 phase of a push-off kick, 0 when not pushing
  wobble: number;    // 0-1, crash follows 1
  grip: number;      // share of available grip in use, 0-1+
  /** Seconds since the crash started, 0 otherwise. */
  crashTime: number;
  score: number;
  multiplier: number; // 1-5
  /** Distance from the rider to each edge, metres. */
  clearLeft: number;
  clearRight: number;
  section: number;
  // World frame, derived from the road.
  position: Vec3; forward: Vec3; right: Vec3; up: Vec3;
}

export type GameEvent =
  | { type: 'push' }
  | { type: 'slideStart'; dir: number }
  | { type: 'slideEnd'; duration: number; quality: number; points?: number }
  | { type: 'scrape'; side: -1 | 1; edge: EdgeType; force: number }  // sent every step while touching
  | { type: 'impact'; side: -1 | 1; edge: EdgeType; force: number }
  | { type: 'nearMiss'; side: -1 | 1; edge: EdgeType; clearance: number; points?: number }
  /** 1: a burst out of a drift or near miss. 2: a held tuck reaching full flight. 3: momentum full, the top level opens. */
  | { type: 'boost'; phase: 1 | 2 | 3; power: number }
  | { type: 'wobbleWarning' }
  /** The player and the rival touched. side: where the rival is. */
  | { type: 'bump'; side: -1 | 1; force: number }
  | { type: 'crash'; cause: 'wobble' | 'edge' | 'drop' | 'spin' }
  | { type: 'respawn' }
  | { type: 'section'; index: number }
  | { type: 'finish'; time: number; score: number };

export type TimedEvent = GameEvent & { time: number };

export interface InputState {
  steer: number;   // -1 to 1, raw; Ride applies the ramp
  tuck: number;    // 0-1
  brake: number;   // 0-1
  slide: boolean;
}

/** The simulation. Pure and deterministic: same start and inputs give the same run. */
export interface RideSim {
  readonly state: RideState;
  step(dt: number, input: InputState, emit: (e: GameEvent) => void): void;
  /** Put the rider at s, already rolling at `speed` (0 means a push-off start). A 'respawn' keeps time and score. */
  reset(s: number, speed: number, reason?: ResetReason): void;
}

export type ResetReason = 'start' | 'restart' | 'teleport' | 'respawn';

export type Vehicle = 'board' | '86';

export interface FrameInfo {
  /** Rendered frame time in seconds, and total running time. */
  dt: number;
  time: number;
  /** Smoothly interpolated state. This is what to draw. */
  ride: RideState;
  /** Everything that happened since the last rendered frame. */
  events: readonly TimedEvent[];
  paused: boolean;
  /** What is being ridden. Left out: the board. */
  vehicle?: Vehicle;
}

/** Every visible or audible part of the game. */
export interface System {
  init?(): void | Promise<void>;
  update(frame: FrameInfo): void;
  /** Clear trails, lag, particles and sound: the rider has jumped somewhere else. */
  reset?(reason: ResetReason, ride: RideState): void;
  resize?(width: number, height: number): void;
  dispose?(): void;
}
