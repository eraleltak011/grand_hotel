// Master dimensions of the lobby (metres). Origin: centre of atrium floor.
export const D = {
  xL: -13.5, xR: 14, zB: -14, zF: 12, // outer wall planes (interior face)
  vL: -8, vR: 8, vB: -9,              // atrium void edges (void runs to the front wall)
  G: 5.4,        // gallery floor level
  slabBot: 4.8,  // gallery slab soffit
  fasciaBot: 4.45,
  C: 12,         // ceiling panel level
  colW: 0.9,
  wallT: 0.5,
  // columns along side edges (z) and along back edge (x)
  sideColZ: [7, 2, -3.5, -9],
  backColX: [-2.67, 2.67],
  stair: { x0: 3.4, x1: 6.8, zStart: -0.5, n: 30, rise: 0.18, tread: 0.2833 },
  bays: [[12, 7], [7, 2], [2, -3.5], [-3.5, -9], [-9, -14]],
};
D.stair.zEnd = D.stair.zStart - D.stair.n * D.stair.tread;
