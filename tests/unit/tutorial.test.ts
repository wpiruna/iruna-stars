import { describe, expect, it } from 'vitest';
import tuning from '../../data/tuning.json';
import { buildLessons, LessonTracker, textFor, type Fact, type LessonDef, type LessonId } from '../../src/app/lessons';
import type { AttackEvent } from '../../src/sim/attack/types';
import { makeDrill, NEUTRAL, untilLive } from './escena';

const lessons = buildLessons(tuning.tutorial);
const lesson = (id: LessonId): LessonDef => {
  const found = lessons.find((l) => l.id === id);
  if (!found) throw new Error(id);
  return found;
};
const catchFact = (risk: 'green' | 'amber' | 'red' = 'green', held = false): Fact => ({ kind: 'catch', boya: false, free: false, held, risk });
const shot = (patch: Partial<Extract<Fact, { kind: 'shot' }>> = {}): Fact => ({
  kind: 'shot',
  quality: 'optimal',
  side: 0,
  mode: 'direct',
  boya: false,
  free: false,
  ...patch,
});

describe('aprende a jugar: las lecciones', () => {
  it('siete lecciones, cada una con sus retos y textos para cada mando', () => {
    expect(lessons.map((l) => l.id)).toEqual(['pase', 'nado', 'tiro', 'bote', 'entradas', 'boya', 'defensa']);
    for (const l of lessons) {
      expect(l.steps.length).toBeGreaterThanOrEqual(3);
      for (const s of l.steps) {
        expect(s.need).toBeGreaterThan(0);
        expect(s.demo.length).toBeGreaterThan(0);
        expect(s.count ?? s.distinct).toBeDefined();
        for (const device of ['touch', 'keyboard', 'gamepad'] as const) {
          // Only the known tokens: anything else in braces would show up as it is.
          const text = textFor(s.text, device).replace(/\{TIRO\}|\{HAB\}|\{pad\}/g, '');
          expect(text).not.toMatch(/[{}]/);
        }
      }
    }
  });

  it('un reto cuenta lo que pide y se termina al llegar', () => {
    const t = new LessonTracker(lesson('pase'));
    expect(t.feed({ kind: 'escape' }).counted).toBe(false);
    expect(t.feed(catchFact()).stepDone).toBe(false);
    expect(t.feed(catchFact()).stepDone).toBe(true);
    // While the "¡Bien hecho!" shows, nothing counts.
    expect(t.feed(catchFact()).counted).toBe(false);
    t.advance();
    expect(t.step?.title).toBe('Apunta antes de pasar');
    // A pass without aiming first does not count and gets a tip.
    const quick = t.feed(catchFact('green', false));
    expect(quick.counted).toBe(false);
    expect(quick.hint).not.toBeNull();
  });

  it('«seguidos»: un pase que no es verde vuelve la cuenta a cero', () => {
    const t = new LessonTracker(lesson('pase'));
    t.advance();
    t.advance();
    t.feed(catchFact());
    t.feed(catchFact());
    expect(t.progress).toBe(2);
    expect(t.feed(catchFact('amber')).hint).not.toBeNull();
    expect(t.progress).toBe(0);
    t.feed(catchFact());
    t.feed(catchFact());
    expect(t.feed(catchFact()).stepDone).toBe(true);
  });

  it('a los palos: uno a cada palo, el mismo palo dos veces cuenta una', () => {
    const t = new LessonTracker(lesson('tiro'));
    t.advance();
    t.advance();
    expect(t.feed(shot({ side: 0 })).hint).not.toBeNull();
    t.feed(shot({ side: -1 }));
    t.feed(shot({ side: -1 }));
    expect(t.progress).toBe(1);
    expect(t.feed(shot({ side: 1 })).stepDone).toBe(true);
  });

  it('tiro cargado: corto o pasado no vale y Emilio dice por qué', () => {
    const t = new LessonTracker(lesson('tiro'));
    t.advance();
    expect(t.feed(shot({ quality: 'short' })).hint).toMatch(/pronto/);
    expect(t.feed(shot({ quality: 'over' })).hint).toMatch(/pasado/);
    expect(t.feed(shot({ quality: 'optimal' })).stepDone).toBe(true);
  });

  it('bote y vaselina se distinguen, y el gol de listo no vale sin ellos', () => {
    const t = new LessonTracker(lesson('bote'));
    expect(t.feed(shot({ mode: 'lob' })).hint).toMatch(/vaselina/);
    expect(t.feed(shot({ mode: 'skip' })).stepDone).toBe(true);
    t.advance();
    expect(t.feed(shot({ mode: 'skip' })).counted).toBe(false);
    expect(t.feed(shot({ mode: 'lob' })).stepDone).toBe(true);
    t.advance();
    expect(t.feed(shot({ mode: 'skip', side: 0 })).counted).toBe(false);
    expect(t.feed(shot({ mode: 'skip', side: 1 })).stepDone).toBe(true);
    t.advance();
    expect(t.feed({ kind: 'goal', mode: 'direct', free: false }).hint).not.toBeNull();
    expect(t.feed({ kind: 'goal', mode: 'lob', free: false }).stepDone).toBe(true);
  });

  it('nadar suma metros hasta los que pide el ajuste', () => {
    const t = new LessonTracker(lesson('nado'));
    for (let i = 0; i < 100; i++) t.feed({ kind: 'swim', meters: 0.03 });
    expect(t.progress).toBeCloseTo(3, 5);
    expect(t.complete).toBe(false);
    for (let i = 0; i < 40 && !t.complete; i++) t.feed({ kind: 'swim', meters: 0.03 });
    expect(t.complete).toBe(true);
    expect(t.progress).toBe(tuning.tutorial.nadarMetros);
  });

  it('saltar retos lleva al final de la lección y los apunta como saltados', () => {
    const t = new LessonTracker(lesson('defensa'));
    for (let i = 0; i < t.lesson.steps.length; i++) t.skip();
    expect(t.finished).toBe(true);
    expect(t.skipped.size).toBe(t.lesson.steps.length);
    expect(t.step).toBeNull();
    expect(t.feed({ kind: 'recover' }).counted).toBe(false);
  });
});

