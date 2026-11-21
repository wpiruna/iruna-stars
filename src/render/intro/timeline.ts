/**
 * Timing of the title-screen intro (the attract loop): beats, easing, keyframed paths and which
 * players star in each pass of the loop. Pure functions of time, no Pixi: the whole intro can be
 * drawn at any instant (that is how the review video is recorded frame by frame).
 */
import { Rng } from '../../core/rng';

/** One pass of the loop, in seconds. */
export const LOOP_SECONDS = 20;

/** Start and end of each beat inside the loop. The logo flows into the sprint without a cut. */
export const BEATS = {
  logo: [0, 3.8],
  sprint: [3.8, 7.6],
  roster: [7.6, 11.6],
  goal: [11.6, 17.4],
  emilio: [17.4, LOOP_SECONDS],
} as const satisfies Record<string, readonly [number, number]>;

/** Moments when a wipe fully covers the screen (the cut happens underneath). */
export const CUTS = [0, BEATS.roster[0], BEATS.goal[0], BEATS.emilio[0]] as const;
/** Duration of a wipe, centred on its cut. */
export const WIPE_SECONDS = 0.7;

/**
 * The music (src/audio/music.ts) starts its loop with a stab on the logo landing: loop position 0
 * sounds at this instant of the intro. At 120 BPM the goal (14.62) and the cromos also land on beats.
 */
export const MUSIC_OFFSET = 0.62;

/** Sounds of the intro when the music is on, at their instant of the loop. */
export type IntroCue = 'whistle' | 'splash' | 'pass' | 'shot' | 'net' | 'goal' | 'goalWhistle';
export const CUES: readonly (readonly [number, IntroCue])[] = [
  [3.8, 'whistle'],
  [5.58, 'splash'],
  [12.05, 'pass'],
  [12.75, 'pass'],
  [14.4, 'shot'],
  [14.62, 'net'],
  [14.66, 'goal'],
  [14.95, 'goalWhistle'],
];

/** The cues passed when the intro goes from `from` to `to` (absolute seconds; the loop wraps). */
export function cuesBetween(from: number, to: number, out: IntroCue[]): IntroCue[] {
  out.length = 0;
  if (to <= from || to - from > 1) return out;
  for (const [at, cue] of CUES) {
    const k = Math.ceil((from - at) / LOOP_SECONDS);
    const time = at + k * LOOP_SECONDS;
    if (time > from && time <= to) out.push(cue);
  }
  return out;
}

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
/** Progress 0–1 of `t` between `a` and `b`. */
export const span = (t: number, a: number, b: number): number => clamp01((t - a) / (b - a));
export const smooth = (k: number): number => k * k * (3 - 2 * k);
export const easeOut = (k: number): number => 1 - (1 - k) ** 3;
export const easeIn = (k: number): number => k * k * k;
export const easeInOut = (k: number): number => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
/** Overshoots a little and settles: the "slam" of arcade captions. */
export const easeOutBack = (k: number, s = 1.9): number => 1 + (s + 1) * (k - 1) ** 3 + s * (k - 1) ** 2;
/** A bump that rises and falls back to 0 over 0–1. */
export const bump = (k: number): number => (k <= 0 || k >= 1 ? 0 : Math.sin(Math.PI * k));

/** Splits absolute intro time into the pass of the loop and the time inside it. */
export function loopTime(seconds: number): { pass: number; t: number } {
  const pass = Math.floor(seconds / LOOP_SECONDS);
  return { pass, t: seconds - pass * LOOP_SECONDS };
}

/** Easing of the segment that ends at a key. */
export type Ease = 'smooth' | 'linear' | 'out' | 'in';
const EASE: Record<Ease, (k: number) => number> = { smooth, linear: (k) => k, out: easeOut, in: easeIn };

/** A keyframe: at time `t` the point is at (x, y); `ease` shapes the way there from the previous key. */
export interface Key {
  t: number;
  x: number;
  y: number;
  ease?: Ease;
}

export interface Point {
  x: number;
  y: number;
}

