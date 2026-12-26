// Every number that shapes how riding feels. Metres, seconds, radians, m/s; "g" means a share of 9.81 m/s2.
import type { EdgeType } from '../core/types.ts';

export const G = 9.81;
const kmh = (v: number) => v / 3.6;

export const TUNING = {
  /** Downhill pull, as a multiple of real gravity along the slope. Also scales rolling resistance. */
  pull: 2.9,
  rolling: 0.012,
  /** Air drag = airFactor * area * v^2. Area by posture: smaller is faster. */
  airFactor: 0.6 / 80,
  area: { tuck: 0.15, upright: 0.32, brake: 0.55, slide: 0.32 },
  /** Slowing from hard cornering, in g at a full 1 g turn. Grows with the square of the load. */
  cornerScrub: 0.1,
  /** Seconds to move fully between postures. */
  tuckTime: 0.3,
  brakeTime: 0.22,

  /** Cornering limits, g. */
  grip: { tuck: 0.6, carve: 1.25, brake: 1.1, slide: 3.3 },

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
    slowing: 0.5,
    fadeSpeed: 15,
  },

  /** The drift (Space). Works like drifting a car: throw the board sideways and carry your speed round the bend. */
  slide: {
    minStart: 5,
    minKeep: 4,
    /** Seconds to throw the board sideways, and to bring it back. */
    inTime: 0.16,
    outTime: 0.25,
    /** A tap still drifts this long, and the board must be this far back in line before the next one. */
    minTime: 0.2,
    rearm: 0.15,
    /** Board angle: middle value, and how much steering in or out changes it. */
    angle: 0.8,
    angleSteer: 0.2,
    /** While drifting the board follows this much of the bend by itself; steering tightens or widens the line
     *  with up to `authority` g. */
    follow: 0.95,
    authority: 1.2,
    /** Holding Space and the steering key right round a bend settles near the inside line instead of cutting onto the
     *  gravel: a push back out, up to insideHold g, growing between these distances (m) inside the centre line.
     *  It looks insideAhead seconds ahead. */
    insideHold: 2.3,
    insideFrom: 0.9,
    insideTo: 3.2,
    insideAhead: 0.45,
    insideSoon: 1.2,
    /** The same on the outside: running wide pulls you back in, up to outsideHold g, between these distances (m). */
    outsideHold: 1.6,
    outsideFrom: 0.8,
    outsideTo: 3.0,
    /** The brake during a drift works like a handbrake: this much more grip and steering (g), for this much slowing (g). */
    handGrip: 0.9,
    handSteer: 0.5,
    handSlow: 0.7,
    handAngle: 0.2,
    /** It fades out as you slow, so holding it never stops the drift. */
    handFrom: kmh(66),
    handFull: kmh(90),
    /** Walls and rails while drifting: this many times harder to crash on, and this share of the usual speed loss. */
    forgive: 4,
    rubLoss: 0.4,
    /** Slowing in g: in a bend (next to nothing), and when drifting where there is no bend to drift round. */
    slowBend: 0.05,
    slowStraight: 0.3,
    /** Bend load, g, at which a drift counts as fully "in the bend". */
    bendLoad: 0.7,
    /** Too fast even for a drift: the wheels scrub, up to this many g, instead of sending you straight off. */
    overspeed: 2.2,
    /** No tuck for this long after a drift. */
    tuckDelay: 0.1,
  },

  /** The hard drift, for board and car: hold Space and keep steering into a tight bend, and it digs in.
   *  Only bends tighter than `wide` metres call for it, fully at `narrow`. */
  hard: {
    wide: 75, narrow: 38, ahead: 0.35,
    /** Seconds to dig in and to let go. */
    inTime: 0.25, outTime: 0.4,
    /** At full: extra grip, steering and help staying off the edges, g, and extra angle, rad. */
    grip: 4.2, steer: 0.5, hold: 2.5, angle: 0.22,
    /** Slowing, g, for coming in too fast: from nothing at `easy` g of bend to all of it at `heavy`. */
    slow: 1.9, easy: 2.6, heavy: 5.5,
  },

  /** Two phases. A burst when you leave a drift (longer drift, longer burst) or skim something solid; and full flight,
   *  which a held tuck reaches after a moment and keeps until you leave the tuck. */
  boost: {
    /** Seconds of burst per second drifted in a bend, the shortest drift that counts, and the most you can store. */
    perDrift: 1.0,
    minDrift: 0.5,
    maxTime: 2.4,
    nearMiss: 0.9,
    nearWait: 0.6,
    /** A drift's burst fires once the bend asks for less than this share of the carve limit. */
    openLoad: 0.75,
    /** Push in g during a burst and in full flight, and the share of air drag removed. */
    push: 0.6,
    flightPush: 0.12,
    lessDrag: 0.3,
    /** Seconds of steady tuck above flightSpeed before full flight. */
    flightAfter: 1.5,
    flightSpeed: kmh(95),
    flightLevel: 0.7,
    /** Seconds to light up and to fade. */
    inTime: 0.18,
    outTime: 0.9,
    /** Extra cornering grip, as a share, so a burst does not throw you off the next bend. */
    grip: 0.12,
  },

  /** Momentum: the level above boost. Fills while riding fast and clean; when full, the top level opens. */
  momentum: {
    /** Seconds to fill at `fast` (nothing at `from`), and drifting round a bend. A near miss adds a lump. */
    from: kmh(100),
    fast: kmh(145),
    fillFast: 10,
    fillDrift: 5,
    nearMiss: 0.12,
    /** Lost per second: braking, riding below `slow`, touching an edge. A hard hit takes a lump. */
    slow: kmh(70),
    loseBrake: 0.5,
    loseSlow: 0.15,
    loseScrape: 0.6,
    loseImpact: 0.4,
    /** The top level closes below this, so one touch of the brake does not end it. */
    keep: 0.45,
    inTime: 0.5,
    outTime: 1.2,
    /** At the top level: push in g, share of air drag removed, share of extra grip. */
    push: 0.16,
    lessDrag: 0.3,
    grip: 0.2,
  },

  wobble: {
    /** Off for now: it got in the way of the fun. Everything below still works if this is switched back on. */
    enabled: false,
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
    loseSlide: 0.3,
    /** Points for a perfect slide and a near miss, before the multiplier. */
    slide: 300,
    slideFlow: 0.5,
    minSlide: 0.5,
    nearMiss: 30,
    nearGap: 0.6,
    nearSpeed: kmh(70),
    nearEvery: 50,
    /** Metres before a bend where a slide starts to count. */
    zoneBefore: 60,
    /** Drifts pay in full at the tight radius, and nothing in bends wider than the wide one. */
    tightRadius: 60,
    wideRadius: 190,
  },
};