describe('aprende a jugar: lo que se enseña es lo que hace el juego', () => {
  /** Holds TIRO with the pad in a screen direction for a second, then lets go; returns the shot. */
  function shoot(x: number, y: number, seed: string): Extract<AttackEvent, { type: 'release' }> | undefined {
    const drill = makeDrill({ seed });
    untilLive(drill);
    const events: AttackEvent[] = [];
    for (let i = 0; i < 40; i++) events.push(...drill.step({ ...NEUTRAL, shot: true, x, y }));
    events.push(...drill.step({ ...NEUTRAL, x, y }));
    return events.find((e): e is Extract<AttackEvent, { type: 'release' }> => e.type === 'release');
  }

  it('TIRO + pad hacia la portería (→) bota; hacia atrás (←) es vaselina; ↑ y ↓ eligen palo', () => {
    // Our team always attacks to the right.
    expect(shoot(1, 0, 'bote')?.plan.mode).toBe('skip');
    expect(shoot(-1, 0, 'vaselina')?.plan.mode).toBe('lob');
    expect(shoot(0, -1, 'arriba')?.plan.side).toBe(-1);
    expect(shoot(0, 1, 'abajo')?.plan.side).toBe(1);
    const diagonal = shoot(Math.SQRT1_2, -Math.SQRT1_2, 'diagonal')?.plan;
    expect(diagonal?.mode).toBe('skip');
    expect(diagonal?.side).toBe(-1);
  });

  it('un toque de TIRO es tiro rápido y mantenerlo carga', () => {
    const drill = makeDrill({ seed: 'rapido' });
    untilLive(drill);
    const events = [...drill.step({ ...NEUTRAL, shot: true }), ...drill.step({ ...NEUTRAL, shot: true }), ...drill.step(NEUTRAL)];
    const release = events.find((e): e is Extract<AttackEvent, { type: 'release' }> => e.type === 'release');
    expect(release?.plan.quality).toBe('quick');
  });
});
