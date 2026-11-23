/**
 * «Aprende a jugar»: one lesson in the water. It plays the attack training or a lab of the match
 * (the same simulation as the real game), watches what the player does through their events and
 * moves the coach card on: each challenge counts what really happened (a pass that arrived, a shot
 * that bounced, a defender changed with the pad…). Between challenges, Emilio's "¡Bien hecho!";
 * at the end, the lesson passed (saved) and the next one.
 */
import type { Container } from 'pixi.js';
import { STEP_MS } from '../core/loop';
import type { QualityProfile } from '../render/quality';
import type { AttackDrill } from '../sim/attack/drill';
import { riskColor, type RiskColor } from '../sim/attack/passing';
import type { AttackEvent, Swimmer } from '../sim/attack/types';
import { dist } from '../sim/attack/vec';
import type { Match } from '../sim/match/match';
import type { MatchEvent } from '../sim/match/types';
import type { Vec2 } from '../sim/field';
import type { ShotMode } from '../sim/shooting/model';
import { hud, type HudTutorial } from '../ui/hud';
import { AttackSession, type AttackDeps } from './attack';
import { lessonsFor, LessonTracker, PRAISE, type Control, type Fact, type LessonDef, type LessonId } from './lessons';
import { MatchSession } from './match';
import type { Session } from './session';

const DT = STEP_MS / 1000;
/** Seconds Emilio's tip stays up. */
const HINT_SECONDS = 3.5;

type Phase = 'intro' | 'play' | 'cheer' | 'ending' | 'done';
type Source = { kind: 'drill'; drill: AttackDrill } | { kind: 'match'; match: Match };

export class TutorialSession implements Session {
  readonly view: Container;
  readonly seed: number;
  readonly lesson: LessonDef;
  private readonly lessons: LessonDef[];
  private readonly tracker: LessonTracker;
  private readonly inner: AttackSession | MatchSession;
  private readonly source: Source;
  private phase: Phase;
  private timer = 0;
  private cheer: string | null = null;
  private hint: { id: number; text: string } | null = null;
  private hintId = 0;
  private hintTimer = 0;
  /** Keyboard and gamepad start the lesson with a press and release of a button. */
  private startKey: 'wait' | 'ready' | 'pressed' = 'wait';
  /** Steps the pass preview has been on screen (aimed before passing). */
  private aimFrames = 0;
  private lastPass: { held: boolean; risk: RiskColor } | null = null;
  /** Team-mates shown ¡LIBRE! in their drive, and the one who got the ball like that. */
  private readonly free = new Set<Swimmer>();
  private freeCatcher: Swimmer | null = null;
  private lastShot: { mode: ShotMode; free: boolean } | null = null;
  private swimmer: Swimmer | null = null;
  private swimFrom: Vec2 = { x: 0, y: 0 };
  private published = '';
  /** The caption the lab opened with, shown again once the lesson starts. */
  private readonly opening: ReturnType<typeof hud.get>['banner'];

  constructor(
    private readonly deps: AttackDeps,
    lessonId: LessonId,
    skipIntro = false,
  ) {
    const { data } = deps;
    this.lessons = lessonsFor(data.tuning.tutorial);
    const lesson = this.lessons.find((l) => l.id === lessonId) ?? this.lessons[0];
    if (!lesson) throw new Error('Sin lecciones');
    this.lesson = lesson;
    this.tracker = new LessonTracker(lesson);
    // The easiest rival of the league: this is for learning, not for suffering.
    const rival = [...data.rivals].sort((a, b) => (a.level ?? 0) - (b.level ?? 0))[0];
    if (!rival) throw new Error('Sin rivales');
    const observer = (event: AttackEvent | MatchEvent): void => this.onEvent(event);
    const sim = lesson.sim;
    if (sim.kind === 'drill') {
      const session = new AttackSession(deps, rival, 'completo', {
        slots: sim.slots,
        noDefence: !sim.defence,
        possession: data.tuning.tutorial.posesion,
        quiet: true,
        observer,
        headroom: data.tuning.tutorial.margenCamara,
      });
      this.inner = session;
      this.source = { kind: 'drill', drill: session.drill };
    } else {
      const session = new MatchSession(
        { ...deps, onFinished: () => undefined },
        rival,
        sim.kind === 'counter'
          ? { counter: { attackers: sim.attackers, defenders: sim.defenders }, observer, headroom: data.tuning.tutorial.margenCamara }
          : { manUp: 'defend', observer, headroom: data.tuning.tutorial.margenCamara },
      );
      this.inner = session;
      this.source = { kind: 'match', match: session.match };
    }
    this.opening = hud.get().banner;
    this.view = this.inner.view;
    this.seed = this.inner.seed;
    this.phase = skipIntro ? 'play' : 'intro';
    if (skipIntro) hud.set({ banner: null });
    this.publish();
  }

  get timeScale(): number {
    return this.inner.timeScale;
  }

