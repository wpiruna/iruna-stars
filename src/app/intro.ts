/** The title-screen intro: built from the game data (photos, caps, shield, logo, Emilio), and its sound. */
import type { Renderer } from 'pixi.js';
import { IntroMusic } from '../audio/music';
import type { Sfx } from '../audio/sfx';
import { imageUrl, personPlaceholder, playerPlaceholder, shieldPlaceholder } from '../data/images';
import type { GameData } from '../data/load';
import type { SaveStore } from '../persist/storage';
import { IntroView, type IntroPlayer } from '../render/intro/intro';
import { cuesBetween, MUSIC_OFFSET, type IntroCue } from '../render/intro/timeline';
import { fieldFromRules } from '../sim/field';

/** Nicknames compared without case or accents ("Txema" = "TXEMA", "Angel" = "Ángel"). */
const plainName = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

export async function createIntro(renderer: Renderer, data: GameData, save: SaveStore): Promise<IntroView> {
  // Captions are baked into textures: the fonts have to be ready first.
  try {
    await Promise.all([document.fonts.load('italic 800 40px "Barlow Condensed"'), document.fonts.load('40px Anton')]);
  } catch {
    // Without the Font Loading API a system font stands in.
  }
  const squad: IntroPlayer[] = data.ourTeam.players.map((p) => {
    const keeper = p.position === 'goalkeeper';
    const main = imageUrl(p.photos[0]);
    const special = imageUrl(p.photos[1]) ?? main;
    const placeholder = playerPlaceholder(p.number, keeper);
    return {
      number: p.number,
      nickname: p.nickname,
      position: p.position,
      keeper,
      photo: main !== undefined,
      photoUrl: main ?? placeholder,
      specialUrl: special ?? placeholder,
    };
  });
  // Scorers chosen in data/portada.json, by nickname; a name that is not in the squad is skipped.
  const scorers: IntroPlayer[] = [];
  for (const name of data.intro.scorers) {
    const found = squad.find((p) => plainName(p.nickname) === plainName(name));
    if (found) scorers.push(found);
    else console.warn(`[datos] portada.json: «${name}» no está en la plantilla; se salta.`);
  }
  const keeper = data.ourTeam.players.find((p) => p.position === 'goalkeeper');
  const logoUrl = imageUrl(data.club.logo);
  return new IntroView(renderer, {
    field: fieldFromRules(data.rules),
    ourCap: save.settings.cap,
    squad,
    scorers,
    keeperNumber: keeper?.number ?? 1,
    shieldUrl: imageUrl(data.ourTeam.shield) ?? shieldPlaceholder(data.ourTeam.id, data.ourTeam.code),
    teamName: data.ourTeam.name,
    ...(logoUrl ? { logoUrl } : {}),
    emilio: {
      name: data.club.president,
      role: 'Presidente',
      photoUrl: imageUrl(data.club.presidentPhoto) ?? personPlaceholder('president'),
      lines: data.intro.emilioLines,
    },
  });
}

/**
 * The sound of the intro, only when the viewer taps 🔊 (browsers allow no sound before a tap):
 * the music loop, and the game's own whistle, splash, net and ovation at their moments. While it
 * plays the intro follows the audio clock, so picture and music never drift apart.
 */
export class IntroAudio {
  private readonly music = new IntroMusic();
  private anchor: { intro: number; audio: number } | null = null;
  private last = 0;
  private starting = false;
  private readonly passed: IntroCue[] = [];

  constructor(
    private readonly sfx: Sfx,
    private readonly intro: IntroView,
  ) {}

  get on(): boolean {
    return this.anchor !== null || this.starting;
  }

  /** Call from the tap itself: the audio is unlocked inside the gesture. */
  async start(): Promise<boolean> {
    if (this.on) return true;
    this.sfx.unlock();
    const mix = this.sfx.mix;
    if (!mix) return false;
    this.starting = true;
    const started = await this.music.start(mix.context, mix.input, () => this.intro.now + 0.04 - MUSIC_OFFSET);
    this.starting = false;
    if (!started) return false;
    this.anchor = { intro: started.position + MUSIC_OFFSET, audio: started.at };
    this.last = this.anchor.intro;
    this.intro.paused = true;
    this.sfx.startAmbience({ crowd: true });
    return true;
  }

  stop(fade = 0.6): void {
    this.music.stop(fade);
    if (this.anchor) this.sfx.stopAmbience();
    this.anchor = null;
    this.intro.paused = false;
  }

  /** Every frame: the intro follows the music, and the moments it passes make their sound. */
  update(): void {
    const mix = this.sfx.mix;
    if (!this.anchor || !mix) return;
    const t = this.anchor.intro + Math.max(0, mix.context.currentTime - this.anchor.audio);
    this.intro.seek(t);
    for (const cue of cuesBetween(this.last, t, this.passed)) this.play(cue);
    this.last = t;
  }

  private play(cue: IntroCue): void {
    const { sfx } = this;
    if (cue === 'whistle') sfx.play('whistle');
    else if (cue === 'splash') sfx.play('splash', 0.8);
    else if (cue === 'pass') sfx.play('throw', 0.45);
    else if (cue === 'shot') sfx.play('throw', 1);
    else if (cue === 'net') sfx.play('net');
    else if (cue === 'goal') sfx.crowd('goalUs');
    else sfx.play('goalWhistle');
  }

  /** Recording (tools): everything that sounds also goes to `node`. */
  tap(node: AudioNode): void {
    this.sfx.tap(node);
  }
}
