// Master layout of the whole hotel: the single source of truth for coordinates, levels, zones,
// connections (portals) and reserved future areas. Plans/sections in docs/plan are generated from it.
//
// World axes (metres, right-handed, +y up)
//   -x = WEST  : the sea (Suruga Bay, Izu west coast); afternoon sun comes from here
//   +x = EAST  : the hillside / approach road
//   +z = SOUTH : main entrance & porte-cochère
//   -z = NORTH : guest wing
// Origin: lobby ground-floor finished level, centre line of the main entrance.

export const LEVEL = {
  B1: -4.5,  // future: grand bath cut into the sea-side slope
  '1F': 0.0,
  '2F': 5.4, // lobby gallery level; the guest wing's 2F is level with it
  '3F': 9.0,
  '4F': 12.6,
  roof: 16.2,
};
export const WING_FLOOR_TO_FLOOR = 3.6;
export const ROOM_CEILING = 2.7;      // guest room clear height
export const CORRIDOR_CEILING = 2.55; // under the services bulkhead
export const WALL = { exterior: 0.3, party: 0.15, lobby: 0.5 };
export const SEA_LEVEL = -38.0;       // the grounds sit on a 38 m bluff above the bay

// Structural grid of the guest wing: room module 3.9 m clear + 0.15 m party wall.
export const WING = {
  x0: -10.7, x1: 8.8,          // outside faces
  corridor: { x0: -2.2, x1: 0.2 },
  westRooms: { x0: -10.4, x1: -2.35 }, // ocean view
  eastRooms: { x0: 0.35, x1: 8.5 },    // hillside view / suite / back-of-house
  z0: -14.5,                   // back face of the lobby wall
  z1: -40.0,                   // north end window of the built corridor
  module: 4.05,
};

const box = (x0, x1, y0, y1, z0, z1) => ({ x0, x1, y0, y1, z0, z1 });

// status: 'built' (implemented zone) | 'reserved' (area and connection points kept free for later)
export const ZONES = [
  // ---------------------------------------------------------------- 1F
  { id: 'lobby', name: '大ロビー', floor: '1F', status: 'built', bounds: box(-13.5, 14, 0, 12, -14.5, 12) },
  { id: 'entrance', name: '正面玄関・車寄せ', floor: '1F', status: 'reserved', bounds: box(-7, 7, 0, 5, 12.5, 22) },
  { id: 'front', name: 'フロント', floor: '1F', status: 'built', parent: 'lobby', bounds: box(8, 14, 0, 4.8, -3, 7) },
  { id: 'lounge', name: 'ラウンジ', floor: '1F', status: 'built', parent: 'lobby', bounds: box(-13.5, -8, 0, 4.8, -14, 12) },
  { id: 'dining', name: 'メインダイニング', floor: '1F', status: 'reserved', bounds: box(-10.7, -2.35, 0, 4.8, -40, -14.5) },
  { id: 'kitchen', name: '厨房', floor: '1F', status: 'reserved', bounds: box(0.35, 8.8, 0, 4.8, -40, -20) },
  { id: 'elevator1f', name: 'エレベーターホール', floor: '1F', status: 'reserved', bounds: box(8.8, 14, 0, 4.8, -20, -14.5) },
  { id: 'terrace', name: '海側テラス', floor: '1F', status: 'built', outdoor: true, bounds: box(-22, -13.5, -0.45, 4, -14, 12) },
  { id: 'bar', name: 'バー', floor: '1F', status: 'reserved', bounds: box(14.5, 24, 0, 4.8, -14, -2) },
  { id: 'banquet', name: '宴会場', floor: '1F', status: 'reserved', bounds: box(14.5, 32, 0, 6, -40, -14.5) },
  // ---------------------------------------------------------------- 2F
  { id: 'gallery', name: 'ロビー回廊', floor: '2F', status: 'built', parent: 'lobby', bounds: box(-13.5, 14, 5.4, 12, -14, 12) },
  { id: 'corridor2f', name: '客室廊下（2階）', floor: '2F', status: 'built', bounds: box(-2.2, 0.2, 5.4, 5.4 + CORRIDOR_CEILING, -40, -14.5) },
  { id: 'room201', name: '201 オーシャンビューツイン', floor: '2F', status: 'built', bounds: box(-10.4, -2.35, 5.4, 5.4 + ROOM_CEILING, -18.55, -14.65) },
  ...[203, 205, 207, 209, 211].map((n, i) => ({
    id: 'room' + n, name: n + ' オーシャンビューツイン', floor: '2F', status: 'reserved',
    bounds: box(-10.4, -2.35, 5.4, 5.4 + ROOM_CEILING, -18.55 - (i + 1) * WING.module, -14.65 - (i + 1) * WING.module),
  })),
  { id: 'backyard2f', name: 'バックヤード（リネン・パントリー）', floor: '2F', status: 'reserved', bounds: box(0.35, 8.5, 5.4, 8.1, -20.0, -14.65) },
  { id: 'suite2f', name: 'スイート', floor: '2F', status: 'reserved', bounds: box(0.35, 8.5, 5.4, 8.1, -32.2, -20.15) },
  { id: 'elevator2f', name: 'エレベーターホール（2階）', floor: '2F', status: 'reserved', bounds: box(8.8, 14, 5.4, 8.1, -20, -14.5) },
  // ---------------------------------------------------------------- future
  { id: 'washitsu3f', name: '和室フロア', floor: '3F', status: 'reserved', bounds: box(-10.7, 8.8, 9.0, 12.6, -40, -14.5) },
  { id: 'rooms4f', name: '上層客室フロア', floor: '4F', status: 'reserved', bounds: box(-10.7, 8.8, 12.6, 16.2, -40, -14.5) },
  { id: 'bath', name: '大浴場（海側斜面）', floor: 'B1', status: 'reserved', bounds: box(-30, -14, -4.5, 0, -40, -14.5) },
];

