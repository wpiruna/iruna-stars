/**
 * The intro of the title screen: a 20-second attract loop drawn live with the pieces of the game
 * (the water, the pool, the players and their caps, the cromos with the real photos):
 *
 *   logo slams in → sprint for the ball → the squad as cromos → passes, shot and ¡GOOOL! → Emilio
 *
 * Every frame is a pure function of time, so it costs no memory per frame, it can be recorded
 * frame by frame and each pass of the loop stars different players (timeline.ts → castFor).
 * Nothing here is a video file: it weighs a few kilobytes of code.
 */
import { Container, Graphics, Sprite, Texture, type Renderer, type Text } from 'pixi.js';
import { STEP_MS } from '../../core/loop';
import { Rng } from '../../core/rng';
import type { Position } from '../../data/model';
import type { Field } from '../../sim/field';
import { actorTextures, BallView, SwimmerView } from '../actors';
import { Camera, TILT } from '../camera';
import { auraRingTexture, glowTexture, rippleTexture, type CapColor } from '../caps';
import { PoolView } from '../pool';
import type { QualityProfile } from '../quality';
import { Water } from '../water';
import {
  caption,
  Card,
  CYAN,
  INK,
  LogoArt,
  NAVY,
  plain,
  POSITION_TINT,
  raysTexture,
  sparkleTexture,
  speedLinesTexture,
  vignetteTexture,
  WHITE,
  Wipe,
  YELLOW,
} from './art';
import {
  along,
  BEATS,
  bump,
  castFor,
  clamp01,
  CUTS,
  easeIn,
  easeInOut,
  easeOut,
  easeOutBack,
  impulses,
  LOOP_SECONDS,
  loopTime,
  span,
  velocity,
  WIPE_SECONDS,
  type Key,
  type Point,
} from './timeline';

export interface IntroPlayer {
  number: number;
  nickname: string;
  position: Position;
  keeper: boolean;
  /** Has a real photo (the others use the drawn placeholder). */
  photo: boolean;
  photoUrl: string;
  /** The special photo (goal card); the main one when there is no second. */
  specialUrl: string;
}

export interface IntroConfig {
  field: Field;
  ourCap: 'white' | 'blue';
  squad: IntroPlayer[];
  /** Who scores in each pass of the loop, in turn (empty = it rotates through the squad). */
  scorers: IntroPlayer[];
  /** Dorsal of our goalkeeper, for the red cap. */
  keeperNumber: number;
  shieldUrl: string;
  teamName: string;
  logoUrl?: string;
  emilio: { name: string; role: string; photoUrl: string; lines: string[] };
}

const STEP_SECONDS = STEP_MS / 1000;
const CARDS = 6;
const AURA = 0x3ee07a;
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const lerpAngle = (a: number, b: number, k: number): number => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const k = (t: number, x: number, y: number, ease?: Key['ease']): Key => (ease ? { t, x, y, ease } : { t, x, y });
/** Scratch points, one per use, so no helper overwrites another's (and no allocation per frame). */
const AT: Point = { x: 0, y: 0 };
const LOOK: Point = { x: 0, y: 0 };
const VEL: Point = { x: 0, y: 0 };
const HAND: Point = { x: 0, y: 0 };

/** Our six field positions in the attack on the right goal (slot names used by the play). */
const LW = 0;
const LD = 1;
const PT = 2;
const RD = 3;
const RW = 4;
const CB = 5;

interface Actor {
  view: SwimmerView;
  ours: boolean;
  keeper: boolean;
  slot: number;
  sprint: Key[];
  goal: Key[];
  /** Phase offset so they do not all bob together. */
  phase: number;
}

interface Burst {
  at: number;
  x: number;
  y: number;
  /** World bursts live in the pool (metres, with height); the others on the screen. */
  world: boolean;
  first: number;
  count: number;
}

interface Drop {
  vx: number;
  vy: number;
  vz: number;
  life: number;
  size: number;
  tint: number;
}

interface Wake {
  at: number;
  x: number;
  y: number;
  size: number;
  life: number;
}

export class IntroView {
  readonly view = new Container();
  /** Everything that shakes. The wipe and the flash stay still on top. */
  private readonly scene = new Container();
  private readonly water = new Water();
  private readonly pool: PoolView;
  private readonly camera: Camera;
  private readonly pitch = new Container();
  private readonly wakeLayer = new Container();
  private readonly shadowLayer = new Container();
  private readonly actorLayer = new Container();
  private readonly worldDrops = new Container();
  private readonly ball: BallView;
  private readonly aura: Sprite;
  private readonly auraRing: Sprite;
  private readonly actors: Actor[] = [];
  private readonly dim = new Graphics();
  private readonly vignette: Sprite;
  private readonly rays: Sprite;
  private readonly speedLines: Sprite;
  private readonly rings: Sprite[] = [];
  private readonly logo = new LogoArt();
  private readonly sparkles: Sprite[] = [];
  private readonly glint: Sprite;
  private readonly whistle: Text;
  private readonly sprintWon: Text;
  private readonly libre: Text;
  private readonly goalText: Text;
  private readonly rosterTitle: Text;
  private readonly rosterSub: Text;
  private readonly cards: Card[] = [];
  private readonly goalCard = new Card(170, 'GOLEADOR');
  private readonly emilio = new Container();
  private readonly emilioFace = new Sprite();
  private readonly emilioName: Text;
  private readonly bubble = new Container();
  private readonly bubbleShape = new Graphics();
  private readonly bubbleText: Text;
  private readonly screenDrops = new Container();
  private readonly wipe = new Wipe();
  private readonly flash = new Graphics();

  private readonly bursts: Burst[] = [];
  private readonly drops: Drop[] = [];
  private readonly wakes: Wake[] = [];
  private readonly dropSprites: Sprite[] = [];
  private readonly wakeSprites: Sprite[] = [];
  private readonly screenDropSprites: Sprite[] = [];
  private readonly textures = new Map<string, Texture>();

  private width = 1280;
  private height = 720;
  private time = 0;
  private pass = -1;
  private caustics = 1;
  private particleAmount = 1;
  private spin = 0;
  /** Recording: time only moves when asked to (seek). */
  paused = false;
  /** Resolves when every photo is loaded (the recording waits for it). */
  readonly ready: Promise<void>;
  private cast: ReturnType<typeof castFor<IntroPlayer>> = { cards: [], field: [], scorer: null };
  private readonly ballAt = { x: 0, y: 0, z: 0, speed: 0, holder: -1 };

