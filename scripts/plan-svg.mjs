// Generates simple floor plans and a section from src/world/layout.js (the single source of truth).
// usage: node scripts/plan-svg.mjs  -> docs/plan/plan_1F.svg, plan_2F.svg, section_ns.svg
import fs from 'node:fs';
import { ZONES, PORTALS, LEVEL, WING, SITE } from '../src/world/layout.js';

fs.mkdirSync('docs/plan', { recursive: true });
const S = 14; // px per metre
const C = { built: '#d9c49a', reserved: '#e8e8e8', outdoor: '#cfe3c8', stroke: '#5a4630', portal: '#b0322a', res: '#888' };

function plan(floor, extra = []) {
  const zs = ZONES.filter((z) => z.floor === floor && !z.parent);
  const kids = ZONES.filter((z) => z.floor === floor && z.parent);
  const all = [...zs, ...kids];
  const x0 = Math.min(...all.map((z) => z.bounds.x0)) - 4, x1 = Math.max(...all.map((z) => z.bounds.x1)) + 4;
  const z0 = Math.min(...all.map((z) => z.bounds.z0)) - 4, z1 = Math.max(...all.map((z) => z.bounds.z1)) + 6;
  const W = (x1 - x0) * S, H = (z1 - z0) * S;
  const X = (x) => ((x - x0) * S).toFixed(1), Z = (z) => ((z - z0) * S).toFixed(1);
  const el = [];
  el.push(`<rect width="${W}" height="${H}" fill="#fbf8f2"/>`);
  for (const z of zs) {
    const b = z.bounds;
    const fill = z.outdoor ? C.outdoor : z.status === 'built' ? C.built : C.reserved;
    el.push(`<rect x="${X(b.x0)}" y="${Z(b.z0)}" width="${(b.x1 - b.x0) * S}" height="${(b.z1 - b.z0) * S}" fill="${fill}" stroke="${C.stroke}" stroke-width="${z.status === 'built' ? 2 : 1}" ${z.status === 'reserved' ? 'stroke-dasharray="6 4"' : ''}/>`);
    const narrow = b.x1 - b.x0 < 9;
    const label = narrow ? z.id : z.name;
    const cx = X((b.x0 + b.x1) / 2), cz = Z((b.z0 + b.z1) / 2);
    const rot = b.x1 - b.x0 < 3 ? ` transform="rotate(-90 ${cx} ${cz})"` : '';
    el.push(`<text x="${cx}" y="${cz}" font-size="10" text-anchor="middle" fill="#3a2a18"${rot}>${label}</text>`);
    if (!narrow) el.push(`<text x="${cx}" y="${+cz + 13}" font-size="9" text-anchor="middle" fill="#7a6a58">${z.id} · ${z.status}</text>`);
  }
  for (const z of kids) {
    const b = z.bounds;
    el.push(`<rect x="${X(b.x0)}" y="${Z(b.z0)}" width="${(b.x1 - b.x0) * S}" height="${(b.z1 - b.z0) * S}" fill="none" stroke="#9a7a50" stroke-dasharray="2 3"/>`);
    el.push(`<text x="${X(b.x0) * 1 + 4}" y="${+Z(b.z0) + 12}" font-size="10" fill="#6a4a20">${z.name}</text>`);
  }
  const lv = LEVEL[floor];
  for (const p of PORTALS) {
    const r = p.rect;
    if (r.y0 < lv - 0.1 || r.y0 > lv + 3.5) continue;
    const col = p.reserved ? C.res : C.portal;
    const [ax, az, bx, bz] = r.axis === 'x' ? [r.at, r.u0, r.at, r.u1] : [r.u0, r.at, r.u1, r.at];
    el.push(`<line x1="${X(ax)}" y1="${Z(az)}" x2="${X(bx)}" y2="${Z(bz)}" stroke="${col}" stroke-width="${p.reserved ? 3 : 5}"/>`);
    if (!p.reserved) el.push(`<text x="${+X((ax + bx) / 2) + 6}" y="${+Z((az + bz) / 2) - 4}" font-size="9" fill="${col}">${p.id}${p.door ? ' (door)' : ''}</text>`);
  }
  el.push(...extra.map((f) => f(X, Z)));
  // north arrow & sea
  el.push(`<text x="12" y="20" font-size="12" fill="#333">↑ N（-z）　← 海（-x）</text>`);
  el.push(`<text x="12" y="${H - 10}" font-size="10" fill="#555">${floor}  FL ${lv} m　scale: ${S}px = 1m　実線=実装済 / 破線=予約</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Hiragino Sans, sans-serif">${el.join('\n')}</svg>`;
}

// room 201 furniture overlay on the 2F plan
const room201 = [
  (X, Z) => `<rect x="${X(-7.0)}" y="${Z(-16.71)}" width="${1.0 * S}" height="${2.0 * S}" fill="#fff" stroke="#777"/>`,
  (X, Z) => `<rect x="${X(-8.6)}" y="${Z(-16.71)}" width="${1.0 * S}" height="${2.0 * S}" fill="#fff" stroke="#777"/>`,
  (X, Z) => `<rect x="${X(-7.575)}" y="${Z(-18.55)}" width="${1.35 * S}" height="${0.55 * S}" fill="#c8a070" stroke="#777"/>`,
  (X, Z) => `<circle cx="${X(-9.72)}" cy="${Z(-16.75)}" r="${0.42 * S}" fill="#c8a070" stroke="#777"/>`,
  (X, Z) => `<rect x="${X(-4.95)}" y="${Z(-16.65)}" width="${0.76 * S}" height="${1.55 * S}" fill="#eef" stroke="#777"/>`,
  (X, Z) => `<line x1="${X(-5.05)}" y1="${Z(-16.75)}" x2="${X(-5.05)}" y2="${Z(-14.65)}" stroke="#5a4630" stroke-width="3"/>`,
  (X, Z) => `<line x1="${X(-5.05)}" y1="${Z(-16.7)}" x2="${X(-2.35)}" y2="${Z(-16.7)}" stroke="#5a4630" stroke-width="3"/>`,
];

fs.writeFileSync('docs/plan/plan_1F.svg', plan('1F'));
fs.writeFileSync('docs/plan/plan_2F.svg', plan('2F', room201));

// North-south section through the corridor (x = -1) with levels, the lobby volume and the bluff
{
  const z0 = -45, z1 = 25, y0 = -8, y1 = 20, s = 12;
  const W = (z1 - z0) * s, H = (y1 - y0) * s;
  const Z = (z) => ((z1 - z) * s).toFixed(1), Y = (y) => ((y1 - y) * s).toFixed(1);
  const el = [`<rect width="${W}" height="${H}" fill="#fbf8f2"/>`];
  el.push(`<rect x="${Z(12)}" y="${Y(12)}" width="${26.5 * s}" height="${12 * s}" fill="${C.built}" stroke="${C.stroke}"/>`);
  el.push(`<text x="${Z(0)}" y="${Y(3)}" font-size="11">大ロビー（吹抜 12m）</text>`);
  el.push(`<rect x="${Z(-14.5)}" y="${Y(LEVEL.roof)}" width="${25.5 * s}" height="${LEVEL.roof * s}" fill="${C.reserved}" stroke="${C.stroke}" stroke-dasharray="6 4"/>`);
  for (const [k, v] of Object.entries(LEVEL)) {
    el.push(`<line x1="0" y1="${Y(v)}" x2="${W}" y2="${Y(v)}" stroke="#bbb" stroke-dasharray="3 3"/>`);
    el.push(`<text x="4" y="${+Y(v) - 3}" font-size="10" fill="#555">${k} ${v}m</text>`);
  }
  el.push(`<rect x="${Z(-14.5)}" y="${Y(LEVEL['2F'] + 2.55)}" width="${25.5 * s}" height="${2.55 * s}" fill="${C.built}" stroke="${C.stroke}" stroke-width="2"/>`);
  el.push(`<text x="${Z(-25)}" y="${Y(6.4)}" font-size="11">2F 客室廊下（実装済 CH 2.55）</text>`);
  el.push(`<line x1="${Z(-14.25)}" y1="${Y(5.4)}" x2="${Z(-14.25)}" y2="${Y(7.95)}" stroke="${C.portal}" stroke-width="5"/>`);
  el.push(`<text x="${Z(-14.25) * 1 + 4}" y="${Y(8.3)}" font-size="9" fill="${C.portal}">アーチ portal</text>`);
  el.push(`<text x="${Z(-30)}" y="${Y(10.8)}" font-size="10" fill="#777">3F 和室フロア（予約）</text>`);
  el.push(`<text x="${Z(-30)}" y="${Y(14.4)}" font-size="10" fill="#777">4F 上層客室（予約）</text>`);
  el.push(`<text x="${Z(-30)}" y="${Y(2.4)}" font-size="10" fill="#777">1F ダイニング/厨房（予約）</text>`);
  el.push(`<text x="8" y="${H - 8}" font-size="10" fill="#555">南北断面 x = -1（廊下中心）　S ← → N　崖上 GL ≈ -0.3 m、海面 ${-38} m（図外）</text>`);
  fs.writeFileSync('docs/plan/section_ns.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Hiragino Sans, sans-serif">${el.join('\n')}</svg>`);
}
// Site section west-east: sea, shore, bluff, grounds, hotel
{
  const x0 = -420, x1 = 40, y0 = -45, y1 = 25, s = 2.2;
  const W = (x1 - x0) * s, H = (y1 - y0) * s * 3;
  const X = (x) => ((x - x0) * s).toFixed(1), Y = (y) => ((y1 - y) * s * 3).toFixed(1);
  const el = [`<rect width="${W}" height="${H}" fill="#eef4f8"/>`];
  el.push(`<rect x="0" y="${Y(-38)}" width="${X(SITE.shoreX)}" height="${H}" fill="#6f93ad"/>`);
  const prof = [[x0, -44], [SITE.shoreX - 20, -40], [SITE.shoreX, -38], [SITE.shoreX + 30, -30], [SITE.bluffEdgeX - 20, -10], [SITE.bluffEdgeX, -0.8], [-20, -0.3], [x1, -0.3], [x1, -45], [x0, -45]];
  el.push(`<polygon points="${prof.map(([x, y]) => X(x) + ',' + Y(y)).join(' ')}" fill="#8c9a6a" stroke="#4f5a3a"/>`);
  el.push(`<rect x="${X(-13.5)}" y="${Y(12)}" width="${27.5 * s}" height="${12 * s * 3}" fill="${C.built}" stroke="${C.stroke}"/>`);
  el.push(`<text x="${X(-12)}" y="${Y(13)}" font-size="10">ホテル</text>`);
  el.push(`<text x="${X(SITE.bluffEdgeX - 40)}" y="${Y(4)}" font-size="10">崖縁 x=${SITE.bluffEdgeX}</text>`);
  el.push(`<text x="${X(SITE.shoreX - 60)}" y="${Y(-30)}" font-size="10" fill="#fff">駿河湾（海面 -38m）</text>`);
  el.push(`<text x="8" y="16" font-size="10" fill="#333">敷地東西断面（縦3倍誇張）　W ← 海 · 汀線 x=${SITE.shoreX} · 斜面 · 崖上の庭 · ホテル → E</text>`);
  fs.writeFileSync('docs/plan/section_site_we.svg', `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Hiragino Sans, sans-serif">${el.join('\n')}</svg>`);
}
console.log('wrote docs/plan/*.svg', WING.module);