/** Position on a keyframed path at time `t` (held before the first key and after the last). */
export function along(track: readonly Key[], t: number, out: Point): Point {
  const first = track[0];
  if (!first) {
    out.x = 0;
    out.y = 0;
    return out;
  }
  if (t <= first.t) {
    out.x = first.x;
    out.y = first.y;
    return out;
  }
  for (let i = 1; i < track.length; i++) {
    const b = track[i] as Key;
    if (t <= b.t) {
      const a = track[i - 1] as Key;
      const k = EASE[b.ease ?? 'smooth'](span(t, a.t, b.t));
      out.x = a.x + (b.x - a.x) * k;
      out.y = a.y + (b.y - a.y) * k;
      return out;
    }
  }
  const last = track[track.length - 1] as Key;
  out.x = last.x;
  out.y = last.y;
  return out;
}

const before: Point = { x: 0, y: 0 };
const after: Point = { x: 0, y: 0 };
/** Velocity on a path (units per second), by central difference. */
export function velocity(track: readonly Key[], t: number, out: Point): Point {
  const h = 1 / 60;
  along(track, t - h, before);
  along(track, t + h, after);
  out.x = (after.x - before.x) / (2 * h);
  out.y = (after.y - before.y) / (2 * h);
  return out;
}

/** Sum of decaying impulses (camera shake, flashes): each one jumps to `amount` at `at` and fades. */
export function impulses(list: readonly (readonly [at: number, amount: number])[], t: number, decay: number): number {
  let total = 0;
  for (const [at, amount] of list) if (t >= at) total += amount * Math.exp(-(t - at) * decay);
  return total;
}

export interface CastMember {
  keeper: boolean;
  /** Has a real photo: they go first. */
  photo: boolean;
}

/**
 * Who stars in each pass of the loop: `cards` faces for the roster, the field players whose
 * numbers swim in the pool, and the scorer. Each pass moves on through the squad, so everyone
 * gets their turn; the order is shuffled once with a fixed seed (same order every time).
 * `scorers` (data/portada.json) chooses who scores in each pass, in turn; the scorer always gets
 * his cromo in that pass, so you see his face before the goal.
 */
export function castFor<T extends CastMember>(
  squad: readonly T[],
  pass: number,
  cards: number,
  scorers: readonly T[] = [],
): { cards: T[]; field: T[]; scorer: T | null } {
  const rng = new Rng('intro-reparto');
  const withPhoto = rng.shuffle(squad.filter((p) => p.photo));
  const rest = rng.shuffle(squad.filter((p) => !p.photo));
  // Players with a photo first: placeholders only fill in when there are not enough photos.
  const order = withPhoto.length >= cards ? withPhoto : [...withPhoto, ...rest];
  const picked: T[] = [];
  if (order.length > 0) {
    const count = Math.min(cards, order.length);
    for (let i = 0; i < count; i++) picked.push(order[(pass * count + i) % order.length] as T);
  }
  const chosen = scorers.filter((p) => !p.keeper);
  let scorer: T | null = chosen[pass % Math.max(1, chosen.length)] ?? null;
  if (scorer && !picked.includes(scorer)) {
    // He takes the place of the last field player in the row (the keeper keeps his).
    let slot = -1;
    for (let i = picked.length - 1; i >= 0 && slot < 0; i--) if (!(picked[i] as T).keeper) slot = i;
    if (slot >= 0) picked[slot] = scorer;
    else picked.push(scorer);
  }
  const fieldPool = order.filter((p) => !p.keeper);
  const field = picked.filter((p) => !p.keeper);
  for (let i = 0; field.length < 6 && fieldPool.length > field.length && i < fieldPool.length; i++) {
    const candidate = fieldPool[(pass * 6 + i) % fieldPool.length] as T;
    if (!field.includes(candidate)) field.push(candidate);
  }
  if (!scorer) {
    const shooters = picked.filter((p) => !p.keeper);
    scorer = shooters[pass % Math.max(1, shooters.length)] ?? field[0] ?? null;
  }
  return { cards: picked, field: field.slice(0, 6), scorer };
}