  constructor(
    private readonly renderer: Renderer,
    private readonly config: IntroConfig,
  ) {
    const { field } = config;
    this.camera = new Camera(new Rng('intro-camara'), field.length / 2);
    this.pool = new PoolView(field);
    this.ball = new BallView(renderer, 7);
    const glow = glowTexture(renderer);
    this.aura = new Sprite(glow);
    this.aura.anchor.set(0.5);
    this.aura.tint = AURA;
    this.auraRing = new Sprite(auraRingTexture(renderer));
    this.auraRing.anchor.set(0.5);
    this.auraRing.tint = AURA;
    this.actorLayer.sortableChildren = true;
    this.buildActors();
    this.actorLayer.addChild(...this.ball.trail, this.ball.ball);
    this.shadowLayer.addChild(this.ball.shadow);
    this.pitch.addChild(this.pool.floor, this.wakeLayer, this.aura, this.auraRing, this.shadowLayer, this.actorLayer, this.pool.front, this.worldDrops);

    this.vignette = new Sprite(vignetteTexture(renderer));
    this.vignette.anchor.set(0.5);
    this.rays = new Sprite(raysTexture(renderer));
    this.rays.anchor.set(0.5);
    this.rays.blendMode = 'add';
    this.speedLines = new Sprite(speedLinesTexture(renderer));
    this.speedLines.anchor.set(0.5);
    this.speedLines.alpha = 0;
    const ring = rippleTexture(renderer);
    for (let i = 0; i < 3; i++) {
      const s = new Sprite(ring);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      this.rings.push(s);
    }
    const sparkle = sparkleTexture(renderer);
    for (let i = 0; i < 8; i++) {
      const s = new Sprite(sparkle);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      s.tint = i % 3 === 0 ? CYAN : 0xfff3a6;
      this.sparkles.push(s);
      this.logo.view.addChild(s);
    }
    this.glint = new Sprite(sparkle);
    this.glint.anchor.set(0.5);
    this.glint.blendMode = 'add';
    this.logo.view.addChild(this.glint);

    this.whistle = caption('¡PRIIII!', 60, WHITE);
    this.sprintWon = caption('¡SPRINT GANADO!', 118);
    this.libre = caption('¡LIBRE!', 40);
    this.goalText = caption('¡GOOOL!', 190);
    this.rosterTitle = caption('LOS STARS', 92);
    this.rosterTitle.skew.set(-0.16, 0);
    this.rosterSub = plain(config.teamName.toUpperCase(), 30, CYAN, { letterSpacing: 4, stroke: { color: INK, width: 5 } });
    this.rosterSub.skew.set(-0.16, 0);
    const photoWidth = 178;
    for (let i = 0; i < CARDS; i++) this.cards.push(new Card(photoWidth));

    // Emilio: round photo with a yellow ring, name plate, and a speech bubble.
    this.emilioFace.anchor.set(0.5);
    const faceRing = new Graphics().circle(6, 10, 122).fill({ color: INK, alpha: 0.5 }).circle(0, 0, 122).fill(YELLOW).stroke({ color: INK, width: 5 });
    this.emilioName = caption(config.emilio.name.toUpperCase(), 46, WHITE);
    const role = plain(config.emilio.role.toUpperCase(), 24, CYAN, { letterSpacing: 3, stroke: { color: INK, width: 5 } });
    this.emilioName.position.set(0, 150);
    role.position.set(0, 188);
    this.emilio.addChild(faceRing, this.emilioFace, this.emilioName, role);
    this.bubbleText = plain('', 50, INK, { wordWrap: true, wordWrapWidth: 620, align: 'center', lineHeight: 56 });
    this.bubble.addChild(this.bubbleShape, this.bubbleText);

    this.scene.addChild(
      this.water.view,
      this.pitch,
      this.dim,
      this.vignette,
      this.rays,
      this.speedLines,
      ...this.rings,
      this.rosterTitle,
      this.rosterSub,
      ...this.cards.map((c) => c.view),
      this.goalCard.view,
      this.emilio,
      this.bubble,
      this.whistle,
      this.libre,
      this.sprintWon,
      this.goalText,
      this.logo.view,
      this.screenDrops,
    );
    this.view.addChild(this.scene, this.wipe.view, this.flash);
    this.planEffects();
    this.ready = this.loadImages();
    this.applyPass(0);
  }

  // ---------------------------------------------------------------------------------- setup ---

  private buildActors(): void {
    const { field } = this.config;
    const goal = field.goalRight;
    const ys = [3.5, 6, 8.5, 11.5, 14, 16.5];
    const at = (d: number, lateral: number): Point => ({ x: goal.x - d, y: goal.y - lateral });
    const arc: Point[] = [at(2.3, 5.8), at(4.8, 3.6), at(6.5, 0), at(4.8, -3.6), at(2.3, -5.8), at(2.2, 0)];
    const shooterEnd: Point = at(3.4, -2);
    const scorerSpot = shooterEnd;
    const keeperSpot: Point = { x: goal.x - 0.45, y: goal.y };
    const marking = (p: Point): Point => {
      const dx = keeperSpot.x - p.x;
      const dy = keeperSpot.y - p.y;
      const d = Math.hypot(dx, dy) || 1;
      return { x: p.x + (dx / d) * 0.95, y: p.y + (dy / d) * 0.95 };
    };
    const huddle = (i: number): Point => {
      const a = -Math.PI / 2 + (i - 2.5) * 1.05;
      return { x: scorerSpot.x + Math.cos(a) * 1.45, y: scorerSpot.y + Math.sin(a) * 1.25 };
    };

    // Sprint (logo + sprint beats): both teams lined up on their goal lines, then the race.
    const oursSprint: Key[][] = [];
    const theirsSprint: Key[][] = [];
    const oursTargets: Point[] = [
      { x: 6.0, y: 5.0 },
      { x: 7.6, y: 7.2 },
      { x: 0, y: 0 },
      { x: 7.8, y: 12.6 },
      { x: 6.6, y: 14.4 },
      { x: 5.2, y: 15.8 },
    ];
    const theirTargets: Point[] = [
      { x: 19.2, y: 4.8 },
      { x: 17.6, y: 7.0 },
      { x: 17.0, y: 8.9 },
      { x: 0, y: 0 },
      { x: 18.0, y: 13.4 },
      { x: 19.4, y: 15.4 },
    ];
    for (let i = 0; i < 6; i++) {
      const y0 = ys[i] as number;
      const d = 0.04 * i;
      if (i === 2) {
        oursSprint.push([k(3.8, 1.0, y0), k(4.25, 2.0, 8.6, 'in'), k(5.3, 11.6, 9.8, 'linear'), k(5.6, 12.15, 9.88, 'out'), k(7.6, 11.7, 9.8)]);
      } else {
        const t = oursTargets[i] as Point;
        oursSprint.push([k(3.8 + d, 1.0, y0), k(4.2 + d, 1.9, y0 + (t.y - y0) * 0.08, 'in'), k(6.7 + d, t.x, t.y, 'out')]);
      }
      if (i === 3) {
        theirsSprint.push([k(3.8, 24.0, y0), k(4.25, 23.0, 11.4, 'in'), k(5.35, 13.9, 10.45, 'linear'), k(5.85, 13.05, 10.3, 'out'), k(7.6, 13.4, 10.6)]);
      } else {
        const t = theirTargets[i] as Point;
        theirsSprint.push([k(3.82 + d, 24.0, y0), k(4.22 + d, 23.1, y0 + (t.y - y0) * 0.08, 'in'), k(6.75 + d, t.x, t.y, 'out')]);
      }
    }

    // The play (goal beat): passes round the arc, the right driver goes in and scores; then everyone
    // swims to him.
    const oursGoal: Key[][] = [];
    const theirsGoal: Key[][] = [];
    for (let slot = 0; slot < 6; slot++) {
      const p = arc[slot] as Point;
      const h = huddle(slot);
      const arrive = 15.6 + (slot % 3) * 0.2;
      if (slot === RD) {
        oursGoal.push([k(11.6, p.x, p.y), k(13.25, p.x, p.y), k(13.75, shooterEnd.x, shooterEnd.y)]);
      } else {
        oursGoal.push([k(11.6, p.x, p.y), k(14.75 + slot * 0.04, p.x, p.y), k(arrive, h.x, h.y, 'smooth')]);
      }
      const m = slot === CB ? { x: goal.x - 1.35, y: goal.y + 0.25 } : marking(p);
      if (slot === RD) {
        theirsGoal.push([k(11.6, m.x, m.y), k(13.3, m.x, m.y), k(14.2, m.x + 0.15, m.y - 0.3), k(16.5, m.x + 0.6, m.y - 0.4)]);
      } else {
        // After the goal the defenders drift back towards their goal, heads down.
        theirsGoal.push([k(11.6, m.x, m.y), k(14.9, m.x, m.y), k(16.8, m.x + 0.6, lerp(m.y, goal.y, 0.15))]);
      }
    }

    const addActor = (ours: boolean, keeper: boolean, slot: number, sprint: Key[], goalTrack: Key[]): void => {
      const view = new SwimmerView(this.renderer);
      this.actorLayer.addChild(view.view);
      this.actors.push({ view, ours, keeper, slot, sprint, goal: goalTrack, phase: this.actors.length * 0.83 });
    };
    for (let slot = 0; slot < 6; slot++) addActor(true, false, slot, oursSprint[slot] as Key[], oursGoal[slot] as Key[]);
    for (let slot = 0; slot < 6; slot++) addActor(false, false, slot, theirsSprint[slot] as Key[], theirsGoal[slot] as Key[]);
    // Keepers: ours at the left goal in the sprint (and off screen in the play), theirs in front of
    // the right goal; the play moves theirs by hand (it dives).
    addActor(true, true, 6, [k(0, 0.55, 10)], [k(0, 0.55, 10)]);
    addActor(false, true, 6, [k(0, field.length - 0.55, 10)], [k(0, keeperSpot.x, keeperSpot.y)]);
    const rival = this.actors[this.actors.length - 1];
    if (rival) rival.view.setCap('red', 1);
    this.actors.forEach((a, i) => {
      if (!a.ours && !a.keeper) a.view.setCap(this.theirCap(), i - 4);
    });
  }

