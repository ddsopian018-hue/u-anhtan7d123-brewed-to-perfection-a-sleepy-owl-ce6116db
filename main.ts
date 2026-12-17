import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/* Sleepy owl barista — deterministic raster, rendered 2x and box-downsampled. */
const W = 1024, S = 2, N = W * S;
const px = new Uint8ClampedArray(N * N * 4);
type C = [number, number, number, number];
const rgb = (h: string, a = 255): C => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), a];
function blend(x: number, y: number, c: C) {
  if (x < 0 || y < 0 || x >= N || y >= N) return;
  const i = (y * N + x) * 4, a = c[3] / 255;
  px[i] = c[0] * a + px[i] * (1 - a); px[i + 1] = c[1] * a + px[i + 1] * (1 - a);
  px[i + 2] = c[2] * a + px[i + 2] * (1 - a); px[i + 3] = 255;
}
function box(x0: number, y0: number, x1: number, y1: number, fn: (x: number, y: number) => void) {
  const a = Math.max(0, Math.floor(x0 * S)), b = Math.max(0, Math.floor(y0 * S));
  const c = Math.min(N - 1, Math.ceil(x1 * S)), d = Math.min(N - 1, Math.ceil(y1 * S));
  for (let y = b; y <= d; y++) for (let x = a; x <= c; x++) fn(x / S, y / S);
}
const rect = (x: number, y: number, w: number, h: number, c: C) =>
  box(x, y, x + w, y + h, (X, Y) => { if (X >= x && X < x + w && Y >= y && Y < y + h) blend(X * S, Y * S, c); });
function ell(cx: number, cy: number, rx: number, ry: number, c: C, rot = 0) {
  const r = Math.max(rx, ry), co = Math.cos(rot), si = Math.sin(rot);
  box(cx - r, cy - r, cx + r, cy + r, (X, Y) => {
    const dx = X - cx, dy = Y - cy, u = (dx * co + dy * si) / rx, v = (-dx * si + dy * co) / ry;
    if (u * u + v * v <= 1) blend(X * S, Y * S, c);
  });
}
const circ = (x: number, y: number, r: number, c: C) => ell(x, y, r, r, c);
function rrect(x: number, y: number, w: number, h: number, r: number, c: C) {
  box(x, y, x + w, y + h, (X, Y) => {
    const qx = Math.max(x + r - X, 0, X - (x + w - r)), qy = Math.max(y + r - Y, 0, Y - (y + h - r));
    if (qx * qx + qy * qy <= r * r && X >= x && X <= x + w && Y >= y && Y <= y + h) blend(X * S, Y * S, c);
  });
}
function poly(pts: [number, number][], c: C) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  box(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (X, Y) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > Y) !== (yj > Y) && X < ((xj - xi) * (Y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) blend(X * S, Y * S, c);
  });
}
function seg(x1: number, y1: number, x2: number, y2: number, w: number, c: C) {
  const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy || 1;
  box(Math.min(x1, x2) - w, Math.min(y1, y2) - w, Math.max(x1, x2) + w, Math.max(y1, y2) + w, (X, Y) => {
    let t = ((X - x1) * dx + (Y - y1) * dy) / L; t = Math.max(0, Math.min(1, t));
    const ex = X - (x1 + t * dx), ey = Y - (y1 + t * dy);
    if (ex * ex + ey * ey <= (w / 2) * (w / 2)) blend(X * S, Y * S, c);
  });
}
function curve(p: [number, number][], w: number, c: C, taper = 0) {
  for (let i = 0; i <= 90; i++) {
    const t = i / 90, u = 1 - t;
    const x = u*u*u*p[0][0] + 3*u*u*t*p[1][0] + 3*u*t*t*p[2][0] + t*t*t*p[3][0];
    const y = u*u*u*p[0][1] + 3*u*u*t*p[1][1] + 3*u*t*t*p[2][1] + t*t*t*p[3][1];
    circ(x, y, Math.max(1.2, (w / 2) * (1 - taper * t)), c);
  }
}
function arc(cx: number, cy: number, r: number, a0: number, a1: number, w: number, c: C, ryScale = 1) {
  const steps = 70; let prev: [number, number] | null = null;
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (a1 - a0) * i / steps;
    const pt: [number, number] = [cx + r * Math.cos(a), cy + r * ryScale * Math.sin(a)];
    if (prev) seg(prev[0], prev[1], pt[0], pt[1], w, c);
    prev = pt;
  }
}
let seed = 1234567;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

