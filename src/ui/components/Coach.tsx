/**
 * «Aprende a jugar» on screen: the controls drawn for the device in use (pad, arrow keys or stick;
 * TIRO and HABILIDAD, K and J, A/✕ and X/□), each one moving the way the challenge asks (a tap or
 * held, and where); the coach card at the top with Emilio; and the cards before and after a lesson.
 */
import { useEffect, useRef } from 'preact/hooks';
import type { InputDevice } from '../../app/platform';
import { PAD_WORDS, textFor, type Control, type DeviceText, type Glyph } from '../../app/lessons';
import { useApp } from '../context';
import { hud } from '../hud';
import { go } from '../state';
import { useStore } from '../store';
import { EmilioFace } from './Bench';

const BUTTON_NAME: Record<'shot' | 'skill', Record<InputDevice, string>> = {
  shot: { touch: 'TIRO', keyboard: 'K', gamepad: 'A / ✕' },
  skill: { touch: 'HABILIDAD', keyboard: 'J', gamepad: 'X / □' },
};
const PAD_NAME: Record<InputDevice, string> = {
  touch: 'PAD',
  keyboard: '↑ ↓ ← →',
  gamepad: 'STICK',
};

/** A control's name as a coloured chip, the way it looks on the device in use. */
export function ControlChip({ control, device }: { control: Control; device: InputDevice }) {
  const name = control === 'pad' ? PAD_NAME[device] : BUTTON_NAME[control][device];
  return <b class={`chip chip--${control}${device === 'keyboard' ? ' chip--key' : ''}`}>{name}</b>;
}

/** A lesson text with the buttons of the device as chips and the pad named the way it is held. */
export function RichText({ text, device }: { text: DeviceText; device: InputDevice }) {
  const parts = textFor(text, device).split(/(\{TIRO\}|\{HAB\}|\{pad\})/);
  return (
    <>
      {parts.map((part) =>
        part === '{TIRO}' ? (
          <ControlChip control="shot" device={device} />
        ) : part === '{HAB}' ? (
          <ControlChip control="skill" device={device} />
        ) : part === '{pad}' ? (
          PAD_WORDS[device]
        ) : (
          part
        ),
      )}
    </>
  );
}

const ARROWS = [
  { key: 'up', text: '↑' },
  { key: 'left', text: '←' },
  { key: 'down', text: '↓' },
  { key: 'right', text: '→' },
] as const;

function lit(dir: Glyph['dir'], key: (typeof ARROWS)[number]['key']): boolean {
  if (dir === 'upRight') return key === 'up' || key === 'right';
  return dir === key;
}

/** One control doing its gesture, on a loop. */
export function ControlGlyph({ glyph, device }: { glyph: Glyph; device: InputDevice }) {
  const gesture = `glyph--${glyph.gesture}`;
  if (glyph.control === 'pad') {
    if (device === 'keyboard') {
      return (
        <span class={`glyph glyph--keys ${gesture}${glyph.dir === 'any' || !glyph.dir ? ' glyph--any' : ''}`}>
          {ARROWS.map((a) => (
            <kbd class={`glyph__key glyph__key--${a.key}${lit(glyph.dir, a.key) ? ' glyph__key--on' : ''}`}>{a.text}</kbd>
          ))}
        </span>
      );
    }
    return (
      <span class={`glyph glyph--stick ${gesture} glyph--to-${glyph.dir ?? 'any'}${device === 'gamepad' ? ' glyph--gamepad' : ''}`}>
        <i />
      </span>
    );
  }
  const name = device === 'gamepad' ? (glyph.control === 'shot' ? 'A' : 'X') : BUTTON_NAME[glyph.control][device];
  return (
    <span
      class={`glyph glyph--${device === 'keyboard' ? 'key' : 'btn'} glyph--${glyph.control} ${gesture}${device === 'gamepad' ? ' glyph--gamepad-btn' : ''}`}
    >
      <span class="glyph__name">{name}</span>
      {glyph.gesture === 'hold' && (
        <span class={`glyph__bar${glyph.control === 'shot' ? ' glyph__bar--shot' : ''}`}>
          <i />
        </span>
      )}
    </span>
  );
}

/** The demo of a challenge: its controls side by side ("+" at once, "›" one after the other). */
export function Demo({ glyphs, device }: { glyphs: Glyph[]; device: InputDevice }) {
  return (
    <span class="demo">
      {glyphs.map((g, i) => (
        <>
          {i > 0 && <span class="demo__join">{g.then ? '›' : '+'}</span>}
          <span class="demo__item">
            <ControlGlyph glyph={g} device={device} />
            {g.label && <span class="demo__label">{g.label}</span>}
          </span>
        </>
      ))}
    </span>
  );
}