  private ourCapColor(): CapColor {
    return this.config.ourCap;
  }

  private theirCap(): CapColor {
    return this.config.ourCap === 'white' ? 'blue' : 'white';
  }

  /** Splashes and wakes are planned once; each frame only reads them. */
  private planEffects(): void {
    const rng = new Rng('intro-agua');
    const burst = (at: number, x: number, y: number, strength: number, world = true, count = 0): void => {
      const n = count || Math.round(10 + strength * 26);
      this.bursts.push({ at, x, y, world, first: this.drops.length, count: n });
      for (let i = 0; i < n; i++) {
        const angle = rng.range(0, Math.PI * 2);
        if (world) {
          const speed = (0.6 + rng.next() * 2.4) * (0.5 + strength);
          this.drops.push({
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            vz: (2 + rng.next() * 3.5) * (0.5 + strength * 0.8),
            life: 0.45 + rng.next() * 0.45,
            size: 0.35 + rng.next() * 0.65,
            tint: 0xffffff,
          });
        } else {
          const speed = rng.range(250, 1100) * strength;
          this.drops.push({
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed * 0.75 - rng.range(250, 700),
            vz: 0,
            life: rng.range(0.6, 1.1),
            size: rng.range(0.7, 2.1),
            tint: rng.chance(0.35) ? CYAN : 0xffffff,
          });
        }
      }
    };
    // Logo: a burst of water behind the letters as they land (screen, centred on the logo).
    burst(0.62, 0, 0, 1, false, 70);
    // Sprint: everyone kicks off the wall, then the ball is grabbed.
    for (const a of this.actors) {
      if (a.keeper) continue;
      const start = a.sprint[0];
      if (start) burst(start.t + 0.05, start.x, start.y, 0.35);
    }
    burst(5.58, 12.4, 10, 1.1);
    burst(5.9, 13.1, 10.3, 0.5);
    // The play: catches, release, the net, the keeper's dive and the celebration.
    const goal = this.config.field.goalRight;
    burst(12.47, goal.x - 4.8, goal.y - 3.6, 0.35);
    burst(13.27, goal.x - 4.8, goal.y + 3.6, 0.4);
    burst(14.4, goal.x - 3.4, goal.y + 2, 0.55);
    burst(14.62, goal.x - 0.2, goal.y - 1.15, 1.2);
    burst(14.66, goal.x - 0.5, goal.y - 0.9, 0.9);
    burst(15.0, goal.x - 3.4, goal.y + 2, 0.8);
    burst(15.45, goal.x - 3.0, goal.y + 1.4, 0.7);
    burst(15.9, goal.x - 3.9, goal.y + 2.6, 0.7);

    // Wakes: a ripple every 0.15 s behind anyone swimming fast.
    for (const a of this.actors) {
      for (const [track, from, to] of [
        [a.sprint, 3.8, BEATS.sprint[1]],
        [a.goal, BEATS.goal[0], BEATS.emilio[1]],
      ] as const) {
        for (let t = from; t < to; t += 0.2) {
          velocity(track, t, VEL);
          const speed = Math.hypot(VEL.x, VEL.y);
          if (speed < 1) continue;
          along(track, t, AT);
          this.wakes.push({ at: t, x: AT.x, y: AT.y, size: Math.min(0.45, 0.12 + speed * 0.035), life: 0.7 });
        }
      }
    }
    this.wakes.push({ at: 5.58, x: 12.4, y: 10, size: 1.4, life: 1.3 });
    this.wakes.push({ at: 14.62, x: goal.x - 0.3, y: goal.y - 1.1, size: 1.6, life: 1.3 });

    const dot = actorTextures(this.renderer).dot;
    for (let i = 0; i < 170; i++) {
      const s = new Sprite(dot);
      s.anchor.set(0.5);
      s.visible = false;
      this.worldDrops.addChild(s);
      this.dropSprites.push(s);
    }
    for (let i = 0; i < 80; i++) {
      const s = new Sprite(dot);
      s.anchor.set(0.5);
      s.visible = false;
      this.screenDrops.addChild(s);
      this.screenDropSprites.push(s);
    }
    const ring = rippleTexture(this.renderer);
    for (let i = 0; i < 110; i++) {
      const s = new Sprite(ring);
      s.anchor.set(0.5);
      s.blendMode = 'add';
      s.visible = false;
      this.wakeLayer.addChild(s);
      this.wakeSprites.push(s);
    }
  }

