// Course definitions. Each track is a set of control points on the X-Z plane
// that get smoothed into a closed Catmull-Rom loop, plus a visual theme.
// Keep authoring simple: just lay down [x, z] points; track.js does the rest.

export const TRACKS = [
  {
    id: 'neon-city',
    name: 'Neon City',
    laps: 3,
    roadWidth: 16,
    theme: {
      skyTop: 0x0a0a2a,
      skyBottom: 0x2a1a4a,
      ground: 0x14142a,
      road: 0x1c1c24,
      curbA: 0xff2e63,
      curbB: 0xffffff,
      accent: 0x00e5ff, // neon guardrail / props
      fog: 0x120a28,
      fogNear: 120,
      fogFar: 900,
      sun: 0xff8fd4,
      sunDir: [-0.4, 0.7, 0.5],
      propType: 'city',
      // mood (visual-only, optional)
      exposure: 1.15,
      stars: 0.95,
      rim: 0x4a5cff,
      rimIntensity: 0.7,
      hemiColor: 0x3a4470,
      hemiIntensity: 0.8,
      sunIntensity: 1.2,
      bloom: { strength: 0.8, radius: 0.5, threshold: 0.68 },
      laneGlow: 0.55,
      curbGlow: 0.2,
      groundRough: 1.0,
    },
    // A fast city circuit with a long straight, a sweeper and a chicane.
    points: [
      [0, 0], [0, 160], [30, 300], [120, 380], [260, 380],
      [360, 300], [380, 180], [320, 90], [360, -20], [340, -160],
      [220, -240], [80, -220], [-40, -160], [-90, -40],
    ],
  },
  {
    id: 'coastline',
    name: 'Coast Drift',
    laps: 3,
    roadWidth: 18,
    theme: {
      skyTop: 0x0b3a63,
      skyBottom: 0x7ad0ff,
      ground: 0xdcc9a0,
      road: 0x2a2a30,
      curbA: 0xff3b3b,
      curbB: 0xffffff,
      accent: 0x00ffa6,
      fog: 0xbfe6ff,
      fogNear: 200,
      fogFar: 1400,
      sun: 0xfff2cc,
      sunDir: [0.5, 0.8, -0.3],
      propType: 'coast',
      // mood: bright golden-hour seaside — bloom stays subtle
      exposure: 1.25,
      stars: 0.0,
      rim: 0xffd9a0,
      rimIntensity: 0.5,
      hemiIntensity: 1.15,
      sunIntensity: 1.8,
      bloom: { strength: 0.45, radius: 0.4, threshold: 0.85 },
      laneGlow: 0.15,
      curbGlow: 0.1,
      groundRough: 1.0,
    },
    // Long flowing S-curves, wide and drift-friendly.
    points: [
      [0, 0], [80, 120], [220, 160], [340, 120], [420, 200],
      [400, 340], [280, 400], [140, 380], [40, 300], [-80, 320],
      [-200, 260], [-240, 120], [-180, -20], [-60, -60],
    ],
  },
  {
    id: 'mountain-pass',
    name: 'Mountain Pass',
    laps: 3,
    roadWidth: 14,
    theme: {
      skyTop: 0x1a1030,
      skyBottom: 0x4a2a5a,
      ground: 0x243024,
      road: 0x222228,
      curbA: 0xffd23b,
      curbB: 0x18181c,
      accent: 0xff6a00,
      fog: 0x2a1a3a,
      fogNear: 90,
      fogFar: 700,
      sun: 0xffd6a0,
      sunDir: [-0.6, 0.6, -0.4],
      propType: 'mountain',
      // mood: cold dusk with warm sodium accents
      exposure: 1.05,
      stars: 0.75,
      rim: 0xff9a60,
      rimIntensity: 0.6,
      hemiColor: 0x453a66,
      hemiIntensity: 0.7,
      sunIntensity: 1.35,
      bloom: { strength: 0.7, radius: 0.45, threshold: 0.7 },
      laneGlow: 0.45,
      curbGlow: 0.25,
      groundRough: 0.95,
    },
    // Tight technical layout with hairpins.
    points: [
      [0, 0], [10, 120], [90, 200], [70, 300], [-40, 340],
      [-140, 300], [-160, 190], [-90, 130], [-60, 40], [-150, -30],
      [-180, -150], [-90, -220], [40, -210], [110, -120], [80, -40],
    ],
  },
];

export function getTrackById(id) {
  return TRACKS.find((t) => t.id === id) || TRACKS[0];
}
