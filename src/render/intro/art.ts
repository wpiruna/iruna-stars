/**
 * Drawing kit for the intro: caption styles, the player "cromo", the logo, rays, sparkles, speed
 * lines and the wipe. Everything is drawn with code once (and baked where it helps); the intro
 * only moves, scales and fades it frame by frame.
 */
import { Container, FillGradient, Graphics, Sprite, Text, type Renderer, type Texture, type TextStyleOptions } from 'pixi.js';
import { NUMBER_FONT } from '../caps';

export const INK = 0x04112a;
export const NAVY = 0x061a3a;
export const NAVY_2 = 0x0b2a5c;
export const YELLOW = 0xffd23f;
export const ORANGE = 0xff7a1a;
export const CYAN = 0x7fd3ff;
export const WHITE = 0xf5f9ff;
const TEXT_FONT = 'Barlow Condensed';

/** Card colours by position, the same as the cromos of the menus. */
export const POSITION_TINT = {
  goalkeeper: 0xe23b46,
  center: 0x7a3fd1,
  wing: 0x0f9b76,
  point: 0xd97a12,
  driver: 0x1668c9,
} as const;

/** Big arcade caption: Anton, ink outline and a hard shadow underneath. */
export function caption(text: string, size: number, fill: number | FillGradient = YELLOW): Text {
  const label = new Text({
    text,
    style: {
      fontFamily: NUMBER_FONT,
      fontSize: size,
      fill,
      stroke: { color: INK, width: Math.round(size * 0.13), join: 'round' },
      dropShadow: { color: INK, alpha: 1, distance: Math.round(size * 0.07), angle: Math.PI / 2, blur: 0 },
      padding: Math.round(size * 0.2),
    },
  });
  label.anchor.set(0.5);
  return label;
}

/** Condensed italic text, the voice of the menus. */
export function plain(text: string, size: number, fill = WHITE, extra: TextStyleOptions = {}): Text {
  const label = new Text({
    text,
    style: {
      fontFamily: TEXT_FONT,
      fontWeight: '800',
      fontStyle: 'italic',
      fontSize: size,
      fill,
      padding: Math.round(size * 0.2),
      ...extra,
    },
  });
  label.anchor.set(0.5);
  return label;
}

/** Yellow-to-orange, like the letters of the logo. */
export function logoGradient(): FillGradient {
  return new FillGradient({
    type: 'linear',
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    textureSpace: 'local',
    colorStops: [
      { offset: 0, color: 0xfff3a6 },
      { offset: 0.38, color: YELLOW },
      { offset: 0.62, color: ORANGE },
      { offset: 1, color: 0xd9431a },
    ],
  });
}

/** The player cromo: photo, dorsal on a disc, nickname on a plate in the colour of his position. */
export class Card {
  readonly view = new Container();
  readonly width: number;
  readonly height: number;
  private readonly photo = new Sprite();
  private readonly frame = new Graphics();
  private readonly plate = new Graphics();
  private readonly badge = new Graphics();
  private readonly number: Text;
  private readonly name: Text;
  private readonly flashRect = new Graphics();
  private readonly photoW: number;
  private readonly photoH: number;
  private readonly plateH: number;

  constructor(photoWidth: number, label?: string) {
    const border = Math.round(photoWidth * 0.035);
    this.photoW = photoWidth;
    this.photoH = Math.round((photoWidth * 4) / 3);
    this.plateH = Math.round(photoWidth * 0.27);
    this.width = photoWidth + border * 2;
    this.height = this.photoH + this.plateH + border * 2;
    const w = this.width;
    const h = this.height;
    const shadow = new Graphics().roundRect(-w / 2 + 9, -h / 2 + 12, w, h, 14).fill({ color: INK, alpha: 0.45 });
    this.frame.roundRect(-w / 2, -h / 2, w, h, 14).fill(WHITE).stroke({ color: INK, width: 4 });
    // Photos come 3:4 like the box: no mask needed, they are just sized to it.
    this.photo.anchor.set(0.5, 0);
    this.photo.position.set(0, -h / 2 + border);
    // Shade at the foot of the photo, so the plate sits on it.
    const shade = new Graphics();
    for (let i = 0; i < 8; i++) {
      const y = -h / 2 + border + this.photoH * (0.62 + i * 0.0475);
      shade.rect(-photoWidth / 2, y, photoWidth, this.photoH * 0.0475 + 1).fill({ color: INK, alpha: 0.05 + i * 0.035 });
    }
    this.number = new Text({
      text: '',
      style: { fontFamily: NUMBER_FONT, fontSize: Math.round(photoWidth * 0.2), fill: 0xffffff },
    });
    this.number.anchor.set(0.5, 0.54);
    this.name = plain('', Math.round(photoWidth * 0.165), WHITE, { stroke: { color: INK, width: 5, join: 'round' }, letterSpacing: 1 });
    this.name.position.set(0, h / 2 - border - this.plateH / 2);
    const r = photoWidth * 0.15;
    this.number.position.set(-w / 2 + r + border * 0.6, -h / 2 + r + border * 0.6);
    this.view.addChild(shadow, this.frame, this.photo, shade, this.plate, this.badge, this.number, this.name, this.flashRect);
    if (label) {
      // A tag over the card: "GOLEADOR".
      const tag = new Container();
      const text = caption(label, Math.round(photoWidth * 0.17), INK);
      text.style.stroke = { color: WHITE, width: 0 };
      text.style.dropShadow = false;
      const tw = text.width + 30;
      const th = photoWidth * 0.25;
      tag.addChild(new Graphics().poly([-tw / 2 + 8, -th / 2, tw / 2 + 8, -th / 2, tw / 2 - 8, th / 2, -tw / 2 - 8, th / 2]).fill(YELLOW).stroke({ color: INK, width: 4 }), text);
      tag.position.set(w * 0.1, -h / 2 - th * 0.45);
      tag.rotation = -0.05;
      this.view.addChild(tag);
    }
    this.flashRect.roundRect(-w / 2, -h / 2, w, h, 14).fill(0xffffff);
    this.flashRect.alpha = 0;
    this.flashRect.blendMode = 'add';
  }