  /** Loads every photo the loop can show; until then the cards show the drawn placeholder colour. */
  private async loadImages(): Promise<void> {
    const urls = new Set<string>([this.config.shieldUrl, this.config.emilio.photoUrl]);
    if (this.config.logoUrl) urls.add(this.config.logoUrl);
    for (const p of this.config.squad) {
      urls.add(p.photoUrl);
      urls.add(p.specialUrl);
    }
    await Promise.all(
      [...urls].map(async (url) => {
        const texture = await loadTexture(url);
        if (texture) this.textures.set(url, texture);
      }),
    );
    const shield = this.textures.get(this.config.shieldUrl);
    if (shield) {
      this.logo.setShield(shield);
      this.wipe.setShield(shield);
    }
    const custom = this.config.logoUrl ? this.textures.get(this.config.logoUrl) : undefined;
    if (custom) this.logo.setCustom(custom);
    const face = this.textures.get(this.config.emilio.photoUrl);
    if (face) this.emilioFace.texture = this.roundPhoto(face, 112);
    this.pass = -1;
  }

  /** Bakes a photo into a disc once (the face sits in the upper part of a 3:4 portrait). */
  private roundPhoto(texture: Texture, radius: number): Texture {
    const holder = new Container();
    const photo = new Sprite(texture);
    const scale = (radius * 2) / texture.width;
    photo.scale.set(scale);
    photo.position.set(-radius, -texture.height * scale * 0.44);
    const mask = new Graphics().circle(0, 0, radius).fill(0xffffff);
    photo.mask = mask;
    holder.addChild(photo, mask);
    const baked = this.renderer.generateTexture({ target: holder, resolution: 2, antialias: true });
    holder.destroy({ children: true });
    return baked;
  }

  /** Each pass of the loop stars other players: caps in the water, cromos and the scorer. */
  private applyPass(pass: number): void {
    this.pass = pass;
    this.cast = castFor(this.config.squad, pass, CARDS, this.config.scorers);
    const { field, scorer } = this.cast;
    // The scorer swims as the right driver; the others fill the rest of the arc in order.
    const order = scorer ? [...field.filter((p) => p !== scorer)] : [...field];
    if (scorer) order.splice(RD, 0, scorer);
    for (const a of this.actors) {
      if (!a.ours) continue;
      if (a.keeper) a.view.setCap('red', this.config.keeperNumber);
      else a.view.setCap(this.ourCapColor(), order[a.slot]?.number ?? a.slot + 2);
    }
    this.cast.cards.forEach((p, i) => {
      const card = this.cards[i];
      const texture = this.textures.get(p.photoUrl);
      if (card && texture) card.set(texture, p.number, p.nickname, POSITION_TINT[p.position]);
      if (card) card.view.visible = Boolean(texture);
    });
    for (let i = this.cast.cards.length; i < CARDS; i++) {
      const card = this.cards[i];
      if (card) card.view.visible = false;
    }
    const special = scorer ? this.textures.get(scorer.specialUrl) : undefined;
    if (scorer && special) this.goalCard.set(special, scorer.number, scorer.nickname, POSITION_TINT[scorer.position]);
    this.goalCard.view.visible = Boolean(scorer && special);
    const lines = this.config.emilio.lines;
    this.bubbleText.text = lines.length > 0 ? (lines[pass % lines.length] as string) : '¡Al agua!';
    this.drawBubble();
  }

  private drawBubble(): void {
    const w = Math.max(300, this.bubbleText.width + 70);
    const h = this.bubbleText.height + 50;
    this.bubbleShape
      .clear()
      .poly([-w / 2 + 40, h / 2 - 6, -w / 2 - 50, h / 2 + 46, -w / 2 + 110, h / 2 - 6])
      .fill(0xffffff)
      .stroke({ color: INK, width: 5 })
      .roundRect(-w / 2, -h / 2, w, h, 26)
      .fill(0xffffff)
      .stroke({ color: INK, width: 5 })
      .rect(-w / 2 + 44, h / 2 - 10, 62, 12)
      .fill(0xffffff);
  }

  // ------------------------------------------------------------------------------- frame loop ---

  layout(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.water.resize(width, height);
    this.camera.setViewport(width, height);
    this.wipe.layout(width, height);
    this.dim.clear().rect(0, 0, width, height).fill(NAVY);
    this.flash.clear().rect(0, 0, width, height).fill(0xffffff);
    this.vignette.position.set(width / 2, height / 2);
    this.vignette.width = width * 1.25;
    this.vignette.height = height * 1.35;
    const diagonal = Math.hypot(width, height);
    this.speedLines.position.set(width / 2, height / 2);
    this.speedLines.scale.set((diagonal / 1800) * 1.15, (diagonal / 1800) * 1.15 * 0.8);
  }

  step(): void {
    if (!this.paused) this.time += STEP_SECONDS;
  }

  /** Seconds since the intro began (the music follows and leads it). */
  get now(): number {
    return this.time;
  }

  /** Jumps to an instant of the intro (recording, the music clock). */
  seek(seconds: number): void {
    this.time = seconds;
  }

  render(alpha: number, profile: QualityProfile): void {
    this.caustics = profile.caustics;
    this.particleAmount = profile.particles;
    this.draw(this.time + (this.paused ? 0 : alpha * STEP_SECONDS));
  }

  /** Draws the intro as it is at `seconds`. */
  draw(seconds: number): void {
    const { pass, t } = loopTime(seconds);
    if (pass !== this.pass) this.applyPass(pass);
    const W = this.width;
    const H = this.height;

    const pitchOn = t < BEATS.roster[0] || t >= BEATS.goal[0];
    this.pitch.visible = pitchOn;
    if (pitchOn) this.drawPitch(t, seconds);
    else this.drawWaterOnly(seconds);

    this.drawOverlays(t, W, H);
    this.drawLogo(t, W, H);
    this.drawSprintCaptions(t, W, H);
    this.drawRoster(t, W, H);
    this.drawGoalCaptions(t, W, H);
    this.drawEmilio(t, W, H);
    this.drawScreenDrops(t, W, H);

    // Shake, flashes and the wipe.
    const shake = impulses(SHAKES, t, 9);
    this.scene.position.set(Math.sin(t * 83.1) * shake, Math.cos(t * 71.7) * shake);
    this.flash.alpha = Math.min(0.85, impulses(FLASHES, t, 7));
    let wipe = -1;
    for (const cut of CUTS) {
      // The cut at 0 is also the one at the end of the loop.
      for (let at = cut; at <= LOOP_SECONDS; at += LOOP_SECONDS) {
        const k = (t - (at - WIPE_SECONDS / 2)) / WIPE_SECONDS;
        if (k > 0 && k < 1) wipe = k;
        if (cut !== 0) break;
      }
    }
    this.wipe.place(wipe < 0 ? 0 : easeInOut(wipe));
  }

  // ------------------------------------------------------------------------------------ pool ---

  private fitAll(): number {
    const { field } = this.config;
    return Math.min(this.width / (field.length + 5), this.height / ((field.width + 1.6) * TILT));
  }

  private frameCamera(t: number): void {
    const fit = this.fitAll();
    let x = 12.5;
    let y = 10;
    let ppm = fit;
    if (t < BEATS.roster[0]) {
      const dive = easeInOut(span(t, 3.3, 5.45));
      const push = smoothPush(t, 5.6, 7.6);
      x = lerp(12.5, 12.3, dive);
      y = lerp(10, 9.95, dive);
      ppm = fit * (1 + 0.04 * span(t, 0, 3.3)) * lerp(1, 1.5, dive) * (1 + 0.12 * push);
    } else {
      const a = easeInOut(span(t, 13.4, 14.3));
      const b = easeOut(span(t, 14.3, 14.6));
      const c = easeInOut(span(t, 14.62, 15.7));
      x = lerp(lerp(lerp(18.7, 21.3, a), 22.4, b), 21.1, c);
      y = lerp(lerp(lerp(10, 11.0, a), 10.3, b), 11.3, c);
      ppm = fit * lerp(lerp(lerp(1.42, 2.05, a), 2.3, b), 1.85, c) * (1 + 0.025 * span(t, 11.6, 13.4));
    }
    this.camera.frame({ x, y, ppm }, true);
  }

