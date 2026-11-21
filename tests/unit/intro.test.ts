import { describe, expect, it } from 'vitest';
import { along, BEATS, castFor, CUES, cuesBetween, CUTS, easeOutBack, LOOP_SECONDS, loopTime, MUSIC_OFFSET, type IntroCue, type Key } from '../../src/render/intro/timeline';

interface Member {
  number: number;
  keeper: boolean;
  photo: boolean;
}

/** A squad like ours: one keeper and 18 field players, all with photos. */
const squad: Member[] = Array.from({ length: 19 }, (_, i) => ({ number: i + 1, keeper: i === 0, photo: true }));

describe('intro de la portada', () => {
  it('los tiempos cubren la vuelta entera, en orden y sin huecos', () => {
    const beats = Object.values(BEATS);
    expect(beats[0]?.[0]).toBe(0);
    expect(beats[beats.length - 1]?.[1]).toBe(LOOP_SECONDS);
    for (let i = 1; i < beats.length; i++) expect(beats[i]?.[0]).toBe(beats[i - 1]?.[1]);
    for (const cut of CUTS) expect(cut).toBeGreaterThanOrEqual(0);
  });

  it('el tiempo se reparte en vueltas', () => {
    expect(loopTime(0)).toEqual({ pass: 0, t: 0 });
    expect(loopTime(LOOP_SECONDS * 2 + 3.5)).toEqual({ pass: 2, t: 3.5 });
  });

  it('las trayectorias se quedan quietas antes y después de sus claves', () => {
    const track: Key[] = [
      { t: 1, x: 0, y: 0 },
      { t: 2, x: 10, y: 4, ease: 'linear' },
    ];
    const p = { x: 0, y: 0 };
    expect(along(track, 0, p)).toEqual({ x: 0, y: 0 });
    expect(along(track, 1.5, p)).toEqual({ x: 5, y: 2 });
    expect(along(track, 9, p)).toEqual({ x: 10, y: 4 });
    expect(easeOutBack(1)).toBeCloseTo(1);
  });

  it('cada vuelta saca a otros jugadores y en pocas vueltas salen todos', () => {
    const seen = new Set<number>();
    for (let pass = 0; pass < Math.ceil(squad.length / 6); pass++) {
      for (const p of castFor(squad, pass, 6).cards) seen.add(p.number);
    }
    expect(seen.size).toBe(squad.length);
  });

  it('el goleador es de campo, sale en los cromos y nada con su dorsal', () => {
    for (let pass = 0; pass < 12; pass++) {
      const { cards, field, scorer } = castFor(squad, pass, 6);
      expect(cards).toHaveLength(6);
      expect(field).toHaveLength(6);
      expect(field.every((p) => !p.keeper)).toBe(true);
      expect(new Set(field.map((p) => p.number)).size).toBe(6);
      expect(scorer?.keeper).toBe(false);
      expect(cards).toContain(scorer);
      expect(field).toContain(scorer);
    }
  });

  it('los goleadores elegidos marcan por turnos y salen en los cromos de su vuelta', () => {
    const chosen = [squad[9], squad[6], squad[5]] as Member[];
    for (let pass = 0; pass < 9; pass++) {
      const { cards, field, scorer } = castFor(squad, pass, 6, chosen);
      expect(scorer).toBe(chosen[pass % 3]);
      expect(cards).toContain(scorer);
      expect(field).toContain(scorer);
      expect(cards).toHaveLength(6);
      expect(new Set(cards).size).toBe(6);
      expect(cards.some((p) => p.keeper) || !castFor(squad, pass, 6).cards.some((p) => p.keeper)).toBe(true);
    }
  });

  it('cada sonido suena una vez por vuelta, también al dar la vuelta', () => {
    const heard: IntroCue[] = [];
    const out: IntroCue[] = [];
    // Three passes at 60 frames per second.
    for (let f = 0; f < 60 * LOOP_SECONDS * 3; f++) heard.push(...cuesBetween(f / 60, (f + 1) / 60, out));
    expect(heard).toHaveLength(CUES.length * 3);
    expect(cuesBetween(3.7, 3.9, out)).toEqual(['whistle']);
    expect(cuesBetween(LOOP_SECONDS + 3.7, LOOP_SECONDS + 3.9, out)).toEqual(['whistle']);
  });

  it('el gol y los cromos caen en un pulso de la música (120 por minuto)', () => {
    const onBeat = (t: number): boolean => Math.abs(((t - MUSIC_OFFSET) / 0.5) % 1) < 0.05;
    const net = CUES.find(([, cue]) => cue === 'net');
    expect(net && onBeat(net[0])).toBe(true);
  });

  it('siempre el mismo reparto para la misma vuelta', () => {
    expect(castFor(squad, 3, 6)).toEqual(castFor(squad, 3, 6));
  });

  it('primero los que tienen foto; los dibujados solo si faltan fotos', () => {
    const mixed = squad.map((p) => ({ ...p, photo: p.number <= 8 }));
    for (let pass = 0; pass < 6; pass++) expect(castFor(mixed, pass, 6).cards.every((p) => p.photo)).toBe(true);
    const few = squad.map((p) => ({ ...p, photo: p.number <= 3 }));
    const { cards, field } = castFor(few, 0, 6);
    expect(cards).toHaveLength(6);
    expect(field).toHaveLength(6);
  });
});
