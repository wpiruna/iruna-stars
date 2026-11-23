/** «Aprende a jugar»: the lessons, which ones are passed and where to start. */
import { lessonsFor } from '../../app/lessons';
import { EmilioFace } from '../components/Bench';
import { ControlChip } from '../components/Coach';
import { useApp } from '../context';
import { go, ui } from '../state';
import { useStore } from '../store';

export function Tutorial() {
  const { data, save, actions } = useApp();
  const { device } = useStore(ui);
  const lessons = lessonsFor(data.tuning.tutorial);
  const passed = new Set(save.get().tutorial);
  const done = lessons.filter((l) => passed.has(l.id)).length;
  const next = lessons.find((l) => !passed.has(l.id)) ?? null;
  const line =
    done === 0
      ? `${lessons.length} lecciones cortas, en el agua y con el balón. Empieza por la primera: en un rato sabes jugar.`
      : next
        ? `Llevas ${done} de ${lessons.length}. Te toca: ${next.title}.`
        : '¡Las tienes todas! Repite la que quieras cuando quieras.';
  return (
    <section class="screen panel-screen tutorial">
      <header class="panel-screen__header">
        <button class="btn btn--back" onClick={() => go('menu')}>
          ‹ Volver
        </button>
        <h2 class="heading heading--big">Aprende a jugar</h2>
        <div class="tutorial__meter">
          <span>
            <b>{done}</b>/{lessons.length} superadas
          </span>
          <i>
            <b style={{ width: `${(100 * done) / lessons.length}%` }} />
          </i>
        </div>
      </header>
      <div class="tutorial__coach">
        <EmilioFace size={3.4} />
        <p>
          <b>{data.club.president}:</b> «{line}»
        </p>
      </div>
      <div class="panel-screen__body">
        <div class="lessons">
          {lessons.map((lesson, i) => {
            const isDone = passed.has(lesson.id);
            const isNext = next?.id === lesson.id;
            return (
              <button
                class={`lesson${isDone ? ' lesson--done' : ''}${isNext ? ' lesson--next' : ''}`}
                onClick={() => {
                  actions.click();
                  actions.startTutorial(lesson.id);
                }}
              >
                <span class="lesson__number">{i + 1}</span>
                <strong class="lesson__title">{lesson.title}</strong>
                <span class="lesson__text">{lesson.short}</span>
                <span class="lesson__controls">
                  {lesson.controls.map((c) => (
                    <ControlChip control={c} device={device} />
                  ))}
                </span>
                <span class="lesson__state">{isDone ? '✓ Superada' : isNext ? '▶ Empieza aquí' : `${lesson.steps.length} retos`}</span>
              </button>
            );
          })}
          <button
            class="lesson lesson--play"
            onClick={() => {
              actions.click();
              go('friendlySetup');
            }}
          >
            <strong class="lesson__title">¡A jugar!</strong>
            <span class="lesson__text">Cuando las tengas, un Amistoso de verdad contra el rival que elijas.</span>
            <span class="lesson__state">Amistoso ›</span>
          </button>
        </div>
      </div>
    </section>
  );
}
