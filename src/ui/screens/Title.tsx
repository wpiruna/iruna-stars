import { imageUrl } from '../../data/images';
import { Shield } from '../components/Shield';
import { useApp } from '../context';
import { ui } from '../state';
import { useStore } from '../store';

const START_HINT = { touch: 'Toca para empezar', keyboard: 'Pulsa una tecla o haz clic', gamepad: 'Pulsa un botón' } as const;

/** The logo is drawn with code; if the user provides assets/logo/logo.png, that one is used. */
export function Logo({ compact = false }: { compact?: boolean }) {
  const { data } = useApp();
  const custom = imageUrl(data.club.logo);
  if (custom) return <img class={`logo-image${compact ? ' logo-image--compact' : ''}`} src={custom} alt="Waterpolo Iruña Stars 26-27" />;
  return (
    <h1 class={`logo${compact ? ' logo--compact' : ''}`} aria-label="Waterpolo Iruña Stars 26-27">
      <span class="logo__top">WATERPOLO</span>
      <span class="logo__main" data-text="IRUÑA STARS">
        IRUÑA STARS
      </span>
      <span class="logo__season">26-27</span>
    </h1>
  );
}

export function Title() {
  const { data, actions } = useApp();
  const { device, intro, introMusic } = useStore(ui);
  if (intro) {
    // The intro draws the logo itself; the screen keeps the blinking button at the foot, and a
    // speaker to hear it with its music (tapping anywhere else starts the game).
    return (
      <section class="screen title title--intro" onClick={actions.start}>
        <button
          class={`title__music${introMusic ? ' title__music--on' : ''}`}
          aria-label={introMusic ? 'Quitar la música' : 'Poner la música'}
          aria-pressed={introMusic}
          onClick={(event) => {
            event.stopPropagation();
            actions.toggleIntroMusic();
          }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 9h4l5-4v14l-5-4H3z" />
            {introMusic ? (
              <path class="title__music-waves" d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
            ) : (
              <path class="title__music-waves" d="M16 9.5l5 5M21 9.5l-5 5" />
            )}
          </svg>
        </button>
        <p class="title__start">{START_HINT[device]}</p>
        <p class="title__club">{data.club.name}</p>
      </section>
    );
  }
  return (
    <section class="screen title" onClick={actions.start}>
      <div class="title__shield">
        <Shield id="nuestro" code={data.club.code} image={data.ourTeam.shield} size={7} />
      </div>
      <Logo />
      <p class="title__start">{START_HINT[device]}</p>
      <p class="title__club">{data.club.name}</p>
    </section>
  );
}