// Portals: openings between zones. rect = { axis, at, u0, u1, y0, y1 } on the plane axis=at,
// spanning u0..u1 along the other horizontal axis. door: true -> an openable door leaf.
export const PORTALS = [
  { id: 'gallery-corridor', a: 'lobby', b: 'corridor2f', rect: { axis: 'z', at: -14.25, u0: -2.2, u1: 0.2, y0: 5.4, y1: 7.95 }, arch: true },
  { id: 'corridor-201', a: 'corridor2f', b: 'room201', rect: { axis: 'x', at: -2.275, u0: -17.7, u1: -16.8, y0: 5.4, y1: 7.5 }, door: { number: '201', hinge: 'u1', swing: 'b' } },
  { id: 'lobby-terrace', a: 'lobby', b: 'terrace', rect: { axis: 'x', at: -13.5, u0: -1.0, u1: 1.0, y0: 0, y1: 3.2 }, reserved: true },
  // reserved connection points (kept clear in the built geometry)
  { id: 'lobby-dining-1', a: 'lobby', b: 'dining', rect: { axis: 'z', at: -14.25, u0: -6.6, u1: -4.6, y0: 0, y1: 3.0 }, reserved: true },
  { id: 'lobby-dining-2', a: 'lobby', b: 'dining', rect: { axis: 'z', at: -14.25, u0: -1.0, u1: 1.0, y0: 0, y1: 3.0 }, reserved: true },
  { id: 'lobby-elevator', a: 'lobby', b: 'elevator1f', rect: { axis: 'z', at: -14.25, u0: 9.6, u1: 11.2, y0: 0, y1: 2.6 }, reserved: true },
  { id: 'lobby-entrance', a: 'lobby', b: 'entrance', rect: { axis: 'z', at: 12.25, u0: -1.2, u1: 1.2, y0: 0, y1: 3.2 }, reserved: true },
  // east side: 202 linen/pantry (staff), 204 suite, 206 emergency stair
  ...[['202', 'backyard2f'], ['204', 'suite2f'], ['206', 'stair-n']].map(([n, b], i) => ({
    id: 'corridor-' + n, a: 'corridor2f', b, reserved: true,
    rect: { axis: 'x', at: 0.275, u0: -17.7 - i * 2 * WING.module, u1: -16.8 - i * 2 * WING.module, y0: 5.4, y1: 7.5 },
  })),
  ...[203, 205, 207, 209, 211].map((n, i) => ({
    id: 'corridor-' + n, a: 'corridor2f', b: 'room' + n, reserved: true,
    rect: { axis: 'x', at: -2.275, u0: -17.7 - (i + 1) * WING.module, u1: -16.8 - (i + 1) * WING.module, y0: 5.4, y1: 7.5 },
  })),
  { id: 'corridor-north', a: 'corridor2f', b: 'future-wing', rect: { axis: 'z', at: -40, u0: -2.2, u1: 0.2, y0: 5.4, y1: 7.95 }, reserved: true },
];

// The outdoor world shared by every window (see exterior.js): landmarks in world coordinates.
export const SITE = {
  bluffEdgeX: -58,        // grounds end, slope to the shore begins
  shoreX: -150,           // average shoreline west of the hotel
  capeNorth: { x: -2600, z: -5200, h: 260 },  // distant headland across the bay
  capeSouth: { x: -5200, z: 3800, h: 140 },   // low promontory on the southern horizon
  islet: { x: -1300, z: -900, h: 18 },
};

export function zoneById(id) { return ZONES.find((z) => z.id === id); }