/* ---------- background: warm morning cafe ---------- */
for (let y = 0; y < N; y++) {
  const t = y / N;
  const c: C = [255 - 38 * t, 238 - 62 * t, 205 - 78 * t, 255];
  for (let x = 0; x < N; x++) { const i = (y * N + x) * 4; px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255; }
}
// sun window, left
rrect(48, 70, 250, 330, 120, rgb("#fff3cf"));
rrect(66, 88, 214, 294, 104, rgb("#ffe3a3"));
circ(150, 190, 52, rgb("#ffcf6e")); circ(150, 190, 40, rgb("#ffd98c"));
seg(173, 92, 173, 382, 10, rgb("#b97a4e")); seg(70, 250, 276, 250, 10, rgb("#b97a4e"));
ell(110, 330, 62, 26, rgb("#f7b267", 170)); ell(225, 345, 58, 24, rgb("#f7b267", 150));
// shelf with jars, right
rect(742, 168, 238, 14, rgb("#9a5f3c")); rect(742, 300, 238, 14, rgb("#9a5f3c"));
for (const [x, col] of [[770, "#e2725b"], [828, "#5f8d7a"], [886, "#e9b44c"]] as const) {
  rrect(x, 104, 44, 64, 10, rgb(col)); rect(x + 4, 92, 36, 14, rgb("#7a4a2b"));
  ell(x + 22, 140, 13, 17, rgb("#fff6e3", 200));
}
for (const [x, col] of [[762, "#fff6e3"], [822, "#f4a261"], [882, "#fff6e3"]] as const) {
  rrect(x, 252, 46, 48, 9, rgb(col)); arc(x + 50, 276, 15, -1.2, 1.2, 7, rgb(col));
}
// hanging lamps
for (const x of [430, 640]) {
  seg(x, 0, x, 74, 6, rgb("#6b4226"));
  poly([[x - 52, 128], [x + 52, 128], [x + 26, 72], [x - 26, 72]], rgb("#e2725b"));
  circ(x, 140, 17, rgb("#ffd98c")); ell(x, 150, 66, 30, rgb("#ffd98c", 70));
}
// bunting
curve([[0, 26], [300, 96], [700, 96], [1024, 20]], 4, rgb("#8a5a3b"));
const bunt = ["#e2725b", "#e9b44c", "#5f8d7a", "#f4a261", "#d96c85"];
for (let i = 0; i < 11; i++) {
  const x = 40 + i * 92, y = 38 + 52 * Math.sin(Math.PI * (x / 1024));
  poly([[x - 26, y], [x + 26, y - 4], [x, y + 52]], rgb(bunt[i % 5]));
}
// menu board
rrect(790, 356, 196, 128, 14, rgb("#4a3a32")); rrect(802, 368, 172, 104, 10, rgb("#5b4a3f"));
for (let i = 0; i < 4; i++) seg(824, 392 + i * 24, 824 + 90 + (i % 2) * 34, 392 + i * 24, 7, rgb("#f7e8c9", 220));
circ(936, 388, 13, rgb("#e9b44c"));

/* ---------- counter ---------- */
rect(0, 884, 1024, 140, rgb("#8a5a3b"));
rect(0, 884, 1024, 20, rgb("#a9714b"));
for (let i = 0; i < 6; i++) seg(0, 922 + i * 20, 1024, 918 + i * 20, 3, rgb("#77492c", 160));
for (let i = 0; i < 40; i++) ell(rnd() * 1024, 912 + rnd() * 100, 26 + rnd() * 40, 3, rgb("#9c6a44", 90));

/* ---------- owl ---------- */
ell(368, 892, 230, 26, rgb("#5e3a22", 90)); // contact shadow
// ruffled ear tufts (behind head)
poly([[228, 300], [196, 196], [252, 248], [238, 168], [300, 240], [318, 300]], rgb("#7a4a2b"));
poly([[500, 296], [548, 206], [492, 250], [512, 164], [446, 238], [424, 300]], rgb("#7a4a2b"));
// stray ruffled feathers on top
for (const [x, y, a] of [[330, 196, -0.5], [372, 182, 0.1], [414, 194, 0.6]] as const)
  curve([[x, y + 26], [x + 26 * Math.sin(a), y - 18], [x + 58 * Math.sin(a), y - 26], [x + 74 * Math.sin(a), y + 4]], 15, rgb("#8a5a34"));