  private drawWaterOnly(seconds: number): void {
    this.camera.frame({ x: 12.5 + Math.sin(seconds * 0.2) * 2, y: 10, ppm: this.fitAll() * 1.3 }, true);
    this.syncWater(seconds);
  }

  private syncWater(seconds: number): void {
    const { camera } = this;
    this.water.setView(-camera.offsetX / camera.scale, -camera.offsetY / (camera.scale * TILT), TILT);
    this.water.update(seconds, this.caustics, camera.scale);
  }

  private drawPitch(t: number, seconds: number): void {
    const { camera } = this;
    this.frameCamera(t);
    this.syncWater(seconds);
    this.pool.sync(camera);
    const goal = this.config.field.goalRight;
    const net = t >= 14.62 && t < 17.4 ? 0.7 * Math.exp(-(t - 14.62) * 4.5) : 0;
    this.pool.setNetBulge(goal, -1.15, 0.72, net);
    const scale = camera.actorScale * 0.85;
    const sprint = t < BEATS.roster[0];

    this.placeBall(t, sprint);
    const ballX = camera.projectX(this.ballAt.x, this.ballAt.z);
    const ballY = camera.projectY(this.ballAt.y, this.ballAt.z);
    this.spin += this.ballAt.speed * 0.02;
    this.ball.place(ballX, ballY, camera.projectX(this.ballAt.x), camera.projectY(this.ballAt.y), this.ballAt.z, scale, this.ballAt.speed, this.spin);
    this.ball.shadow.visible = this.ballAt.holder < 0 || this.ballAt.z > 0.4;

    for (let i = 0; i < this.actors.length; i++) this.poseActor(this.actors[i] as Actor, i, t, sprint, scale, ballX, ballY);

    // The aura of "the one you control" under the ball carrier, like in a match.
    const holder = this.actors[this.ballAt.holder];
    const showAura = holder !== undefined && !sprint && t < 14.4;
    this.aura.visible = showAura;
    this.auraRing.visible = showAura;
    if (holder && showAura) {
      along(holder.goal, t, AT);
      const sx = camera.projectX(AT.x);
      const sy = camera.projectY(AT.y);
      const pulse = Math.sin(t * 5);
      this.aura.position.set(sx, sy);
      this.aura.scale.set((1.7 + 0.08 * pulse) * scale, (1.7 + 0.08 * pulse) * scale * TILT);
      this.auraRing.position.set(sx, sy);
      this.auraRing.scale.set((0.82 + 0.04 * pulse) * scale, (0.82 + 0.04 * pulse) * scale * TILT);
    }
    this.drawWorldEffects(t, scale);
  }

  /** Where the ball is: floating, held, passed or shot. */
  private placeBall(t: number, sprint: boolean): void {
    const b = this.ballAt;
    b.speed = 0;
    b.holder = -1;
    const goal = this.config.field.goalRight;
    if (sprint) {
      const sprinter = 2;
      if (t < 5.55) {
        b.x = 12.5;
        b.y = 10;
        b.z = 0.06 + Math.sin(t * 2.4) * 0.03;
        return;
      }
      this.hand(this.actors[sprinter] as Actor, t, true, 0.38, 0.42, lerp(0.35, 1.25, easeOut(span(t, 5.62, 6.0))));
      const grab = easeOut(span(t, 5.55, 5.68));
      b.x = lerp(12.5, HAND.x, grab);
      b.y = lerp(10, HAND.y, grab);
      b.z = lerp(0.06, this.handZ, grab);
      b.holder = sprinter;
      return;
    }
    // The play. Actor index = slot for our field players.
    const hold = (slot: number, forward: number, side: number, z: number): void => {
      this.hand(this.actors[slot] as Actor, t, false, forward, side, z);
      b.x = HAND.x;
      b.y = HAND.y;
      b.z = this.handZ;
      b.holder = slot;
    };
    const pass = (from: number, to: number, t0: number, t1: number, lob: number): void => {
      const k = span(t, t0, t1);
      this.hand(this.actors[from] as Actor, t0, false, 0.38, 0.42, 0.4);
      const ax = HAND.x;
      const ay = HAND.y;
      this.hand(this.actors[to] as Actor, t1, false, 0.38, 0.42, 0.4);
      b.x = lerp(ax, HAND.x, k);
      b.y = lerp(ay, HAND.y, k);
      b.z = 0.4 + lob * bump(k);
      b.speed = 8;
    };
    if (t < 12.05) hold(PT, 0.38, 0.42, 0.4);
    else if (t < 12.45) pass(PT, LD, 12.05, 12.45, 0.9);
    else if (t < 12.75) hold(LD, 0.38, 0.42, 0.4);
    else if (t < 13.25) pass(LD, RD, 12.75, 13.25, 2.3);
    else if (t < 14.4) {
      const cock = easeInOut(span(t, 13.75, 14.3));
      hold(RD, lerp(0.38, -0.25, cock), lerp(0.42, 0.55, cock), lerp(0.4, 1.45, cock));
    } else if (t < 14.62) {
      this.hand(this.actors[RD] as Actor, 14.4, false, -0.25, 0.55, 1.45);
      const k = span(t, 14.4, 14.62);
      b.x = lerp(HAND.x, goal.x + 0.3, k);
      b.y = lerp(HAND.y, goal.y - 1.15, k);
      b.z = lerp(1.45, 0.72, k);
      b.speed = 24;
    } else {
      const k = easeOut(span(t, 14.62, 15.1));
      b.x = lerp(goal.x + 0.3, goal.x + 0.55, k);
      b.y = lerp(goal.y - 1.15, goal.y - 1.05, k);
      b.z = lerp(0.72, 0.12, k);
    }
  }

  private handZ = 0;
  /** World point of an actor's ball hand: `forward` along his chest, `side` to his right. */
  private hand(actor: Actor, t: number, sprint: boolean, forward: number, side: number, z: number): void {
    const facing = this.facingOf(actor, t, sprint);
    along(sprint ? actor.sprint : actor.goal, t, HAND);
    const x = HAND.x + Math.cos(facing) * forward - Math.sin(facing) * side;
    const y = HAND.y + Math.sin(facing) * forward + Math.cos(facing) * side;
    HAND.x = x;
    HAND.y = y;
    this.handZ = z;
  }

