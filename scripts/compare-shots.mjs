// Camera table shared by compare.mjs / perf-breakdown.mjs
// World coordinates: lobby x∈[-13.5,14] z∈[-14,12], gallery floor y=5.4 (see docs/PLAN.md).
export const SHOTS = {
  lobby_wide: { pos: [-3.1, 1.62, 11.0], target: [1.6, 4.3, -9.0], fov: 58 },
  lounge: { pos: [-9.6, 1.5, 0.3], target: [-11.6, 0.7, 4.6], fov: 55 },
  front_desk: { pos: [6.2, 1.65, 5.6], target: [11.5, 1.2, 1.2], fov: 52 },
  chandelier: { pos: [-3.5, 6.6, 4.2], target: [0, 8.4, -0.75], fov: 50 },
  wood_marble: { pos: [-6.7, 1.05, 3.7], target: [-8.0, 0.75, 2.2], fov: 50 },
  sofa_close: { pos: [-5.6, 1.15, 9.3], target: [-7.0, 0.6, 7.6], fov: 45 },
  gallery: { pos: [-10.8, 7.0, 9.5], target: [-8.5, 6.0, -4], fov: 60 },
  // new spaces (phase 2) — skipped automatically when the world has no such zone
  corridor: { pos: [-1.0, 7.0, -15.3], target: [-1.0, 6.8, -39], fov: 62, zone: 'corridor2f' },
  room_entry: { pos: [-0.55, 7.0, -18.9], target: [-5.2, 6.5, -16.9], fov: 62, zone: 'room201', open: 'corridor-201' },
  room_bed: { pos: [-9.4, 6.95, -18.1], target: [-6.9, 5.9, -15.2], fov: 68, zone: 'room201' },
  bathroom: { pos: [-2.75, 7.0, -15.5], target: [-4.6, 6.1, -15.6], fov: 80, zone: 'room201' },
  room_sea: { pos: [-6.2, 7.0, -17.8], target: [-10.4, 6.9, -16.6], fov: 68, zone: 'room201' },
  window_sea: { pos: [-9.1, 6.95, -16.6], target: [-30, 4.5, -19], fov: 62, zone: 'room201' },
  terrace_sea: { pos: [-17.0, 1.6, 6.5], target: [-80, -8, 22], fov: 62, zone: 'terrace' },
  aerial: { pos: [-95, 38, 55], target: [-4, 4, -12], fov: 48, zone: 'terrace' },
};
