import { describe, expect, it } from 'vitest';
import tuning from '../../data/tuning.json';
import { passingBar, passSpeed } from '../../src/sim/attack/passing';
import { looseReach, stealFactor } from '../../src/sim/attack/traits';
import { shooterProfile } from '../../src/sim/duel/shootout';
import { topSpeed } from '../../src/sim/shooting/model';
import { makeSwimmer, T } from './escena';

/** The same player, with and without a trait from the sheet. */
function pair(trait: NonNullable<ReturnType<typeof makeSwimmer>['player']['trait']>) {
  const plain = makeSwimmer(10, 10, 0);
  const marked = makeSwimmer(10, 10, 0);
  marked.player.trait = trait;
  return { plain, marked };
}

describe('rasgos de los jugadores de campo (GDD §11.4): efectos pequeños, todos con efecto', () => {
  it('Misil: tira más fuerte, también en la tanda', () => {
    const { plain, marked } = pair('missile');
    const fast = topSpeed(shooterProfile(marked.player), tuning.tiro);
    const normal = topSpeed(shooterProfile(plain.player), tuning.tiro);
    expect(fast / normal).toBeCloseTo(1 + tuning.tiro.misil, 5);
    expect(fast / normal).toBeLessThan(1.15);
  });

  it('Imán: llega a los balones sueltos desde más lejos', () => {
    const { plain, marked } = pair('magnet');
    expect(looseReach(plain, T)).toBe(1);
    expect(looseReach(marked, T)).toBeGreaterThan(1);
    expect(looseReach(marked, T)).toBeLessThan(1.6);
  });

  it('Regateador: cuesta más robarle', () => {
    const { plain, marked } = pair('dribbler');
    expect(stealFactor(plain, T)).toBe(1);
    expect(stealFactor(marked, T)).toBeLessThan(1);
    expect(stealFactor(marked, T)).toBeGreaterThan(0.3);
  });

  it('Cerebro: pasa como si tuviera más Pase (más rápido); el portero no cambia', () => {
    const { plain, marked } = pair('brain');
    expect(passingBar(marked, T.pase)).toBeCloseTo(passingBar(plain, T.pase) + T.pase.cerebro, 5);
    expect(passSpeed(marked, 'dry', T.pase)).toBeGreaterThan(passSpeed(plain, 'dry', T.pase));
    const keeper = makeSwimmer(1, 10, 0, {}, true);
    const before = passingBar(keeper, T.pase);
    keeper.player.trait = 'brain';
    expect(passingBar(keeper, T.pase)).toBe(before);
  });
});