// body
ell(368, 540, 205, 330, rgb("#96613a"));
ell(368, 540, 205, 330, rgb("#000000", 0));
ell(300, 470, 120, 240, rgb("#a9714b", 120)); // light side
// feather speckles on body sides
for (let i = 0; i < 90; i++) {
  const a = rnd() * Math.PI * 2, rr = 0.72 + rnd() * 0.24;
  const x = 368 + Math.cos(a) * 195 * rr, y = 540 + Math.sin(a) * 315 * rr;
  if (y > 300) ell(x, y, 9, 5, rgb("#7a4a2b", 130), a);
}
// belly / face cream
ell(368, 640, 138, 210, rgb("#f7e3bd"));
ell(368, 392, 152, 138, rgb("#fbeed2"));
// face discs
circ(302, 388, 74, rgb("#fff6e0")); circ(438, 388, 74, rgb("#fff6e0"));
arc(302, 388, 74, 0, Math.PI * 2, 5, rgb("#d9b380", 160));
arc(438, 388, 74, 0, Math.PI * 2, 5, rgb("#d9b380", 160));
// cheeks
ell(252, 462, 34, 20, rgb("#f2a18f", 190)); ell(492, 462, 34, 20, rgb("#f2a18f", 190));
// OPEN eye (left): big, looking toward the mug
circ(310, 392, 40, rgb("#ffffff")); circ(322, 398, 25, rgb("#33241a"));
circ(331, 388, 9, rgb("#ffffff")); circ(314, 410, 4.5, rgb("#ffffff", 220));
arc(310, 388, 42, Math.PI * 1.08, Math.PI * 1.92, 9, rgb("#5e3a22"));
// HALF-SHUT eye (right): heavy lid drooping over most of the eye
circ(438, 392, 40, rgb("#ffffff")); circ(448, 404, 23, rgb("#33241a"));
circ(456, 396, 7, rgb("#ffffff"));
box(394, 346, 484, 404, (X, Y) => { // lid: cream-brown cap with curved lower edge
  const edge = 388 + 18 * Math.cos(((X - 438) / 46) * Math.PI / 2);
  const dx = (X - 438) / 44, dy = (Y - 392) / 44;
  if (dx * dx + dy * dy <= 1.12 && Y < edge) blend(X * S, Y * S, rgb("#e8c491"));
});
curve([[398, 386], [424, 408], [456, 408], [480, 384]], 10, rgb("#5e3a22")); // droopy lid line
for (const dx of [-30, 0, 30]) seg(438 + dx, 404, 438 + dx * 1.25, 420, 7, rgb("#5e3a22")); // lashes
// sleepy brows
curve([[262, 332], [292, 318], [330, 320], [352, 336]], 11, rgb("#6b4226"));
curve([[396, 330], [430, 344], [464, 342], [484, 326]], 11, rgb("#6b4226"));
// beak: small, slightly open yawn
poly([[342, 448], [396, 448], [369, 486]], rgb("#f09a3e"));
ell(369, 466, 15, 10, rgb("#b85c38"));
poly([[350, 448], [388, 448], [369, 474]], rgb("#f7b267"));

/* apron */
poly([[286, 540], [452, 540], [486, 884], [252, 884]], rgb("#4f7d6b"));
poly([[286, 540], [330, 540], [306, 884], [252, 884]], rgb("#5f8d7a"));
seg(300, 540, 322, 462, 20, rgb("#4f7d6b")); seg(438, 540, 418, 462, 20, rgb("#4f7d6b")); // straps
rect(252, 700, 234, 16, rgb("#3d6557")); // waist band
rrect(322, 736, 96, 84, 14, rgb("#5f8d7a")); rrect(322, 736, 96, 84, 14, rgb("#000000", 0));
arc(370, 778, 48, 0, Math.PI, 5, rgb("#3d6557", 0));
seg(322, 752, 418, 752, 6, rgb("#3d6557"));
circ(370, 792, 17, rgb("#f7e3bd")); // pocket heart-ish badge
poly([[356, 786], [384, 786], [370, 806]], rgb("#e2725b"));
circ(362, 784, 8, rgb("#e2725b")); circ(378, 784, 8, rgb("#e2725b"));
for (const y of [580, 630, 670]) circ(369, y, 8, rgb("#f7e3bd")); // buttons
// bowtie at neck
poly([[369, 516], [306, 488], [306, 544]], rgb("#d9534f"));
poly([[369, 516], [432, 488], [432, 544]], rgb("#c9453f"));
circ(369, 516, 17, rgb("#a93a36"));
/* left wing resting on counter */
ell(196, 700, 62, 150, rgb("#7a4a2b"), 0.35);
for (let i = 0; i < 5; i++) arc(196, 640 + i * 34, 46, 0.3, 2.4, 6, rgb("#96613a", 180));
ell(232, 856, 52, 26, rgb("#7a4a2b"), -0.2);