  /** Direction an actor's chest points to: where he swims, or what he is looking at. */
  private facingOf(actor: Actor, t: number, sprint: boolean): number {
    if (actor.keeper) return actor.ours ? 0 : Math.PI;
    const track = sprint ? actor.sprint : actor.goal;
    velocity(track, t, VEL);
    const speed = Math.hypot(VEL.x, VEL.y);
    const move = Math.atan2(VEL.y, VEL.x);
    along(track, t, AT);
    const goal = this.config.field.goalRight;
    LOOK.x = this.ballAt.x;
    LOOK.y = this.ballAt.y;
    if (sprint) {
      if (t < 5.6) {
        LOOK.x = actor.ours ? 24 : 1;
        LOOK.y = AT.y;
      }
    } else if (t >= 14.8 && actor.ours) {
      if (actor.slot === RD) return -Math.PI / 2;
      along((this.actors[RD] as Actor).goal, t, LOOK);
    } else if (actor.ours && actor.slot === PT && t < 12.05) {
      along((this.actors[LD] as Actor).goal, t, LOOK);
    } else if (actor.ours && actor.slot === LD && t >= 12.3 && t < 12.75) {
      along((this.actors[RD] as Actor).goal, t, LOOK);
    } else if (actor.ours && actor.slot === RD && t >= 13.2) {
      LOOK.x = goal.x;
      LOOK.y = goal.y - 0.8;
    }
    const look = Math.atan2(LOOK.y - AT.y, LOOK.x - AT.x);
    return lerpAngle(look, move, clamp01((speed - 0.3) / 0.9));
  }

  private poseActor(actor: Actor, index: number, t: number, sprint: boolean, scale: number, ballX: number, ballY: number): void {
    const { camera } = this;
    const track = sprint ? actor.sprint : actor.goal;
    const facing = this.facingOf(actor, t, sprint);
    velocity(track, t, VEL);
    const speed = Math.hypot(VEL.x, VEL.y);
    along(track, t, AT);
    let x = AT.x;
    let y = AT.y;
    const time = t + actor.phase;
    // Our keeper only shows in the sprint; in the play he is at the other end of the pool.
    actor.view.view.visible = !(actor.keeper && actor.ours && !sprint);

    if (actor.keeper) {
      let stretch = 0;
      if (!sprint && !actor.ours) {
        // Theirs follows the ball across his goal, then dives for the shot: too late.
        const goal = this.config.field.goalRight;
        const follow = t < 14.4 ? Math.max(-1.1, Math.min(1.1, (this.ballAt.y - goal.y) * 0.3)) : 0.6;
        const dive = easeOut(span(t, 14.45, 14.72));
        y = lerp(goal.y + follow, goal.y - 0.95, dive);
        stretch = dive * (1 - easeInOut(span(t, 15.2, 15.9)));
        x += Math.sin(time * 2) * 0.05;
      }
      y += Math.sin(time * 1.7) * 0.06;
      // Facing the field from the right goal, his right hand is the one towards the top post.
      actor.view.pose({
        x: camera.projectX(x),
        y: camera.projectY(y),
        scale,
        rise: 0.25 + 0.75 * stretch,
        facing,
        twist: 0.35 * stretch,
        rightArm: Math.PI / 2 - 0.5 + 0.6 * stretch,
        rightReach: 0.7 + 0.35 * stretch,
        leftArm: -Math.PI / 2 + 0.5,
        leftReach: 0.7,
        time,
      });
      actor.view.view.zIndex = camera.projectY(y);
      return;
    }

    const holding = this.ballAt.holder === index;
    let rise = 0;
    let right = Math.PI / 2 - 0.6 + 0.15 * Math.sin(time * 3);
    let left = -right;
    let rightReach = 0.55;
    let leftReach = 0.55;
    let twist = 0;
    if (speed > 0.7 && !holding) {
      const phase = time * (4 + speed * 1.3);
      right = 0.7 + 0.9 * Math.sin(phase);
      left = -(0.7 + 0.9 * Math.sin(phase + Math.PI));
      rightReach = 0.6 + 0.4 * Math.cos(phase);
      leftReach = 0.6 + 0.4 * Math.cos(phase + Math.PI);
      twist = 0.12 * Math.sin(phase);
    }
    if (sprint && holding) rise = 0.7 * easeOut(span(t, 5.6, 6.0));
    if (!sprint && actor.ours && actor.slot === RD) {
      rise = easeInOut(span(t, 13.75, 14.3)) * (1 - easeInOut(span(t, 14.5, 14.9)));
      if (t >= 14.4 && t < 14.62) {
        const k = span(t, 14.4, 14.62);
        right = lerp(1.2, 0.1, k);
        rightReach = 1;
        twist -= 0.25 * (1 - k);
      }
      if (t >= 14.8) {
        // Celebration: up out of the water, both arms in the air.
        const c = easeOut(span(t, 14.8, 15.1));
        rise = c * (0.85 + 0.15 * Math.sin(t * 9));
        right = lerp(right, 0.35, c);
        left = lerp(left, -0.35, c);
        rightReach = lerp(rightReach, 1.15, c);
        leftReach = lerp(leftReach, 1.15, c);
      }
    }
    if (!sprint && actor.ours && t >= 15.6 && actor.slot !== RD) {
      // Arriving teammates jump with him.
      rise = 0.35 * bump(span(t, 15.6 + actor.slot * 0.1, 16.3 + actor.slot * 0.1));
    }
    if (!sprint && !actor.ours && actor.slot === RD) {
      // His defender reaches out, too late.
      const block = bump(span(t, 14.0, 14.8));
      right = lerp(right, 0.2, block);
      rightReach = lerp(rightReach, 1.15, block);
    }
    if (holding && !sprint) twist += 0.3 * rise;
    actor.view.pose({
      x: camera.projectX(x),
      y: camera.projectY(y),
      scale,
      rise,
      facing,
      twist,
      rightArm: right,
      rightReach,
      leftArm: left,
      leftReach,
      time,
      ...(holding ? { grip: { hand: 'right' as const, x: ballX, y: ballY } } : {}),
    });
    actor.view.view.zIndex = camera.projectY(y);
  }

  private drawWorldEffects(t: number, scale: number): void {
    const { camera } = this;
    let used = 0;
    for (const burst of this.bursts) {
      if (!burst.world) continue;
      const age = t - burst.at;
      if (age < 0 || age > 1.2) continue;
      const count = Math.round(burst.count * this.particleAmount);
      for (let i = 0; i < count && used < this.dropSprites.length; i++) {
        const d = this.drops[burst.first + i] as Drop;
        if (age > d.life) continue;
        const z = 0.05 + d.vz * age - 4.9 * age * age;
        if (z < 0) continue;
        const s = this.dropSprites[used++] as Sprite;
        s.visible = true;
        s.position.set(camera.projectX(burst.x + d.vx * age, z), camera.projectY(burst.y + d.vy * age, z));
        s.scale.set(d.size * scale);
        s.alpha = 0.9 * (1 - age / d.life);
      }
    }
    for (let i = used; i < this.dropSprites.length; i++) (this.dropSprites[i] as Sprite).visible = false;

    used = 0;
    for (const w of this.wakes) {
      const age = t - w.at;
      if (age < 0 || age > w.life || used >= this.wakeSprites.length) continue;
      const k = age / w.life;
      const s = this.wakeSprites[used++] as Sprite;
      const size = (0.3 + k * (0.9 + w.size)) * (camera.scale / 60);
      s.visible = true;
      s.position.set(camera.projectX(w.x), camera.projectY(w.y));
      s.scale.set(size, size * TILT);
      s.alpha = (1 - k) * (w.size > 1 ? 0.45 : 0.26);
    }
    for (let i = used; i < this.wakeSprites.length; i++) (this.wakeSprites[i] as Sprite).visible = false;
  }

