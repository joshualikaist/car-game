// Car roster: each entry gives the paint/glow colors, UI stat bars (1..5) and
// physics overrides applied on top of the base TUNE in car.js.
// nitroGain scales how fast drifting charges the nitro gauge (handled in main.js).

export const CARS = [
  {
    id: 'spectre-gt',
    name: 'SPECTRE GT',
    tagline: '균형 잡힌 올라운드 머신',
    color: 0xff2e63,
    glow: 0x00e5ff,
    stats: { speed: 3, accel: 3, grip: 3, nitro: 3 },
    tune: {},
    nitroGain: 1.0,
  },
  {
    id: 'azure-bolt',
    name: 'AZURE BOLT',
    tagline: '최고속 특화, 직선에서 강함',
    color: 0x0090ff,
    glow: 0x66ccff,
    stats: { speed: 5, accel: 2, grip: 2, nitro: 3 },
    tune: { accel: 30, maxSpeed: 97, boostMaxSpeed: 133, gripHigh: 8.0, maxYaw: 2.2 },
    nitroGain: 1.0,
  },
  {
    id: 'solar-flare',
    name: 'SOLAR FLARE',
    tagline: '폭발적인 가속과 강한 니트로',
    color: 0xff6a00,
    glow: 0xffb347,
    stats: { speed: 2, accel: 5, grip: 3, nitro: 4 },
    tune: { accel: 41, maxSpeed: 80, boostAccel: 34, boostMaxSpeed: 112, maxYaw: 2.5 },
    nitroGain: 1.2,
  },
  {
    id: 'violet-phantom',
    name: 'VIOLET PHANTOM',
    tagline: '드리프트로 니트로를 빠르게 충전',
    color: 0x8a5cff,
    glow: 0xc09aff,
    stats: { speed: 3, accel: 3, grip: 2, nitro: 5 },
    tune: { gripHigh: 8.4, gripDrift: 1.1, maxSpeed: 84 },
    nitroGain: 1.55,
  },
];

export function getCarById(id) {
  return CARS.find((c) => c.id === id) || CARS[0];
}
