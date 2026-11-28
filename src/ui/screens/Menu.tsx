import { useRef } from 'preact/hooks';
import { Shield } from '../components/Shield';
import { useApp, type AppActions } from '../context';
import { go } from '../state';
import { Logo } from './Title';
import { lessonsFor } from '../../app/lessons';

interface Mode {
  title: string;
  text: string;
  /** Phase in which the mode arrives (docs/GDD.md §21), while it is not playable yet. */
  phase?: string;
  open?(actions: AppActions): void;
}

const MODES: Mode[] = [
  { title: 'Copa de Euskal Herria', text: 'Cuartos, semifinal y final. Si pierdes, a casa.', phase: 'Fase 6' },
  { title: 'Amistoso', text: 'Un partido entero contra el rival que elijas.', open: () => go('friendlySetup') },
  { title: 'Entrenamiento del jueves', text: 'Ataque, contras, superioridad e inferioridad contra una defensa de verdad.', open: () => go('attackSetup') },
  { title: 'Tanda de penaltis', text: 'Cinco lanzamientos por equipo y muerte súbita.', open: () => go('shootoutSetup') },
];

export function Menu() {
  const { data, save, actions } = useApp();
  const passed = save.get().tutorial.length;
  const lessons = lessonsFor(data.tuning.tutorial).length;
  const taps = useRef({ count: 0, last: 0 });

  // Five quick taps on the build label open the debug layer on a phone.
  const onBuildTap = (): void => {
    const now = performance.now();
    taps.current.count = now - taps.current.last < 600 ? taps.current.count + 1 : 1;
    taps.current.last = now;
    if (taps.current.count >= 5) {
      taps.current.count = 0;
      actions.toggleDebug();
    }
  };

  return (
    <section class="screen menu">
      <header class="menu__header">
        <Logo compact />
        <div class="menu__club">
          <Shield id="nuestro" code={data.club.code} image={data.ourTeam.shield} size={4.2} />
          <span>{data.club.name}</span>
        </div>
      </header>

      <div class="menu__body">
        <ul class="menu__modes">
          {MODES.map((mode) => (
            <li>
              <button
                class="btn btn--mode"
                disabled={!mode.open}
                onClick={() => {
                  actions.click();
                  mode.open?.(actions);
                }}
              >
                <span class="btn__title">{mode.title}</span>
                <span class="btn__text">{mode.text}</span>
                {mode.phase && <span class="btn__badge">Próximamente · {mode.phase}</span>}
              </button>
            </li>
          ))}
        </ul>

        <div class="menu__extras">
          <button
            class="btn btn--learn"
            onClick={() => {
              actions.click();
              go('tutorial');
            }}
          >
            <svg class="btn__icon" viewBox="0 0 64 40" aria-hidden="true">
              <path d="M18 4h28c8 0 14 6 16 16l2 9c1 6-3 10-8 10-4 0-6-2-9-6l-3-4H20l-3 4c-3 4-5 6-9 6-5 0-9-4-8-10l2-9C4 10 10 4 18 4Z" />
              <path class="btn__icon-mark" d="M14 15h4v-4h4v4h4v4h-4v4h-4v-4h-4Z" />
              <circle class="btn__icon-mark" cx="44" cy="14" r="3" />
              <circle class="btn__icon-mark" cx="50" cy="21" r="3" />
            </svg>
            <span class="btn__title">Aprende a jugar</span>
            <span class="btn__text">
              {passed === 0 ? 'Tutorial en el agua: pases, nado, tiros, bote, vaselina…' : `${Math.min(passed, lessons)} de ${lessons} lecciones superadas`}
            </span>
            {passed === 0 && <span class="btn__badge">¿Nuevo? Empieza aquí</span>}
          </button>
          <h2 class="heading">Extras</h2>
          <button class="btn" onClick={actions.startLab}>
            Laboratorio de tiro
          </button>
          <button class="btn" onClick={() => go('data')}>
            Datos del juego
          </button>
          <button class="btn" onClick={() => go('settings')}>
            Ajustes
          </button>
          <button class="btn" onClick={() => go('install')}>
            {__SINGLE_FILE__ ? 'Versión web' : 'Instalar y versión de PC'}
          </button>
        </div>
      </div>

      <footer class="menu__footer" onClick={onBuildTap}>
        Fase 5 · Nuestros jugadores · versión {__BUILD_ID__}
      </footer>
    </section>
  );
}
