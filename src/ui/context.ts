/** What every screen can reach: data, saved settings and a few app actions. */
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { GameData } from '../data/load';
import type { SaveStore } from '../persist/storage';
import type { LabSettings } from '../sim/duel/lab';
import type { LessonId } from '../app/lessons';
import type { AttackScenario } from './hud';

export interface AppActions {
  /** First tap on the title screen: full screen, audio unlock, etc. */
  start(): void;
  /** Title screen: the 🔊 button turns the intro's music on or off. */
  toggleIntroMusic(): void;
  /** Reloads into the new version when the service worker has one waiting. */
  applyUpdate(): void;
  install(): void;
  setLoad(multiplier: number): void;
  toggleDebug(): void;
  /** Debug layer: forces a referee's call in the match being played. */
  debugCall(kind: import('../app/session').DebugCall): void;
  /** Starts a penalty shoot-out against a rival, or the shooting lab. */
  startShootout(rivalId: string): void;
  startLab(): void;
  /** Positional attack training against a rival (F2). */
  startAttack(rivalId: string, scenario: AttackScenario): void;
  /** A full match against a rival (F3). */
  /** A friendly; `refereeId` null = a referee drawn at random. */
  startMatch(rivalId: string, refereeId?: string | null): void;
  /** Leaves the game in progress and goes back to the menu. */
  exitPlay(): void;
  /** Plays the same mode again from the start. */
  restartPlay(): void;
  /** «Aprende a jugar»: a lesson in the water; its card's "¡Al agua!"; skip a challenge; back to the lessons. */
  startTutorial(lesson: LessonId): void;
  tutorialBegin(): void;
  tutorialSkip(): void;
  tutorialLessons(): void;
  setPaused(paused: boolean): void;
  /** Match: opens the bench menu from the pause. */
  openBench(): void;
  /** Closes the bench menu (after a time-out or the break, the match goes on). */
  closeBench(): void;
  /** Bench menu: `outId` (in the water) for `inId` (on the bench); null `inId` cancels his change. */
  benchChange(outId: string, inId: string | null): void;
  /** Bench menu: «Cambiar a los cansados» (the tired ones off for the freshest). */
  benchAuto(): void;
  /** Match: our time-out (only with the ball). Opens the bench with Emilio's advice. */
  callTimeout(): void;
  configureLab(settings: LabSettings): void;
  resetLabStats(): void;
  /** Short confirmation blip for menu buttons. */
  click(): void;
}

export interface AppContext {
  data: GameData;
  save: SaveStore;
  actions: AppActions;
}

export const Ctx = createContext<AppContext | null>(null);

export function useApp(): AppContext {
  const value = useContext(Ctx);
  if (!value) throw new Error('AppContext missing');
  return value;
}
