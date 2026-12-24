// Every number that shapes how riding feels. Metres, seconds, radians, m/s; "g" means a share of 9.81 m/s2.
import type { EdgeType } from '../core/types.ts';

export const G = 9.81;
const kmh = (v: number) => v / 3.6;

export const TUNING = {
  /** Downhill pull, as a multiple of real gravity along the slope. Also scales rolling resistance. */
  pull: 2.5,
  rolling: 0.012,
  /** Air drag = airFactor * area * v^2. Area by posture: smaller is faster. */
  airFactor: 0.6 / 80,
  area: { tuck: 0.18, upright: 0.38, brake: 0.5, slide: 0.45 },
  /** Slowing from hard cornering, in g at a full 1 g turn. Grows with the square of the load. */
  cornerScrub: 0.1,
  /** Seconds to move fully between postures. */
  tuckTime: 0.3,
  brakeTime: 0.22,

  /** Cornering limits, g. */
  grip: { tuck: 0.45, carve: 1.0, brake: 0.85, slide: 1.2 },

  steer: {
    /** Seconds from upright to full lean: quick when slow, weighty when fast. */
    leanTimeSlow: 0.15,
    leanTimeFast: 0.25,
    slowSpeed: kmh(30),
    fastSpeed: kmh(110),
    /** Leaning back toward and through centre is this much faster. */
    returnBoost: 1.8,
    /** Share of the bend the board follows by itself. Helps beginners; far too little to get round alone. */
    follow: 0.3,
    /** How fast the board straightens along the road, per second: hands off, and at full steer. */
    alignFree: 1.8,
    alignSteering: 0.5,
    /** Below this speed, turning stops getting sharper, so slow riding is not twitchy. */
    minTurnSpeed: 7,
    maxYaw: 0.9,
  },

  brake: {
    /** Extra slowing on top of air drag, g. Fades out below fadeSpeed, so it never quite stops you. */
    slowing: 0.25,
    fadeSpeed: 15,
  },

  slide: {
    minStart: 5,
    minKeep: 4,
    /** Seconds to throw the board sideways, and to bring it back. */
    inTime: 0.2,
    outTime: 0.3,
    /** A tap still slides this long, and the board must be this far back in line before the next one.
     *  Stops rapid tapping from being a free brake. */
    minTime: 0.2,
    rearm: 0.15,
    /** Board angle: middle value, and how much steering in or out changes it. */
    angle: 0.8,
    angleSteer: 0.2,
    /** Slowing in g at the small and large angle, times how committed the slide is. */
    slowMin: 0.6,
    slowMax: 0.8,
    /** Seconds of sliding before the board starts to over-rotate. Steering in and high speed use it up faster. */
    safeTime: 1.9,
    steerCost: 0.25,
    /** Above fastFrom the safe time burns up to 1 + speedCost times faster, so a flat-out entry to a hairpin
     *  needs the air-brake first. */
    speedCost: 1.4,
    fastFrom: kmh(90),
    fastTo: kmh(110),
    /** Over-rotation, rad/s, and the angle at which it spins out. */
    creep: 0.6,
    spinAngle: 1.35,
    /** How fast the safe time comes back when not sliding (1 = as fast as it is used). */
    recover: 0.8,
    /** No tuck for this long after a slide. */
    tuckDelay: 0.4,
  },

  wobble: {
    /** Tuck wobble starts here and reaches its full rate at fullSpeed. */
    speed: kmh(90),
    fullSpeed: kmh(115),
    /** Seconds to fill in a held tuck: just above `speed`, and at fullSpeed. */
    fillSlow: 7,
    fillFast: 5.5,
    /** Jerky steering multiplies the fill by up to 1 + jerkBoost, and adds a little even when upright. */
    jerkBoost: 1.5,
    jerkUpright: 0.1,
    /** Seconds to clear a full bar. */
    settleCarve: 1.5,
    settleBrake: 3,
    settleCoast: 5,
    settleSlide: 0.6,
    /** Cornering load, g, at which a carve settles wobble fully. */
    carveLoad: 0.4,
    /** Warning level, and the shortest time from there to a crash. */
    warn: 0.8,
    saveTime: 1,
    rearm: 0.6,
    /** Scraping shakes the board, per second. A hard hit adds a lump. */
    scrape: 0.35,
    impact: 0.25,
    /** Steering changes are summed and forgotten over jerkMemory seconds. One key press or release counts 1. */
    jerkMemory: 0.6,
    jerkLow: 1.3,
    jerkHigh: 3.5,
  },

  push: { below: 6.5, duration: 0.7, gap: 0.12, gain: 1.4 },

  edge: {
    /** Half the rider's width: contact happens this far inside the edge. */
    body: 0.35,
    /** Gravel beside a verge starts here (metres from the centre line). Slowing in g at the outer edge. */
    gravelFrom: 3.7,
    gravelSlowing: 0.45,
    gravelGrip: 0.7,
    /** impact, crash: sideways speed (m/s) for a hard hit and for a crash. drag: slowing in g while touching.
     *  friction: speed lost per m/s of sideways speed the edge has to stop. This is what makes leaning on a rail costly. */
    contact: {
      snow: { impact: 3.5, crash: 8, drag: 0.2, friction: 0.35 },
      verge: { impact: 3, crash: 7, drag: 0.5, friction: 0.5 },
      rail: { impact: 1.6, crash: 4.5, drag: 0.25, friction: 0.55 },
      rock: { impact: 1.4, crash: 3.8, drag: 0.35, friction: 0.65 },
      blocks: { impact: 1.0, crash: 2.8, drag: 0.5, friction: 0.7 },
      drop: { impact: 99, crash: 99, drag: 0, friction: 0 },
    } satisfies Record<EdgeType, { impact: number; crash: number; drag: number; friction: number }>,
    bounce: 0.15,
    /** Leaning on an edge: load adds up in g-seconds, fades at loadFade per second, crashes at loadCrash. */
    loadFade: 0.8,
    loadCrash: 1.0,
  },

  crash: { slideTime: 1.1 },

  respawn: { share: 0.6, minSpeed: kmh(45), runwayTime: 2, cornerRadius: 400 },

  /** The finish line sits this far before the end of the road; the rider then rolls to a stop. */
  finishBeforeEnd: 70,
  rollout: 55,

  score: {
    /** Speed as a share of the section target: worth nothing at `from`, full value at 1, a bonus up to `best`. */
    from: 0.7,
    best: 1.3,
    bestValue: 1.25,
    /** Metres of full-value riding per multiplier step. */
    perStep: 250,
    max: 5,
    /** Multiplier lost: per second braking, touching an edge or riding too slowly; per hard hit; per pointless slide. */
    loseBrake: 0.25,
    loseScrape: 2.5,
    loseSlow: 0.4,
    loseImpact: 1,
    loseSlide: 1,
    /** Points for a perfect slide and a near miss, before the multiplier. */
    slide: 300,
    slideFlow: 0.5,
    minSlide: 0.35,
    nearMiss: 30,
    nearGap: 0.6,
    nearSpeed: kmh(70),
    nearEvery: 50,
    /** Metres before a bend where a slide starts to count. */
    zoneBefore: 60,
    /** Tight bends reward any slide a little; faster bends only if you really needed to slow. */
    tightRadius: 60,
  },
};