/* ---------- pouring wing + pitcher ---------- */
curve([[500, 620], [580, 560], [628, 500], [648, 452]], 74, rgb("#7a4a2b"));
curve([[500, 620], [580, 560], [628, 500], [648, 452]], 52, rgb("#96613a"));
for (let i = 0; i < 4; i++) arc(540 + i * 30, 572 - i * 34, 30, 0.4, 2.6, 6, rgb("#7a4a2b", 170));
// pitcher, tilted toward mug (spout low-right)
ell(690, 560, 96, 20, rgb("#5e3a22", 70));
poly([[612, 392], [742, 452], [712, 580], [596, 540]], rgb("#c9d2d6"));      // body
poly([[612, 392], [664, 414], [640, 562], [596, 540]], rgb("#e6edef"));      // highlight
poly([[742, 452], [792, 486], [726, 512], [712, 580]], rgb("#aebbc0"));      // spout side
poly([[742, 452], [800, 492], [742, 500]], rgb("#93a5ab"));                  // spout lip
ell(678, 422, 72, 26, rgb("#8fa3ab"), 0.42);                                  // rim
ell(678, 422, 58, 19, rgb("#fff6e3"), 0.42);                                  // milk surface
arc(606, 452, 52, 1.9, 4.4, 17, rgb("#93a5ab"));                              // handle
ell(606, 470, 26, 34, rgb("#7a4a2b"), 0.3);                                           // wing tip gripping
for (const dx of [-14, 2, 16]) ell(610 + dx, 500, 9, 16, rgb("#96613a"), dx / 40);
// milk stream: bright arc from spout tip into the mug
curve([[788, 494], [806, 566], [786, 632], [748, 686]], 17, rgb("#ffffff"));
curve([[788, 494], [806, 566], [786, 632], [748, 686]], 8, rgb("#fffdf4"));
circ(748, 690, 15, rgb("#ffffff"));
for (const [x, y, r] of [[724, 676, 8], [776, 672, 6], [752, 660, 5]] as const) circ(x, y, r, rgb("#ffffff", 230));