  set(texture: Texture, number: number, nickname: string, tint: number): void {
    this.photo.texture = texture;
    this.photo.width = this.photoW;
    this.photo.height = this.photoH;
    const w = this.width;
    const h = this.height;
    const border = (w - this.photoW) / 2;
    this.plate.clear().rect(-this.photoW / 2, h / 2 - border - this.plateH, this.photoW, this.plateH).fill(tint);
    const r = this.photoW * 0.15;
    this.badge.clear().circle(this.number.x, this.number.y, r).fill(tint).stroke({ color: 0xffffff, width: 4 });
    this.number.text = String(number);
    this.name.text = nickname.toUpperCase();
    const room = this.photoW - 14;
    this.name.scale.set(Math.min(1, room / Math.max(1, this.name.width / this.name.scale.x)));
  }

  /** 0–1: a white flash over the card. */
  flash(amount: number): void {
    this.flashRect.alpha = amount * 0.55;
  }
}

/** The logo, built like the one of the menus: WATERPOLO, IRUÑA STARS in gold and the 26-27 tag. */
export class LogoArt {
  readonly view = new Container();
  readonly top: Text;
  readonly main: Text;
  readonly season = new Container();
  readonly shield = new Container();
  private readonly shieldPhoto = new Sprite();
  private readonly letters = new Container();
  private readonly custom = new Sprite();

  constructor() {
    this.main = caption('IRUÑA STARS', 150, logoGradient());
    this.main.style.stroke = { color: INK, width: 22, join: 'round' };
    this.main.style.dropShadow = { color: INK, alpha: 0.6, distance: 11, angle: Math.PI / 2, blur: 0 };
    this.top = caption('WATERPOLO', 44, WHITE);
    this.top.style.letterSpacing = 18;
    this.top.style.stroke = { color: INK, width: 8, join: 'round' };
    const seasonText = caption('26-27', 44, INK);
    seasonText.style.stroke = { color: INK, width: 0 };
    seasonText.style.dropShadow = false;
    const sw = seasonText.width + 10;
    const sh = 58;
    this.season.addChild(new Graphics().roundRect(-sw / 2, -sh / 2, sw, sh, 8).fill(CYAN).stroke({ color: INK, width: 4 }), seasonText);
    seasonText.y = 2;

    const disc = new Graphics().circle(0, 0, 58).fill(0xffffff).stroke({ color: INK, width: 4 });
    this.shieldPhoto.anchor.set(0.5);
    this.shield.addChild(new Graphics().circle(5, 8, 58).fill({ color: INK, alpha: 0.5 }), disc, this.shieldPhoto);

    // The same tilt as the CSS logo (skewX −9°, rotate −2°).
    const letters = this.letters;
    letters.addChild(this.top, this.main, this.season);
    letters.skew.set(-0.157, 0);
    letters.rotation = -0.035;
    this.top.position.set(0, -88);
    this.main.position.set(0, 18);
    this.season.position.set(this.main.width / 2 - 70, 112);
    this.custom.anchor.set(0.5);
    this.custom.visible = false;
    this.view.addChild(this.shield, letters, this.custom);
    this.shield.position.set(0, -205);
  }

  /** The club's own logo (assets/logo/logo.png) replaces the one drawn with code. */
  setCustom(texture: Texture): void {
    this.custom.texture = texture;
    this.custom.scale.set(Math.min(960 / texture.width, 320 / texture.height));
    this.custom.position.set(0, 20);
    this.custom.visible = true;
    this.letters.visible = false;
  }