  // -------------------------------------------------------------------------------- overlays ---

  private drawOverlays(t: number, W: number, H: number): void {
    // Navy over the water: a touch under the logo, deep behind the cromos and Emilio.
    let dim = 0;
    if (t < 3.8) dim = 0.2 * (1 - easeIn(span(t, 3.2, 3.8)));
    else if (t >= BEATS.roster[0] && t < BEATS.goal[0]) dim = 0.84;
    else if (t >= BEATS.emilio[0]) dim = 0.62;
    this.dim.alpha = dim;
    this.vignette.alpha = t < 3.8 ? 1 : t < BEATS.roster[0] ? 0.55 : t >= BEATS.goal[0] && t < BEATS.emilio[0] ? 0.6 + 0.4 * span(t, 13.6, 14.3) * (1 - span(t, 14.62, 15.2)) : 0.9;

    // Rays: behind the logo, the cromos, the goal and Emilio.
    let rays = 0;
    let rx = W / 2;
    let ry = H * 0.45;
    let tint = YELLOW;
    if (t < 3.8) rays = 0.06 * span(t, 0.5, 1.0) * (1 - span(t, 3.2, 3.7));
    else if (t >= BEATS.roster[0] && t < BEATS.goal[0]) {
      rays = 0.07;
      tint = CYAN;
      ry = H * 0.53;
    } else if (t >= 14.62 && t < BEATS.emilio[0]) {
      rays = 0.1 * span(t, 14.62, 14.8) * (1 - span(t, 16.6, 17.2));
      ry = H * 0.25;
    } else if (t >= BEATS.emilio[0]) {
      rays = 0.1;
      rx = W * 0.27;
      ry = H * 0.47;
    }
    this.rays.visible = rays > 0;
    this.rays.alpha = rays;
    this.rays.tint = tint;
    this.rays.position.set(rx, ry);
    this.rays.rotation = t * 0.12;

    // Speed lines: the race and the slow, tense moment before the shot.
    const lines = 0.16 * span(t, 4.0, 4.3) * (1 - span(t, 5.4, 5.7)) + 0.24 * span(t, 13.7, 14.1) * (1 - span(t, 14.55, 14.8));
    this.speedLines.visible = lines > 0.01;
    this.speedLines.alpha = lines;
    this.speedLines.rotation = Math.floor(t * 20) * 0.02;
  }

  private drawLogo(t: number, W: number, H: number): void {
    const on = t < 3.8;
    this.logo.view.visible = on;
    if (!on) return;
    const L = this.logo;
    const exit = easeIn(span(t, 3.25, 3.75));
    L.view.position.set(W / 2, H * 0.46 + Math.sin(t * 2.2) * 4);
    L.view.scale.set(lerp(1, 1.45, exit) * Math.min(1, W / 1100));
    L.view.alpha = 1 - exit;

    // The letters land on the first stab of the music (MUSIC_OFFSET).
    const slam = span(t, 0.3, 0.62);
    L.main.scale.set(lerp(3.2, 1, easeOutBack(slam, 1.4)));
    L.main.alpha = span(t, 0.3, 0.38);
    const top = easeOut(span(t, 0.55, 0.85));
    L.top.x = lerp(-W * 0.7, 0, top);
    L.top.alpha = top;
    const season = span(t, 0.75, 1.05);
    L.season.scale.set(easeOutBack(season));
    L.season.rotation = lerp(-0.7, 0.04, easeOut(season));
    const shield = span(t, 0.82, 1.15);
    L.shield.scale.set(easeOutBack(shield));
    L.shield.rotation = lerp(-Math.PI, 0, easeOut(shield));

    // Twinkles round the letters and a glint running along them.
    const spots = [
      [-430, -60],
      [400, -110],
      [470, 60],
      [-470, 90],
      [-250, -150],
      [260, 150],
      [120, -170],
      [-120, 165],
    ] as const;
    this.sparkles.forEach((s, i) => {
      const [sx, sy] = spots[i] ?? [0, 0];
      const cycle = (t * 0.8 + i * 0.37) % 1;
      s.position.set(sx, sy);
      s.scale.set(0.15 + 0.6 * bump(cycle) * span(t, 1.1, 1.4));
      s.rotation = t * 1.5;
      s.alpha = 0.95;
    });
    const glint = span(t, 1.5, 2.2);
    this.glint.visible = glint > 0 && glint < 1;
    this.glint.position.set(lerp(-380, 400, easeInOut(glint)), lerp(-38, -78, glint));
    this.glint.scale.set(0.9 + 0.5 * bump(glint));
    this.glint.rotation = t * 3;
  }

  private drawSprintCaptions(t: number, W: number, H: number): void {
    const { camera } = this;
    // The whistle: "¡PRIIII!" over the ball and rings spreading from it.
    const whistle = span(t, 3.78, 4.6);
    const showWhistle = whistle > 0 && whistle < 1;
    this.whistle.visible = showWhistle;
    if (showWhistle) {
      const bx = camera.projectX(12.5);
      const by = camera.projectY(10);
      this.whistle.position.set(bx, by - 70 - 30 * easeOut(whistle));
      this.whistle.scale.set(easeOutBack(span(t, 3.78, 3.95)) * (1 + 0.05 * Math.sin(t * 40)));
      this.whistle.alpha = 1 - span(t, 4.35, 4.6);
      this.rings.forEach((r, i) => {
        const k = span(t, 3.78 + i * 0.12, 4.5 + i * 0.12);
        r.visible = k > 0 && k < 1;
        r.position.set(bx, by);
        r.scale.set(0.3 + k * 3.2, (0.3 + k * 3.2) * TILT);
        r.alpha = (1 - k) * 0.8;
      });
    } else {
      for (const r of this.rings) r.visible = false;
    }

    const won = span(t, 5.58, 5.85);
    const out = span(t, 6.95, 7.25);
    this.sprintWon.visible = won > 0 && out < 1 && t < BEATS.roster[0];
    if (this.sprintWon.visible) {
      this.sprintWon.position.set(W / 2, H * 0.2);
      this.sprintWon.scale.set(lerp(2.4, 1, easeOutBack(won, 1.5)) * (1 - 0.6 * easeIn(out)) * Math.min(1, W / 1150));
      this.sprintWon.alpha = Math.min(1, won * 3) * (1 - out);
      this.sprintWon.rotation = -0.03;
    }
  }

