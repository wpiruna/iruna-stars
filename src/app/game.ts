/** Wires everything together: data, saved settings, renderer, fixed-step loop, input and UI. */
import { h, render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { Sfx } from '../audio/sfx';
import { FixedLoop } from '../core/loop';
import { loadGameData } from '../data/load';
import { DEBUG_AVAILABLE, debugParam, debugRequestedByUrl } from '../debug/config';
import { Controller } from '../input/controller';
import { TouchControls } from '../input/touch';
import { SaveStore } from '../persist/storage';
import { Backdrop } from '../render/backdrop';
import type { IntroView } from '../render/intro/intro';
import { NUMBER_FONT } from '../render/caps';
import { QualityManager } from '../render/quality';
import { Stage } from '../render/stage';
import type { LabSettings } from '../sim/duel/lab';
import { App } from '../ui/App';
import type { AppActions } from '../ui/context';
import { emptyHud, hud } from '../ui/hud';
import { go, ui } from '../ui/state';
import {
  blockBrowserGestures,
  enterImmersive,
  isTouchDevice,
  keepAwake,
  promptInstall,
  watchInputDevice,
  watchInstallPrompt,
} from './platform';
import { AttackSession } from './attack';
import { createIntro, IntroAudio } from './intro';
import { MatchSession } from './match';
import { DEFAULT_LAB_SETTINGS, PlaySession, type PlayRequest } from './play';
import type { Session } from './session';
import type { AttackScenario } from '../ui/hud';
import type { LessonId } from './lessons';
import { TutorialSession } from './tutorial';

type Request =
  | PlayRequest
  | { kind: 'attack'; rivalId: string; scenario: AttackScenario }
  | { kind: 'match'; rivalId: string; refereeId: string | null }
  | { kind: 'tutorial'; lesson: LessonId; skipIntro?: boolean };

export async function startGame(gameHost: HTMLElement, controlsHost: HTMLElement, uiHost: HTMLElement): Promise<void> {
  const data = loadGameData();
  const save = new SaveStore();
  const quality = new QualityManager(data.tuning.calidad);
  quality.setChoice(save.settings.quality);
  const sfx = new Sfx();
  const AMBIENCE = { normal: 1, bajo: 0.5, no: 0 } as const;
  sfx.enabled = save.settings.sound;
  sfx.ambienceLevel = AMBIENCE[save.settings.ambience];

  // Cap numbers are baked into textures: the font has to be ready before the first one.
  try {
    await document.fonts.load(`32px ${NUMBER_FONT}`);
  } catch {
    // Without the Font Loading API the browser falls back to a system font for a moment.
  }

  const stage = await Stage.create(gameHost, quality);
  const backdrop = new Backdrop(stage.app.renderer);
  stage.root.addChild(backdrop.view);
  // The intro of the title screen (approved by Julián on 21-11-2026). Should it fail to build, the
  // title keeps the old scene of caps in the water.
  let intro: IntroView | null = null;
  try {
    intro = await createIntro(stage.app.renderer, data, save);
  } catch (error) {
    console.warn('[portada] sin intro:', error);
  }
  if (intro) {
    stage.root.addChild(intro.view);
    ui.set({ intro: true });
  }
  const introAudio = intro ? new IntroAudio(sfx, intro) : null;
  const introOnScreen = (): boolean => intro !== null && session === null && ui.get().screen === 'title';
  const stopIntroMusic = (fade: number): void => {
    if (!introAudio?.on) return;
    introAudio.stop(fade);
    ui.set({ introMusic: false });
  };

  // --- Input ------------------------------------------------------------------------------------
  const controller = new Controller();
  controller.attach(window);
  const touch = new TouchControls(controlsHost, () => session?.setPaused(true));
  touch.apply(save.settings);
  controller.touch = touch;
  let touchSeen = isTouchDevice();

  save.subscribe((saved) => {
    if (saved.settings.quality !== quality.mode) quality.setChoice(saved.settings.quality);
    sfx.enabled = saved.settings.sound;
    sfx.ambienceLevel = AMBIENCE[saved.settings.ambience];
    sfx.applyLevel();
    touch.apply(saved.settings);
  });

  // --- Play session -----------------------------------------------------------------------------
  let session: Session | null = null;
  let lastRequest: Request | null = null;
  let labSettings: LabSettings = DEFAULT_LAB_SETTINGS;

  // Paused: the water and the crowd drop to a whisper.
  let wasPaused = false;
  let cue = '';
  hud.subscribe(() => {
    const paused = hud.get().paused;
    if (paused !== wasPaused) sfx.duckAmbience(paused);
    wasPaused = paused;
    // «Aprende a jugar»: the touch controls of the challenge light up.
    const controls = hud.get().tutorial?.cue ?? [];
    if (controls.join() !== cue) {
      cue = controls.join();
      touch.cue(controls);
    }
  });

  const endSession = (): void => {
    if (!session) return;
    sfx.stopAmbience();
    stage.root.removeChild(session.view);
    session.view.destroy({ children: true });
    session = null;
    backdrop.view.visible = true;
    touch.setVisible(false);
  };

  const startSession = (request: Request): void => {
    endSession();
    lastRequest = request;
    sfx.unlock();
    void keepAwake(true);
    const renderer = stage.app.renderer;
    if (request.kind === 'tutorial') {
      session = new TutorialSession({ renderer, data, save, controller, sfx }, request.lesson, request.skipIntro ?? false);
    } else if (request.kind === 'attack' && (request.scenario === 'contra2x1' || request.scenario === 'contra3x2')) {
      const rival = data.rivals.find((team) => team.id === request.rivalId) ?? data.rivals[0];
      if (!rival) return;
      const counter = request.scenario === 'contra2x1' ? { attackers: 2, defenders: 1 } : { attackers: 3, defenders: 2 };
      session = new MatchSession({ renderer, data, save, controller, sfx, onFinished: () => go('menu') }, rival, { counter });
    } else if (request.kind === 'attack' && (request.scenario === 'superioridad' || request.scenario === 'inferioridad')) {
      const rival = data.rivals.find((team) => team.id === request.rivalId) ?? data.rivals[0];
      if (!rival) return;
      const manUp = request.scenario === 'superioridad' ? 'attack' : 'defend';
      session = new MatchSession({ renderer, data, save, controller, sfx, onFinished: () => go('menu') }, rival, { manUp });
    } else if (request.kind === 'attack') {
      const rival = data.rivals.find((team) => team.id === request.rivalId) ?? data.rivals[0];
      if (!rival) return;
      const scenario = request.scenario === 'entradas' || request.scenario === 'boya' ? request.scenario : 'completo';
      session = new AttackSession({ renderer, data, save, controller, sfx }, rival, scenario);
    } else if (request.kind === 'match') {
      const rival = data.rivals.find((team) => team.id === request.rivalId) ?? data.rivals[0];
      if (!rival) return;
      session = new MatchSession({ renderer, data, save, controller, sfx, onFinished: () => go('matchResult') }, rival, { refereeId: request.refereeId });
    } else {
      session = new PlaySession({ renderer, data, save, controller, sfx, onFinished: () => go('shootoutResult') }, request, labSettings);
    }
    session.layout(stage.viewport.width, stage.viewport.height);
    stage.root.addChild(session.view);
    backdrop.view.visible = false;
    go('play');
  };

  stage.onResize((viewport) => {
    backdrop.layout(viewport.width, viewport.height);
    intro?.layout(viewport.width, viewport.height);
    session?.layout(viewport.width, viewport.height);
    touch.apply(save.settings);
  });

  let load = 1;
  let updateServiceWorker: ((reload?: boolean) => Promise<void>) | null = null;
  const toggleDebug = (): void => {
    if (DEBUG_AVAILABLE) ui.set({ debug: !ui.get().debug });
  };
  const actions: AppActions = {
    start() {
      sfx.unlock();
      stopIntroMusic(0.8);
      void enterImmersive();
      void keepAwake(true);
      go('menu');
    },
    toggleIntroMusic() {
      if (!introAudio) return;
      if (introAudio.on) {
        stopIntroMusic(0.5);
        return;
      }
      ui.set({ introMusic: true });
      void introAudio.start().then((ok) => {
        if (!ok) ui.set({ introMusic: false });
      });
    },
    applyUpdate() {
      void updateServiceWorker?.(true);
    },
    install() {
      void promptInstall();
    },
    setLoad(multiplier) {
      load = multiplier;
      backdrop.setLoad(multiplier);
    },
    toggleDebug,
    debugCall(kind) {
      session?.debugCall?.(kind);
    },
    startShootout(rivalId) {
      void enterImmersive();
      startSession({ kind: 'shootout', rivalId });
    },
    startLab() {
      void enterImmersive();
      startSession({ kind: 'lab' });
    },
    startAttack(rivalId, scenario) {
      void enterImmersive();
      startSession({ kind: 'attack', rivalId, scenario });
    },
    startMatch(rivalId, refereeId = null) {
      void enterImmersive();
      startSession({ kind: 'match', rivalId, refereeId });
    },
    exitPlay() {
      endSession();
      hud.set(emptyHud());
      go('menu');
    },
    restartPlay() {
      // A lesson again: straight into the water, without its card.
      if (lastRequest) startSession(lastRequest.kind === 'tutorial' ? { ...lastRequest, skipIntro: true } : lastRequest);
    },
    startTutorial(lesson) {
      void enterImmersive();
      startSession({ kind: 'tutorial', lesson });
    },
    tutorialBegin() {
      if (session instanceof TutorialSession) session.begin();
    },
    tutorialSkip() {
      if (session instanceof TutorialSession) session.skipStep();
    },
    tutorialLessons() {
      endSession();
      hud.set(emptyHud());
      go('tutorial');
    },
    setPaused(paused) {
      session?.setPaused(paused);
    },
    openBench() {
      session?.openBench?.();
    },
    closeBench() {
      session?.closeBench?.();
    },
    benchChange(outId, inId) {
      session?.benchChange?.(outId, inId);
    },
    benchAuto() {
      session?.benchAuto?.();
    },
    callTimeout() {
      session?.callTimeout?.();
    },
    configureLab(settings) {
      labSettings = settings;
      if (session instanceof PlaySession) session.configureLab(settings);
    },
    resetLabStats() {
      if (session instanceof PlaySession) session.resetLabStats();
    },
    click() {
      sfx.unlock();
      sfx.play('click');
    },
  };

  blockBrowserGestures();
  watchInputDevice((device) => {
    ui.set({ device });
    controller.fallback = device;
  });
  watchInstallPrompt((canInstall) => ui.set({ canInstall }));
  window.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch') touchSeen = true;
    sfx.unlock();
  });
  window.addEventListener('keydown', (event) => {
    sfx.unlock();
    const screen = ui.get().screen;
    if (event.code === 'F3' || event.code === 'Backquote') {
      event.preventDefault();
      toggleDebug();
    } else if (screen === 'title' && !event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey) {
      actions.start();
    } else if (event.code === 'Escape' && screen !== 'title' && screen !== 'play') {
      // In play, Escape is the pause button and is handled by the controller.
      if (screen === 'shootoutResult' || screen === 'matchResult') actions.exitPlay();
      else go('menu');
    }
  });

  if (DEBUG_AVAILABLE && debugRequestedByUrl()) ui.set({ debug: true });
  const SCREEN_PARAM = {
    titulo: 'title',
    intro: 'title',
    menu: 'menu',
    datos: 'data',
    ajustes: 'settings',
    instalar: 'install',
    tanda: 'shootoutSetup',
    entrenamiento: 'attackSetup',
    amistoso: 'friendlySetup',
    aprender: 'tutorial',
  } as const;
  const requested = debugParam('pantalla');
  const scenario = debugParam('escenario');
  if (requested === 'laboratorio') startSession({ kind: 'lab' });
  else if (requested === 'ataque') {
    startSession({
      kind: 'attack',
      rivalId: debugParam('rival') ?? data.rivals[0]?.id ?? '',
      scenario: (['entradas', 'boya', 'contra2x1', 'contra3x2', 'superioridad', 'inferioridad'] as const).find((s) => s === scenario) ?? 'completo',
    });
  }
  else if (requested === 'partido') startSession({ kind: 'match', rivalId: debugParam('rival') ?? data.rivals[0]?.id ?? '', refereeId: debugParam('arbitro') ?? null });
  else if (requested === 'leccion') startSession({ kind: 'tutorial', lesson: (debugParam('leccion') ?? 'pase') as LessonId });
  else if (requested === 'penaltis') startSession({ kind: 'shootout', rivalId: debugParam('rival') ?? data.rivals[0]?.id ?? '' });
  else if (requested && requested in SCREEN_PARAM) go(SCREEN_PARAM[requested as keyof typeof SCREEN_PARAM]);
  const requestedLoad = Number(debugParam('carga'));
  if (requestedLoad > 1) actions.setLoad(requestedLoad);
  const recording = intro !== null && debugParam('grabar') !== null;
  if (intro && recording) {
    // Recording the intro frame by frame (tools/navegador): full quality, the time only moves on
    // request, and the CSS animations (the blinking button) follow the same clock.
    quality.setChoice('alta');
    intro.paused = true;
    ui.set({ device: 'touch' });
    const recorder = {
      ready: intro.ready,
      /** Plays the intro with its sound from the start for `seconds` and records what sounds. */
      async recordAudio(seconds: number): Promise<{ data: string; lead: number }> {
        sfx.unlock();
        const mix = sfx.mix;
        if (!mix || !introAudio) throw new Error('sin audio');
        await mix.context.resume();
        const tap = mix.context.createMediaStreamDestination();
        introAudio.tap(tap);
        const chunks: Blob[] = [];
        const capture = new MediaRecorder(tap.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 192000 });
        capture.ondataavailable = (event) => chunks.push(event.data);
        const begin = mix.context.currentTime;
        capture.start();
        await new Promise((resolve) => setTimeout(resolve, 400));
        intro.seek(0);
        await introAudio.start();
        const lead = mix.context.currentTime - begin;
        const timer = setInterval(() => introAudio.update(), 8);
        await new Promise((resolve) => setTimeout(resolve, (seconds + 0.5) * 1000));
        clearInterval(timer);
        introAudio.stop(0.05);
        const done = new Promise((resolve) => (capture.onstop = resolve));
        capture.stop();
        await done;
        const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return { data: btoa(binary), lead };
      },
      seek(seconds: number): void {
        intro.seek(seconds);
        intro.render(0, quality.profile);
        stage.render();
        for (const animation of document.getAnimations()) {
          animation.pause();
          animation.currentTime = seconds * 1000;
        }
      },
    };
    (window as unknown as { __intro: typeof recorder }).__intro = recorder;
  }

  render(h(App, { context: { data, save, actions } }), uiHost);

  if (!__SINGLE_FILE__ && 'serviceWorker' in navigator && import.meta.env.PROD) {
    updateServiceWorker = registerSW({
      onNeedRefresh: () => ui.set({ updateReady: true }),
      onOfflineReady: () => ui.set({ offlineReady: true }),
    });
  }

  // --- Main loop: fixed 60 Hz simulation, interpolated render ---------------------------------
  const loop = new FixedLoop(() => {
    if (session) session.step();
    else if (introOnScreen()) intro?.step();
    else backdrop.step();
  });
  let last = performance.now();
  let frames = 0;
  let fpsWindowStart = last;

  const frame = (now: number): void => {
    if (recording) {
      // Each recorded frame is drawn on request (seek): the loop stays out of the way.
      requestAnimationFrame(frame);
      return;
    }
    const elapsed = Math.min(now - last, 250);
    last = now;
    quality.sample(elapsed);
    // Slow motion stretches simulated time; the picture keeps its full frame rate.
    const alpha = loop.advance(elapsed * (session?.timeScale ?? 1));
    const showIntro = introOnScreen();
    if (intro) intro.view.visible = showIntro;
    if (showIntro) introAudio?.update();
    else stopIntroMusic(0.5);
    if (!session) backdrop.view.visible = !showIntro;
    if (session) session.render(alpha, elapsed / 1000, quality.profile);
    else if (showIntro) intro?.render(alpha, quality.profile);
    else backdrop.render(alpha, quality.profile);
    stage.render();

    const playing = session !== null && ui.get().screen === 'play';
    touch.setVisible(playing && touchSeen && !hud.get().paused && !hud.get().result && !hud.get().tutorial?.overlay);
    touch.frame();

    frames++;
    if (now - fpsWindowStart >= 500) {
      const fps = (frames * 1000) / (now - fpsWindowStart);
      frames = 0;
      fpsWindowStart = now;
      if (ui.get().debug) {
        const { viewport } = stage;
        ui.set({
          debugInfo: {
            fps,
            frameMs: quality.frameMs,
            quality: quality.level,
            qualityMode: quality.mode,
            density: viewport.density,
            logical: `${Math.round(viewport.width)}×${Math.round(viewport.height)}`,
            canvas: `${stage.app.canvas.width}×${stage.app.canvas.height}`,
            ticks: loop.ticks,
            swimmers: backdrop.swimmerCount,
            load,
            sim: session?.debugLine() ?? '',
            seed: session ? String(session.seed) : '',
          },
        });
      }
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // Coming back from the background must not look like a performance drop; and a game left
  // in the background pauses itself.
  document.addEventListener('visibilitychange', () => {
    last = performance.now();
    loop.reset();
    sfx.setHidden(document.visibilityState === 'hidden');
    if (document.visibilityState === 'hidden') {
      if (session && ui.get().screen === 'play') session.setPaused(true);
      touch.release();
    } else if (ui.get().screen !== 'title') {
      void keepAwake(true);
    }
  });
}