  set timeScale(scale: number) {
    this.inner.timeScale = scale;
  }

  layout(width: number, height: number): void {
    this.inner.layout(width, height);
  }

  setPaused(paused: boolean): void {
    if (this.phase === 'intro' || this.phase === 'done') return;
    this.inner.setPaused(paused);
  }

  /** The "¡Al agua!" of the lesson card. */
  begin(): void {
    if (this.phase !== 'intro') return;
    this.phase = 'play';
    if (this.opening) hud.set({ banner: { ...this.opening, id: this.opening.id + 1000 } });
    else hud.set({ banner: null });
    this.publish();
  }

  /** Pause menu: on to the next challenge without doing this one. */
  skipStep(): void {
    if (this.phase === 'intro' || this.phase === 'done') return;
    if (this.tracker.complete) this.tracker.advance();
    else this.tracker.skip();
    this.cheer = null;
    this.phase = 'play';
    if (this.tracker.finished) this.finish();
    this.inner.setPaused(false);
    this.publish();
  }

  step(): void {
    const input = this.deps.controller.read();
    if (this.phase === 'intro' || this.phase === 'done') {
      if (input.device !== hud.get().device) hud.set({ device: input.device });
      const pressed = input.shot || input.skill;
      if (this.phase === 'intro') {
        if (!pressed) {
          if (this.startKey === 'pressed') this.begin();
          else this.startKey = 'ready';
        } else if (this.startKey === 'ready') this.startKey = 'pressed';
      }
      return;
    }
    this.inner.step();
    if (hud.get().paused) return;
    this.watch(Math.hypot(input.x, input.y));
    if (this.hintTimer > 0) {
      this.hintTimer -= DT;
      if (this.hintTimer <= 0) this.hint = null;
    }
    if (this.phase === 'cheer' || this.phase === 'ending') {
      this.timer -= DT;
      if (this.timer <= 0) {
        this.tracker.advance();
        this.cheer = null;
        if (this.phase === 'ending' || this.tracker.finished) this.finish();
        else this.phase = 'play';
      }
    }
    this.publish();
  }

  render(alpha: number, dt: number, profile: QualityProfile): void {
    this.inner.render(alpha, dt, profile);
  }

  debugLine(): string {
    return `lección ${this.lesson.id} · reto ${this.tracker.index + 1} (${this.tracker.progress.toFixed(1)}) · ${this.phase} · ${this.inner.debugLine()}`;
  }

  // ------------------------------------------------------------------------------------------

  private get preview(): { best: unknown } | null {
    return this.source.kind === 'drill' ? this.source.drill.preview : this.source.match.preview;
  }

  private get boya(): Swimmer | null {
    return this.source.kind === 'drill' ? this.source.drill.boya : this.source.match.boya;
  }

  /** What is not an event: how long the pass was aimed, and how far our player swam with the ball. */
  private watch(pad: number): void {
    this.aimFrames = this.preview?.best ? this.aimFrames + 1 : 0;
    if (this.source.kind !== 'match') return;
    const m = this.source.match;
    const holder = m.ball.holder;
    if (holder && holder.team === 0 && !holder.keeper && m.phase === 'transition' && pad > 0.3) {
      const meters = this.swimmer === holder ? dist(holder.pos, this.swimFrom) : 0;
      // A new break puts everybody back in place: that is no swimming.
      if (meters > 0 && meters < 0.5) this.fact({ kind: 'swim', meters });
      this.swimmer = holder;
      this.swimFrom = { x: holder.pos.x, y: holder.pos.y };
    } else {
      this.swimmer = null;
    }
  }