  private drawRoster(t: number, W: number, H: number): void {
    const [start, end] = BEATS.roster;
    const on = t >= start && t < end;
    this.rosterTitle.visible = on;
    this.rosterSub.visible = on;
    if (!on) {
      for (const c of this.cards) c.view.visible = false;
      return;
    }
    const u = t - start;
    const head = easeOut(span(u, 0.0, 0.3));
    this.rosterTitle.position.set(lerp(-400, 70 + this.rosterTitle.width / 2, head), 86);
    this.rosterSub.position.set(lerp(-400, 80 + this.rosterSub.width / 2, easeOut(span(u, 0.1, 0.4))), 148);

    const count = this.cast.cards.length;
    const gap = 18;
    const cardW = this.cards[0]?.width ?? 190;
    const fit = Math.min(1, (W - 100 - gap * (count - 1)) / (cardW * count));
    const rowY = H * 0.55;
    const step = (cardW * fit + gap) * 1;
    for (let i = 0; i < count; i++) {
      const card = this.cards[i] as Card;
      card.view.visible = this.textures.has(this.cast.cards[i]?.photoUrl ?? '');
      // One card per beat of the music: each one lands on it.
      const t0 = 0.1 + i * 0.5;
      const enter = span(u, t0, t0 + 0.16);
      const settle = easeOut(span(u, t0 + 0.24, t0 + 0.5));
      const slotX = W / 2 + (i - (count - 1) / 2) * step;
      const slotRot = (i % 2 === 0 ? -1 : 1) * 0.035;
      const midX = W / 2;
      const midY = H * 0.5;
      const big = lerp(2.3, 1.42, easeOut(enter));
      card.view.alpha = Math.min(1, enter * 4);
      card.view.position.set(lerp(midX, slotX, settle), lerp(midY, rowY, settle));
      card.view.scale.set(lerp(big, 1, settle) * fit);
      card.view.rotation = lerp(lerp(0.3, -0.06, easeOut(enter)), slotRot, settle);
      // A thud as it lands, and then the whole row lights up one after another.
      const land = bump(span(u, t0 + 0.42, t0 + 0.6));
      const wave = bump(span(u, 3.05 + i * 0.06, 3.35 + i * 0.06));
      card.view.scale.set(card.view.scale.x * (1 + 0.05 * land + 0.08 * wave));
      card.flash(Math.max(enter < 1 ? 1 - enter : 0, wave));
    }
    const exit = easeIn(span(u, 3.55, 4));
    if (exit > 0) for (const c of this.cards) c.view.y += exit * 40;
  }

  private drawGoalCaptions(t: number, W: number, H: number): void {
    const { camera } = this;
    // "¡LIBRE!" over the driver once he has beaten his defender.
    const free = span(t, 13.45, 13.6);
    const freeOn = free > 0 && t < 14.35;
    this.libre.visible = freeOn;
    if (freeOn) {
      along((this.actors[RD] as Actor).goal, t, AT);
      this.libre.position.set(camera.projectX(AT.x), camera.projectY(AT.y) - 62 * camera.actorScale);
      this.libre.scale.set(lerp(1.6, 1, easeOut(free)) * camera.actorScale * 0.8);
    }

    const goal = span(t, 14.62, 14.9);
    const out = span(t, 16.9, 17.25);
    this.goalText.visible = goal > 0 && t < BEATS.emilio[0];
    if (this.goalText.visible) {
      this.goalText.position.set(W / 2, H * 0.25);
      const pump = 1 + 0.045 * Math.max(0, Math.sin((t - 14.9) * 9)) * span(t, 14.9, 15.0);
      this.goalText.scale.set(lerp(3, 1, easeOutBack(goal, 1.6)) * pump * (1 - 0.5 * easeIn(out)) * Math.min(1, W / 1150));
      this.goalText.alpha = Math.min(1, goal * 4) * (1 - out);
      this.goalText.rotation = -0.04;
    }

    const card = easeOutBack(span(t, 14.95, 15.4), 1.2);
    const cardOut = easeIn(span(t, 16.85, 17.25));
    const cardOn = this.goalCard.view.visible && card > 0 && t < BEATS.emilio[0];
    this.goalCard.view.renderable = cardOn;
    if (cardOn) {
      this.goalCard.view.position.set(lerp(-220, Math.max(150, W * 0.15), card) - cardOut * 400, H * 0.58);
      this.goalCard.view.rotation = lerp(-0.4, -0.07, card);
      this.goalCard.view.scale.set(0.95);
      this.goalCard.flash(1 - span(t, 15.2, 15.6));
    }
  }

  private drawEmilio(t: number, W: number, H: number): void {
    const [start] = BEATS.emilio;
    const on = t >= start;
    this.emilio.visible = on;
    this.bubble.visible = on;
    if (!on) return;
    const u = t - start;
    const enter = easeOutBack(span(u, 0.2, 0.6), 1.3);
    this.emilio.position.set(lerp(-260, W * 0.27, enter), H * 0.44 + Math.sin(u * 3) * 3);
    this.emilio.rotation = lerp(-0.5, 0, enter);
    const pop = span(u, 0.55, 0.85);
    this.bubble.position.set(W * 0.27 + 120 + Math.max(300, this.bubbleText.width + 70) / 2 + 40, H * 0.34);
    this.bubble.scale.set(easeOutBack(pop, 2.2) * Math.min(1, W / 1250));
    this.bubble.alpha = Math.min(1, pop * 3);
    // He is shouting: the words shake a little.
    this.bubbleText.position.set(Math.sin(u * 47) * 1.5 * (1 - span(u, 0.9, 1.6)), Math.cos(u * 53) * 1.5 * (1 - span(u, 0.9, 1.6)));
  }

  private drawScreenDrops(t: number, W: number, H: number): void {
    let used = 0;
    for (const burst of this.bursts) {
      if (burst.world) continue;
      const age = t - burst.at;
      if (age < 0 || age > 1.2) continue;
      for (let i = 0; i < burst.count && used < this.screenDropSprites.length; i++) {
        const d = this.drops[burst.first + i] as Drop;
        if (age > d.life) continue;
        const s = this.screenDropSprites[used++] as Sprite;
        s.visible = true;
        s.position.set(W / 2 + burst.x + d.vx * age, H * 0.46 + burst.y + d.vy * age + 1500 * age * age);
        s.scale.set(d.size * (1 - 0.4 * (age / d.life)));
        s.tint = d.tint;
        s.alpha = 0.95 * (1 - age / d.life);
      }
    }
    for (let i = used; i < this.screenDropSprites.length; i++) (this.screenDropSprites[i] as Sprite).visible = false;
  }
}

/** Camera shakes (time, pixels) and white flashes (time, strength). */
const SHAKES = [
  [0.62, 13],
  [5.58, 7],
  [14.4, 4],
  [14.62, 16],
  [17.75, 4],
] as const;
const FLASHES = [
  [0.6, 0.4],
  [5.58, 0.18],
  [14.4, 0.25],
  [14.62, 0.6],
] as const;

function smoothPush(t: number, a: number, b: number): number {
  const k = span(t, a, b);
  return k * k * (3 - 2 * k);
}

/** An image (photo, shield, placeholder) → texture, drawn through a canvas so SVGs get a real size. */
async function loadTexture(url: string): Promise<Texture | null> {
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    let width = image.naturalWidth;
    let height = image.naturalHeight;
    if (url.startsWith('data:image/svg')) {
      // The drawn placeholders only carry a viewBox: draw them at twice that size.
      const box = /viewBox=["'](?:[\d.]+)\s+(?:[\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(decodeURIComponent(url));
      width = Number(box?.[1] ?? 300) * 2;
      height = Number(box?.[2] ?? 400) * 2;
    }
    if (!width || !height) return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')?.drawImage(image, 0, 0, width, height);
    return Texture.from(canvas);
  } catch {
    return null;
  }
}
