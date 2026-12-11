// Canvas-drawn signage: emergency exit pictogram, floor directory, fire hydrant cabinet label,
// guest booklet cover, newspaper / pamphlet faces. Returned as textures (sRGB).
import * as THREE from 'three';

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
const MIN = '"Hiragino Mincho ProN","Yu Mincho","Times New Roman",serif';
const GOTH = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic",sans-serif';

/** Japanese emergency-exit sign (green field, white running figure and door, 非常口 / EXIT) */
export function exitSignTexture(arrow = 0) {
  const [c, g] = canvas(512, 192);
  g.fillStyle = '#0c8a43'; g.fillRect(0, 0, 512, 192);
  // door
  g.fillStyle = '#f4fff6'; g.fillRect(28, 26, 92, 140);
  g.fillStyle = '#0c8a43'; g.fillRect(40, 38, 68, 116);
  // running figure
  g.fillStyle = '#f4fff6';
  g.beginPath(); g.arc(160, 52, 14, 0, Math.PI * 2); g.fill();
  g.lineWidth = 14; g.lineCap = 'round'; g.strokeStyle = '#f4fff6';
  const L = (a, b2, c2, d) => { g.beginPath(); g.moveTo(a, b2); g.lineTo(c2, d); g.stroke(); };
  L(152, 74, 132, 112); L(132, 112, 104, 150); L(132, 112, 160, 128); L(160, 128, 170, 162); L(150, 80, 178, 96); L(150, 80, 122, 88);
  g.fillStyle = '#f4fff6';
  g.font = `700 64px ${GOTH}`; g.textBaseline = 'middle';
  g.fillText('非常口', 210, 74);
  g.font = `600 40px ${GOTH}`; g.fillText('EXIT', 214, 138);
  if (arrow) { g.beginPath(); const x = arrow > 0 ? 480 : 360; g.moveTo(x, 96); g.lineTo(x - 30 * arrow, 66); g.lineTo(x - 30 * arrow, 126); g.fill(); }
  return tex(c);
}

/** Brass floor directory plate */
export function directoryTexture(rows) {
  const [c, g] = canvas(512, 384);
  const grd = g.createLinearGradient(0, 0, 512, 384);
  grd.addColorStop(0, '#b88a45'); grd.addColorStop(0.5, '#d8b06a'); grd.addColorStop(1, '#a87a38');
  g.fillStyle = grd; g.fillRect(0, 0, 512, 384);
  g.strokeStyle = '#5a3c14'; g.lineWidth = 4; g.strokeRect(14, 14, 484, 356);
  g.fillStyle = '#2a1a08';
  g.font = `600 40px ${MIN}`; g.textAlign = 'center'; g.fillText('二 階', 256, 64);
  g.font = `400 20px ${MIN}`; g.fillText('SECOND FLOOR', 256, 96);
  g.textAlign = 'left';
  let y = 150;
  for (const [a, b2] of rows) { g.font = `500 30px ${MIN}`; g.fillText(a, 50, y); g.font = `400 22px ${MIN}`; g.fillText(b2, 250, y); y += 52; }
  return tex(c);
}

export function labelTexture(text, { w = 256, h = 96, bg = '#7a0c0c', fg = '#fff', font = GOTH, size = 54, sub = '' } = {}) {
  const [c, g] = canvas(w, h);
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `700 ${size}px ${font}`; g.fillText(text, w / 2, sub ? h * 0.4 : h / 2);
  if (sub) { g.font = `500 ${Math.round(size * 0.38)}px ${font}`; g.fillText(sub, w / 2, h * 0.8); }
  return tex(c);
}

/** Guest services booklet: leather cover with gilt crest */
export function bookletTexture() {
  const [c, g] = canvas(512, 720);
  g.fillStyle = '#3b1410'; g.fillRect(0, 0, 512, 720);
  g.strokeStyle = '#c9a25a'; g.lineWidth = 6; g.strokeRect(26, 26, 460, 668);
  g.lineWidth = 2; g.strokeRect(40, 40, 432, 640);
  g.fillStyle = '#d4af68'; g.textAlign = 'center';
  g.beginPath(); g.arc(256, 260, 70, 0, Math.PI * 2); g.lineWidth = 4; g.strokeStyle = '#d4af68'; g.stroke();
  g.font = `600 72px ${MIN}`; g.fillText('海', 256, 286);
  g.font = `600 34px ${MIN}`; g.fillText('GRAND HOTEL', 256, 420);
  g.font = `400 26px ${MIN}`; g.fillText('ご 案 内', 256, 470);
  g.font = `400 18px ${MIN}`; g.fillText('GUEST SERVICES', 256, 506);
  return tex(c);
}

/** Folded newspaper front page (generic masthead, columns of grey text) */
export function newspaperTexture(seed = 1) {
  const [c, g] = canvas(512, 720);
  g.fillStyle = '#ece6d6'; g.fillRect(0, 0, 512, 720);
  g.fillStyle = '#1a1a1a';
  g.font = `700 56px ${MIN}`; g.textAlign = 'center'; g.fillText('伊豆日報', 256, 70);
  g.fillRect(20, 92, 472, 3);
  g.font = `700 34px ${MIN}`; g.textAlign = 'right';
  g.fillText(seed % 2 ? '秋晴れの駿河湾' : '観光客 昨年上回る', 490, 150);
  g.textAlign = 'left';
  let r = seed * 9301;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  for (let col = 0; col < 6; col++) for (let y = 180; y < 700; y += 11) {
    const x = 470 - col * 78;
    g.fillStyle = `rgba(30,30,30,${0.45 + rnd() * 0.3})`;
    g.fillRect(x, y, 6 + rnd() * 2, 8);
    if (rnd() < 0.06) y += 14;
  }
  g.fillStyle = '#9a958a'; g.fillRect(24, 190, 190, 140);
  return tex(c);
}

/** Tourist pamphlet (sea & cape photo look) */
export function pamphletTexture(kind = 0) {
  const [c, g] = canvas(256, 512);
  const sky = g.createLinearGradient(0, 0, 0, 300);
  sky.addColorStop(0, '#6aa5d8'); sky.addColorStop(1, '#d9e6ef');
  g.fillStyle = sky; g.fillRect(0, 0, 256, 300);
  g.fillStyle = kind ? '#2d5c3a' : '#355f86'; g.fillRect(0, 230, 256, 120);
  g.fillStyle = '#1f3d2a'; g.beginPath(); g.moveTo(0, 240); g.quadraticCurveTo(90, 170, 170, 240); g.fill();
  g.fillStyle = '#f5efe2'; g.fillRect(0, 330, 256, 182);
  g.fillStyle = '#7a1a14'; g.font = `700 34px ${MIN}`; g.textAlign = 'center';
  g.fillText(kind ? '修善寺' : '西伊豆', 128, 390);
  g.fillStyle = '#333'; g.font = `400 18px ${MIN}`; g.fillText(kind ? '温泉と竹林の小径' : '夕陽と海岸の旅', 128, 430);
  return tex(c);
}
