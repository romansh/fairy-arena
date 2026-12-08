// The cover variants: which scene (lib/scenes-page.js) each one is and where the title goes in
// each format. title.x / title.y: centre of the lettering as a share of the cover; title.width:
// its width as a share of the cover width. haze: strength of the haze behind the lettering.
// flip: mirror the frame left to right. The titles stay out of the top-left corner: CrazyGames puts
// its "New" / "Hot" label there (see LABEL_ZONE in lib/compose.mjs).
export const ARENA_SEED = 20261206; // fixes where the arena puts its balloon trees (see lib/page-init.mjs)

// The look of the covers. The first set was shot in the game's own pastel daylight with the
// cloud's smiling face up front, and read as a game for small children. So:
//   mood 'dusk'       the room's light is dimmed to deep violet: the balloons, the shots and the
//                     cloud's eyes glow in it, and the cloud itself turns into a storm cloud;
//   look              the characters are taken from the same frame in the game's own light and
//                     set apart from the room with a glow, the shots are added back as light
//                     (see setSubjectsApart in lib/compose.mjs);
//   cloudFace 'eyes'  the cloud keeps its eyes and loses the smile and the blush.
// Nothing is painted in: every pixel comes from the game's renderer.
export const NIGHT_LOOK = Object.freeze({
  grade: { saturation: 1.26, brightness: 1.0, contrast: 1.1 },
  figures: 'day',
  effects: { gain: 1.0, glow: 0.9, radius: 0.008 },
  room: { blur: 1.2, darken: 1.0, brightness: 1.0, saturation: 1.0 },
  glow: { radius: 0.014, strength: 0.8 },
  vignette: 0.4,
  darkHaze: true, // the haze under the lettering darkens the balloons behind it
});
const NIGHT = Object.freeze({ mood: 'dusk', look: NIGHT_LOOK, cloudFace: 'eyes' });

export const VARIANTS = [
  {
    id: 'A-cloud',
    scene: 'cloud',
    seed: 7,
    ...NIGHT,
    layout: {
      landscape: { title: { x: 0.23, y: 0.39, width: 0.4 }, haze: 0.62 },
      portrait: { title: { x: 0.5, y: 0.215, width: 0.76 }, haze: 0.62 },
      square: { title: { x: 0.7, y: 0.185, width: 0.56 }, haze: 0.62 },
    },
  },
  {
    id: 'B-hero',
    scene: 'hero',
    seed: 11,
    ...NIGHT,
    layout: {
      landscape: { flip: true, title: { x: 0.75, y: 0.22, width: 0.42 }, haze: 0.62 },
      portrait: { flip: true, title: { x: 0.5, y: 0.215, width: 0.76 }, haze: 0.62 },
      square: { flip: true, title: { x: 0.7, y: 0.185, width: 0.56 }, haze: 0.62 },
    },
  },
  {
    id: 'C-versus',
    scene: 'versus',
    seed: 13,
    ...NIGHT,
    layout: {
      landscape: { title: { x: 0.5, y: 0.19, width: 0.36 }, haze: 0.62 },
      portrait: { title: { x: 0.5, y: 0.215, width: 0.76 }, haze: 0.62 },
      square: { title: { x: 0.5, y: 0.28, width: 0.56 }, haze: 0.62 },
    },
  },
  {
    id: 'D-chase',
    scene: 'chase',
    seed: 17,
    ...NIGHT,
    layout: {
      landscape: { title: { x: 0.735, y: 0.225, width: 0.42 }, haze: 0.62 },
      portrait: { title: { x: 0.5, y: 0.215, width: 0.76 }, haze: 0.62 },
      square: { title: { x: 0.7, y: 0.185, width: 0.56 }, haze: 0.62 },
    },
  },
];

// The first set: the same scenes in the game's own daylight, the cloud's whole face, no cut-out.
// Not rendered by default; by id it still is: node scripts/covers/render.mjs --only=A-cloud-day
export const FIRST_SET = [
  {
    id: 'A-cloud-day',
    scene: 'cloud',
    seed: 7,
    layout: {
      landscape: { title: { x: 0.23, y: 0.39, width: 0.4 }, haze: 0.4 },
      portrait: { title: { x: 0.5, y: 0.215, width: 0.76 }, haze: 0.34 },
      square: { title: { x: 0.7, y: 0.185, width: 0.56 }, haze: 0.34 },
    },
  },
  {
    id: 'B-hero-day',
    scene: 'hero',
    seed: 11,
    layout: {
      landscape: { flip: true, title: { x: 0.75, y: 0.22, width: 0.42 }, haze: 0.36 },
      portrait: { flip: true, title: { x: 0.5, y: 0.215, width: 0.76 }, haze: 0.34 },
      square: { flip: true, title: { x: 0.7, y: 0.185, width: 0.56 }, haze: 0.34 },
    },
  },
  {
    id: 'C-versus-day',
    scene: 'versus',
    seed: 13,
    layout: {
      landscape: { title: { x: 0.5, y: 0.19, width: 0.36 }, haze: 0.36 },
      portrait: { title: { x: 0.5, y: 0.215, width: 0.76 }, haze: 0.34 },
      square: { title: { x: 0.5, y: 0.28, width: 0.56 }, haze: 0.34 },
    },
  },
  {
    id: 'D-chase-day',
    scene: 'chase',
    seed: 17,
    layout: {
      landscape: { title: { x: 0.735, y: 0.225, width: 0.42 }, haze: 0.36 },
      portrait: { title: { x: 0.5, y: 0.215, width: 0.76 }, haze: 0.34 },
      square: { title: { x: 0.7, y: 0.185, width: 0.56 }, haze: 0.34 },
    },
  },
];