  setShield(texture: Texture): void {
    this.shieldPhoto.texture = texture;
    const k = 92 / Math.max(texture.width, texture.height);
    this.shieldPhoto.scale.set(k);
  }
}

/** Rays from a centre (white, tinted where used). */
export function raysTexture(renderer: Renderer): Texture {
  const g = new Graphics();
  const rays = 18;
  const radius = 900;
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    const w = (Math.PI / rays) * 0.55;
    g.poly([0, 0, Math.cos(a - w) * radius, Math.sin(a - w) * radius, Math.cos(a + w) * radius, Math.sin(a + w) * radius]).fill({ color: 0xffffff, alpha: 1 });
  }
  const texture = renderer.generateTexture({ target: g, resolution: 0.5, antialias: true });
  g.destroy();
  return texture;
}

/** A four-point sparkle. */
export function sparkleTexture(renderer: Renderer): Texture {
  const g = new Graphics();
  const r = 40;
  const k = 0.16;
  g.poly([0, -r, r * k, -r * k, r, 0, r * k, r * k, 0, r, -r * k, r * k, -r, 0, -r * k, -r * k]).fill(0xffffff);
  g.circle(0, 0, r * 0.22).fill(0xffffff);
  const texture = renderer.generateTexture({ target: g, resolution: 1, antialias: true });
  g.destroy();
  return texture;
}

/** Manga speed lines round the edge of the screen; the centre stays clear. */
export function speedLinesTexture(renderer: Renderer): Texture {
  const g = new Graphics();
  const count = 46;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + Math.sin(i * 12.9898) * 0.05;
    const inner = 560 + ((i * 37) % 5) * 45;
    const outer = 900;
    const w = 0.012 + ((i * 53) % 4) * 0.004;
    g.poly([
      Math.cos(a) * inner,
      Math.sin(a) * inner,
      Math.cos(a - w) * outer,
      Math.sin(a - w) * outer,
      Math.cos(a + w) * outer,
      Math.sin(a + w) * outer,
    ]).fill(0xffffff);
  }
  const texture = renderer.generateTexture({ target: g, resolution: 0.6, antialias: true });
  g.destroy();
  return texture;
}

/** Dark edges, clear centre: stacked rings of ink (no blur filter). */
export function vignetteTexture(renderer: Renderer): Texture {
  const g = new Graphics();
  const size = 256;
  const steps = 10;
  for (let i = 0; i < steps; i++) {
    const r = size * (0.36 + i * 0.045);
    g.rect(-size, -size, size * 2, size * 2).fill({ color: INK, alpha: 0.085 }).circle(0, 0, r).cut();
  }
  const texture = renderer.generateTexture({ target: g, resolution: 0.5, antialias: true });
  g.destroy();
  return texture;
}

/**
 * The wipe between beats: a wide navy band with yellow and cyan stripes on both edges and our
 * shield in the middle, sweeping left to right. It covers the whole screen around the cut.
 */
export class Wipe {
  readonly view = new Container();
  private readonly band = new Graphics();
  readonly badge = new Container();
  private width = 1280;
  private height = 720;
  private readonly slant = 220;
  private readonly badgePhoto = new Sprite();

  constructor() {
    const disc = new Graphics().circle(0, 0, 64).fill(0xffffff).stroke({ color: YELLOW, width: 8 });
    this.badgePhoto.anchor.set(0.5);
    this.badge.addChild(disc, this.badgePhoto);
    this.view.addChild(this.band, this.badge);
    this.view.visible = false;
  }

  setShield(texture: Texture): void {
    this.badgePhoto.texture = texture;
    this.badgePhoto.scale.set(100 / Math.max(texture.width, texture.height));
  }

  layout(width: number, height: number): void {
    this.width = width;
    this.height = height;
    const s = this.slant;
    const core = this.coreWidth();
    const g = this.band.clear();
    const para = (x: number, w: number, color: number): void => {
      g.poly([x, 0, x + w, 0, x + w - s, height, x - s, height]).fill(color);
    };
    para(-70, 40, CYAN);
    para(-26, 26, YELLOW);
    para(0, core, NAVY);
    // A lighter stripe through the band.
    para(core * 0.18, core * 0.64, NAVY_2);
    para(core, 26, YELLOW);
    para(core + 40, 40, CYAN);
  }

  private coreWidth(): number {
    return this.width * 1.6 + this.slant * 2;
  }

  /** `k` from 0 (all to the left) to 1 (gone to the right); covers the screen around 0.5. */
  place(k: number): void {
    this.view.visible = k > 0 && k < 1;
    if (!this.view.visible) return;
    const s = this.slant;
    const core = this.coreWidth();
    const travel = this.width + core + 2 * s + 220;
    const offset = -s / 2 - (this.width * 0.6) / 2 + (k - 0.5) * travel;
    this.view.x = offset;
    this.badge.position.set(core / 2 - s / 2, this.height / 2);
    this.badge.rotation = (k - 0.5) * 1.4;
  }
}
