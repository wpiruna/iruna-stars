/**
 * Traits of the field players that touch the play with the ball (GDD §11.4, sheet → Rasgo), small
 * effects shared by the match and the training. The others live next to what they change: Misil in
 * the shot model, Cerebro in the pass (and the AI), Diésel in the energy, Leñador in the fouls.
 */
import type { AttackTuning, Swimmer } from './types';

/** Imán: he gets to loose balls from further away. Divide a distance by this to compare it. */
export function looseReach(s: Swimmer, t: Pick<AttackTuning, 'rasgos'>): number {
  return s.player.trait === 'magnet' ? 1 + t.rasgos.iman : 1;
}

/** Regateador: the ball is harder to take off him. Multiplies the chance of a steal. */
export function stealFactor(holder: Swimmer, t: Pick<AttackTuning, 'rasgos'>): number {
  return holder.player.trait === 'dribbler' ? t.rasgos.regateador : 1;
}