  private onEvent(event: AttackEvent | MatchEvent): void {
    const passTuning = this.deps.data.tuning.ataque.pase;
    switch (event.type) {
      case 'attackStart':
        this.free.clear();
        this.freeCatcher = null;
        this.lastShot = null;
        break;
      case 'pass':
        if (event.passer.team === 0) {
          this.lastPass = {
            held: this.aimFrames >= this.deps.data.tuning.tutorial.apuntarSegundos * 60,
            risk: riskColor(event.risk, passTuning),
          };
        }
        break;
      case 'catch': {
        if (event.by.team !== 0) break;
        const free = this.free.has(event.by);
        if (free) this.freeCatcher = event.by;
        this.fact({
          kind: 'catch',
          boya: event.by === this.boya,
          free,
          held: this.lastPass?.held ?? false,
          risk: this.lastPass?.risk ?? null,
        });
        this.lastPass = null;
        break;
      }
      case 'noReceiver':
        this.fact({ kind: 'noOne' });
        break;
      case 'driveFree':
        if (event.driver.team === 0) this.free.add(event.driver);
        break;
      case 'driveEnd':
        this.free.delete(event.driver);
        break;
      case 'driveStart':
        if (event.driver.team === 0) this.fact({ kind: 'drive' });
        break;
      case 'escape':
        if (event.who.team === 0) this.fact({ kind: 'escape' });
        break;
      case 'postFight':
        if (event.boya.team === 0) this.fact({ kind: 'postFight' });
        break;
      case 'release':
        if (event.who.team !== 0) break;
        this.lastShot = {
          mode: event.plan.mode,
          free: event.who === this.freeCatcher,
        };
        this.fact({
          kind: 'shot',
          quality: event.plan.quality,
          side: event.plan.side,
          mode: event.plan.mode,
          boya: event.who === this.boya,
          free: this.lastShot.free,
        });
        break;
      case 'attackEnd':
        if (event.result === 'goal')
          this.fact({
            kind: 'goal',
            mode: this.lastShot?.mode ?? 'direct',
            free: this.lastShot?.free ?? false,
          });
        else if (event.result !== 'save' && event.result !== 'miss') this.fact({ kind: 'lost' });
        break;
      case 'goal':
        if (event.side === 0)
          this.fact({
            kind: 'goal',
            mode: this.lastShot?.mode ?? 'direct',
            free: this.lastShot?.free ?? false,
          });
        break;
      case 'intercept':
      case 'steal':
        if (event.by.team === 1) this.fact({ kind: 'lost' });
        break;
      case 'possession':
        if (event.side === 1 && this.lesson.sim.kind === 'counter') this.fact({ kind: 'lost' });
        else if (event.side === 0 && event.reason !== 'restart' && this.lesson.sim.kind === 'defend') this.fact({ kind: 'recover' });
        if (event.side === 0) this.lastShot = null;
        break;
      case 'switch':
        if (event.manual) this.fact({ kind: 'switch' });
        break;
      case 'stealTry':
      case 'anticipate':
      case 'blockTry':
        if (event.by.team === 0) this.fact({ kind: 'defend' });
        break;
      case 'contact':
        if (event.by.team === 0) this.fact({ kind: 'contact' });
        break;
      default:
        break;
    }
  }

  private fact(fact: Fact): void {
    if (this.phase !== 'play') return;
    const feedback = this.tracker.feed(fact);
    if (feedback.stepDone) {
      this.deps.sfx.play('success');
      this.cheer = PRAISE[Math.floor(Math.random() * PRAISE.length)] ?? PRAISE[0] ?? '';
      this.hint = null;
      const last = this.tracker.index >= this.lesson.steps.length - 1;
      this.phase = last ? 'ending' : 'cheer';
      this.timer = last ? this.deps.data.tuning.tutorial.pausaLeccion : this.deps.data.tuning.tutorial.pausaReto;
    } else if (feedback.hint && feedback.hint !== this.hint?.text) {
      this.hint = { id: ++this.hintId, text: feedback.hint };
      this.hintTimer = HINT_SECONDS;
    } else if (feedback.hint) {
      this.hintTimer = HINT_SECONDS;
    }
  }

  /** Lesson over: passed (saved, with a fanfare) unless every challenge was skipped; then the card with the next one. */
  private finish(): void {
    this.phase = 'done';
    this.cheer = null;
    this.hint = null;
    hud.set({ banner: null });
    if (this.tracker.skipped.size >= this.lesson.steps.length) return;
    const id = this.lesson.id;
    this.deps.save.update((draft) => {
      if (!draft.tutorial.includes(id)) draft.tutorial.push(id);
    });
    this.deps.sfx.play('fanfare');
  }

  private publish(): void {
    const t = this.tracker;
    const step = t.step;
    const key = `${this.phase}|${t.index}|${Math.floor(t.progress)}|${this.cheer ?? ''}|${this.hint?.id ?? 0}`;
    if (key === this.published && hud.get().tutorial) return;
    this.published = key;
    const index = this.lessons.indexOf(this.lesson);
    const next = this.lessons[index + 1];
    const playing = this.phase === 'play' || this.phase === 'cheer' || this.phase === 'ending';
    const cue: Control[] = playing && step && !this.cheer ? [...new Set(step.demo.map((g) => g.control))] : [];
    const tutorial: HudTutorial = {
      lesson: this.lesson.id,
      number: index + 1,
      total: this.lessons.length,
      title: this.lesson.title,
      steps: this.lesson.steps.map((s, i) => ({
        title: s.title,
        state: i < t.index ? (t.skipped.has(i) ? 'skipped' : 'done') : i === t.index ? (t.complete ? 'done' : 'now') : 'next',
      })),
      step: step
        ? {
            title: step.title,
            text: step.text,
            demo: step.demo,
            progress: Math.floor(t.progress),
            need: step.need,
            unit: step.unit,
          }
        : null,
      cheer: this.cheer,
      hint: this.hint,
      overlay: this.phase === 'intro' ? 'intro' : this.phase === 'done' ? 'done' : null,
      intro: this.lesson.intro,
      next: next ? { id: next.id, title: next.title } : null,
      cue,
    };
    hud.set({ tutorial });
  }
}