/** The coach card at the top: the lesson, the challenge with its controls and how far it is. */
export function CoachCard() {
  const { tutorial: t, device, paused } = useStore(hud);
  if (!t || t.overlay || paused) return null;
  const step = t.step;
  const next = t.steps.find((s) => s.state === 'next');
  return (
    <>
      <div class={`coach${t.cheer ? ' coach--cheer' : ''}`}>
        <EmilioFace size={3.6} />
        <div class="coach__body">
          <div class="coach__top">
            <span>
              Lección {t.number} · {t.title}
            </span>
            <span class="coach__dots">
              {t.steps.map((s) => (
                <i class={`coach__dot coach__dot--${s.state}`} />
              ))}
            </span>
          </div>
          {t.cheer ? (
            <div class="coach__cheer" key={`cheer-${t.cheer}`}>
              <b>✓ {t.cheer}</b>
              <span>{next ? `Ahora: ${next.title}` : '¡Lección superada!'}</span>
            </div>
          ) : (
            step && (
              <div class="coach__step" key={step.title}>
                <strong class="coach__title">{step.title}</strong>
                <p class="coach__text">
                  <RichText text={step.text} device={device} />
                </p>
              </div>
            )
          )}
        </div>
        {!t.cheer && step && (
          <div class="coach__side">
            <Demo glyphs={step.demo} device={device} />
            <span class="coach__count">
              <span>
                <b>{step.progress}</b>/{step.need}
              </span>
              <em>{step.unit}</em>
            </span>
          </div>
        )}
      </div>
      {t.hint && !t.cheer && (
        <p class="coach-hint" key={t.hint.id}>
          {t.hint.text}
        </p>
      )}
    </>
  );
}

/** Keyboard and gamepad: the main button of a card answers to Enter and Space as soon as the card is up. */
function useFocus<T extends HTMLElement>(card: unknown, device: InputDevice) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (device !== 'touch') ref.current?.focus({ preventScroll: true });
  }, [card]);
  return ref;
}

const CONFETTI = Array.from({ length: 18 }, (_, i) => i);

/** Before a lesson (what it teaches) and after it (passed, and the next one). */
export function LessonOverlay() {
  const { actions } = useApp();
  const { tutorial: t, device } = useStore(hud);
  const main = useFocus<HTMLButtonElement>(t?.overlay, device);
  if (!t || !t.overlay) return null;
  if (t.overlay === 'intro') {
    return (
      <div class="lesson-overlay">
        <div class="lesson-card">
          <button class="lesson-card__back" onClick={actions.tutorialLessons}>
            ‹ Lecciones
          </button>
          <span class="lesson-card__kicker">
            Lección {t.number} de {t.total}
          </span>
          <h2 class="lesson-card__title">{t.title}</h2>
          <div class="lesson-card__coach">
            <EmilioFace size={4.4} />
            <p>
              «<RichText text={t.intro} device={device} />»
            </p>
          </div>
          <ol class="lesson-card__steps">
            {t.steps.map((s, i) => (
              <li>
                <b>{i + 1}</b>
                {s.title}
              </li>
            ))}
          </ol>
          <div class="lesson-card__actions">
            <button class="btn btn--go" ref={main} onClick={actions.tutorialBegin}>
              ¡Al agua!
            </button>
            {device !== 'touch' && (
              <span class="lesson-card__key">
                o pulsa <ControlChip control="shot" device={device} />
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }
  const done = t.steps.filter((s) => s.state === 'done').length;
  const passed = done > 0;
  return (
    <div class="lesson-overlay lesson-overlay--done">
      {passed && (
        <div class="confetti" aria-hidden="true">
          {CONFETTI.map((i) => (
            <i style={{ '--i': i }} />
          ))}
        </div>
      )}
      <div class={`lesson-card${passed ? ' lesson-card--done' : ''}`}>
        {passed && <span class="lesson-card__stamp">✓</span>}
        <span class="lesson-card__kicker">{passed ? '¡Lección superada!' : 'Lección saltada'}</span>
        <h2 class="lesson-card__title">{t.title}</h2>
        <ul class="lesson-card__steps lesson-card__steps--done">
          {t.steps.map((s) => (
            <li class={s.state === 'skipped' ? 'skipped' : ''}>
              <b>{s.state === 'skipped' ? '–' : '✓'}</b>
              {s.title}
            </li>
          ))}
        </ul>
        <div class="lesson-card__coach">
          <EmilioFace size={4.4} />
          <p>
            «
            {!passed
              ? 'Te has saltado todos los retos. Cuando quieras, la repetimos.'
              : t.next
                ? done === t.steps.length
                  ? `¡Bordado! La siguiente: ${t.next.title}.`
                  : `Bien. Repite lo que te has saltado cuando quieras. La siguiente: ${t.next.title}.`
                : '¡Ya sabes jugar! Ahora, a por un Amistoso.'}
            »
          </p>
        </div>
        <div class="lesson-card__actions">
          {t.next ? (
            <button class="btn btn--go" ref={main} onClick={() => t.next && actions.startTutorial(t.next.id)}>
              Siguiente ›
            </button>
          ) : (
            <button
              class="btn btn--go"
              ref={main}
              onClick={() => {
                actions.exitPlay();
                go('friendlySetup');
              }}
            >
              ¡A jugar!
            </button>
          )}
          <button class="btn btn--small" onClick={actions.restartPlay}>
            Repetir
          </button>
          <button class="btn btn--small" onClick={actions.tutorialLessons}>
            Lecciones
          </button>
        </div>
      </div>
    </div>
  );
}
