/**
 * The music of the title-screen intro: an original rock track made with Gemini for the game,
 * cut to a 20-second loop (src/audio/portada.mp3: two bars of stabs + an eight-bar phrase that
 * ends in a fill back into the stabs, 120 BPM). It only plays when the viewer taps 🔊.
 * The loop runs on the audio clock, sample-accurate; the intro follows that clock.
 */
import musicUrl from './portada.mp3?url';

/** The file carries 0.1 s of the loop's end before it and 0.1 s of its start after it. */
const PRE_ROLL = 0.1;
export const MUSIC_LOOP_SECONDS = 20;
/** Through the master of the effects (×0.55): the track is mastered loud. */
const LEVEL = 0.9;

export class IntroMusic {
  private loading: Promise<AudioBuffer | null> | null = null;
  private source: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;

  get playing(): boolean {
    return this.source !== null;
  }

  /** Decodes the track once (it is bundled: no network needed). */
  load(context: BaseAudioContext): Promise<AudioBuffer | null> {
    this.loading ??= fetch(musicUrl)
      .then((response) => response.arrayBuffer())
      .then((data) => context.decodeAudioData(data))
      .catch(() => null);
    return this.loading;
  }

  /**
   * Starts `position` seconds into the loop, a moment from now. Returns the audio-clock time at
   * which that position sounds (null if the track could not be decoded).
   */
  async start(context: AudioContext, output: AudioNode, position: () => number): Promise<{ at: number; position: number } | null> {
    const buffer = await this.load(context);
    if (!buffer) return null;
    this.stop(0);
    const gain = context.createGain();
    const at = context.currentTime + 0.04;
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(LEVEL, at + 0.08);
    gain.connect(output);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = PRE_ROLL;
    source.loopEnd = PRE_ROLL + MUSIC_LOOP_SECONDS;
    source.connect(gain);
    const p = position();
    const inLoop = ((p % MUSIC_LOOP_SECONDS) + MUSIC_LOOP_SECONDS) % MUSIC_LOOP_SECONDS;
    source.start(at, PRE_ROLL + inLoop);
    this.source = source;
    this.gain = gain;
    return { at, position: p };
  }

  /** Fades out over `fade` seconds. */
  stop(fade = 0.6): void {
    const source = this.source;
    const gain = this.gain;
    this.source = null;
    this.gain = null;
    if (!source || !gain) return;
    try {
      const now = gain.context.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.02, fade));
      source.stop(now + Math.max(0.02, fade) + 0.05);
    } catch {
      // Already stopped.
    }
  }
}