/* ---------- the big mug + crooked heart ---------- */
ell(730, 918, 212, 30, rgb("#5e3a22", 110));            // saucer shadow
ell(730, 902, 196, 34, rgb("#f7e3bd"));                  // saucer
ell(730, 896, 160, 26, rgb("#e8cfa3"));
arc(912, 790, 74, -1.25, 1.25, 34, rgb("#d96c5a"));      // handle
arc(912, 790, 74, -1.25, 1.25, 15, rgb("#e88a76"));
poly([[566, 688], [894, 688], [866, 896], [594, 896]], rgb("#e2725b")); // mug body
poly([[566, 688], [640, 688], [622, 896], [594, 896]], rgb("#ec8a72")); // highlight
poly([[812, 688], [894, 688], [866, 896], [824, 896]], rgb("#c95a45")); // shade
ell(730, 896, 136, 22, rgb("#c95a45"));
seg(580, 820, 880, 820, 10, rgb("#f7e3bd", 200));        // stripe
for (let i = 0; i < 7; i++) circ(620 + i * 37, 856, 7, rgb("#f7e3bd", 190));
// coffee surface
ell(730, 688, 166, 56, rgb("#6b3a24"));
ell(730, 688, 150, 48, rgb("#7d4729"));
ell(664, 672, 66, 20, rgb("#96613a", 160));
// foam swirl ring
arc(730, 688, 128, 0.2, 5.6, 11, rgb("#f3dfba", 200), 0.34);
// THE CROOKED HEART: huge left lobe, tiny drooping right lobe, bent tip
const heart: [number, number][] = [];
for (let i = 0; i <= 120; i++) {
  const t = (i / 120) * Math.PI * 2;
  let x = 16 * Math.pow(Math.sin(t), 3);
  let y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
  if (x < 0) { x *= 1.18; y *= 1.1; } else { x *= 0.66; y = y * 0.78 - 3.6; } // right side shrinks + droops
  const bend = Math.max(0, -y - 6) * 1.15;                                       // tip bends sideways
  const rx = x * 6.2 + bend, ry = -y * 3.55;
  const rot = -0.16, co = Math.cos(rot), si = Math.sin(rot);
  heart.push([722 + rx * co - ry * si, 692 + rx * si + ry * co]);
}
poly(heart, rgb("#fff6e0"));
circ(822, 726, 13, rgb("#fff6e0"));   // escaped foam blob by the droopy lobe
circ(846, 712, 7, rgb("#fff6e0", 220));
ell(636, 700, 20, 8, rgb("#fff6e0", 180));
/* steam curls */
curve([[556, 652], [528, 602], [564, 564], [542, 516]], 9, rgb("#ffffff", 130));
curve([[596, 646], [574, 600], [606, 562], [588, 520]], 7, rgb("#ffffff", 100));
/* sleepy Zzz drifting from the owl */
function zed(x: number, y: number, s: number, c: C) {
  seg(x, y, x + s, y, s * 0.24, c); seg(x + s, y, x, y + s, s * 0.24, c); seg(x, y + s, x + s, y + s, s * 0.24, c);
}
zed(548, 268, 34, rgb("#7a6a9e", 210));
zed(592, 208, 48, rgb("#7a6a9e", 235));
zed(652, 132, 64, rgb("#6a5a8e", 255));
/* foreground: croissant plate + beans */
ell(150, 926, 118, 24, rgb("#5e3a22", 90));
ell(150, 914, 112, 26, rgb("#f7e3bd"));
for (let i = 0; i < 5; i++) ell(92 + i * 30, 896 - Math.sin(i / 4 * Math.PI) * 16, 26, 20, rgb(i % 2 ? "#d98e4a" : "#e8a65c"), (i - 2) * 0.35);
for (const [x, y] of [[470, 946], [512, 962], [448, 970], [952, 950], [986, 928]] as const) {
  ell(x, y, 15, 10, rgb("#5e3a22"), 0.6); curve([[x - 9, y - 5], [x - 2, y], [x + 3, y + 2], [x + 9, y + 6]], 3.5, rgb("#3d2517"));
}
// warm vignette
box(0, 0, W, W, (X, Y) => {
  const dx = (X - 512) / 760, dy = (Y - 500) / 760, d = dx * dx + dy * dy;
  if (d > 0.55) blend(X * S, Y * S, rgb("#7a3a1e", Math.min(70, (d - 0.55) * 90)));
});

/* ---------- downsample + PNG ---------- */
const out = new Uint8ClampedArray(W * W * 4);
for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
  const o = (y * W + x) * 4;
  for (let ch = 0; ch < 4; ch++) {
    let s = 0;
    for (let dy = 0; dy < S; dy++) for (let dx = 0; dx < S; dx++) s += px[((y * S + dy) * N + x * S + dx) * 4 + ch];
    out[o + ch] = s / (S * S);
  }
}
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c; }
function crc32(buf: Buffer) { let c = -1; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const stride = W * 4, raw = Buffer.alloc((stride + 1) * W);
for (let y = 0; y < W; y++) {
  let best = 0, bestScore = Infinity;
  for (const f of [0, 1, 2]) {
    let score = 0;
    for (let i = 0; i < stride; i++) {
      const cur = out[y * stride + i];
      const pred = f === 1 ? (i >= 4 ? out[y * stride + i - 4] : 0) : f === 2 ? (y ? out[(y - 1) * stride + i] : 0) : 0;
      const v = (cur - pred) & 0xff; score += v < 128 ? v : 256 - v;
    }
    if (score < bestScore) { bestScore = score; best = f; }
  }
  raw[y * (stride + 1)] = best;
  for (let i = 0; i < stride; i++) {
    const cur = out[y * stride + i];
    const pred = best === 1 ? (i >= 4 ? out[y * stride + i - 4] : 0) : best === 2 ? (y ? out[(y - 1) * stride + i] : 0) : 0;
    raw[y * (stride + 1) + 1 + i] = (cur - pred) & 0xff;
  }
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(W, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
]);
const dir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "entry.png"), png);
console.log(`entry.png ${W}x${W} ${png.length} bytes`);
