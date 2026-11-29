import * as THREE from 'three';

/* =========================================================
   What is in the work's windows until the real work is: a
   stand-in for the kind of thing each service makes, drawn
   here in the page's colours and the studio's neon, laid out
   differently in every window (seeded by the client's name, so
   the same on every visit), with the client's name on a plate
   at its foot.

   brand:  a mark and its monogram, the palette, a type specimen
           (or a before and after, where that is what it is to show)
   web:    a site in its browser, a phone's where the pane stands tall
   social: a profile and its grid of posts
   ads:    the campaign's numbers and its curve going up
   film:   a frame of a shoot, through the viewfinder
   search: a results page with the client at the top
   ========================================================= */
export type ArtKind = 'brand' | 'web' | 'social' | 'ads' | 'film' | 'search';

type Box = { x: number; y: number; w: number; h: number };
type Art = { g: CanvasRenderingContext2D; b: Box; rnd: () => number; A: string; B: string; name: string; note?: string; mono: string; disp: string; S: number };

const TAU = Math.PI * 2;
// (a pane's picture is wider than tall once the name's plate is under it: two panes side by side are wide)
const WIDE = 1.8;
const VIOLET = '#c45cff', PINK = '#ff3d8b', INK = '#0d0b14', PAPER = '#f2f0eb';
const seeded = (s: number) => () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
const hashOf = (t: string) => { let h = 7; for (const ch of t) h = (h * 31 + ch.charCodeAt(0)) % 2147483647; return h || 1; };
const rgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const ca = (hex: string, a: number) => { const [r, g, b] = rgb(hex); return `rgba(${r}, ${g}, ${b}, ${a})`; };
const mix = (h1: string, h2: string, t: number) => { const a = rgb(h1), b = rgb(h2); return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(', ')})`; };
const rr = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  g.beginPath();
  if (g.roundRect) g.roundRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)));
  else g.rect(x, y, w, h);
};
const bar = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string) => { g.fillStyle = fill; rr(g, x, y, w, h, h / 2); g.fill(); };
// a font size that fits the text in a width
const fit = (g: CanvasRenderingContext2D, text: string, font: (px: number) => string, px: number, width: number) => {
  g.font = font(100);
  const w = g.measureText(text).width;
  return Math.max(6, Math.min(px, Math.floor((100 * width) / Math.max(1, w))));
};

/* ---- brand: the mark, its monogram, the palette ---- */
function mark(a: Art, cx: number, cy: number, r: number, shape: number, vivid = true) {
  const { g, A, B } = a;
  const grad = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  grad.addColorStop(0, vivid ? A : '#8a8794'); grad.addColorStop(1, vivid ? B : '#c9c6cf');
  g.save();
  if (vivid) { g.shadowColor = A; g.shadowBlur = r * 0.45; }
  g.fillStyle = grad; g.strokeStyle = grad; g.lineWidth = r * 0.16;
  if (shape === 0) { g.beginPath(); g.arc(cx, cy, r * 0.82, 0, TAU); g.stroke(); }
  else if (shape === 1) { rr(g, cx - r * 0.82, cy - r * 0.82, r * 1.64, r * 1.64, r * 0.36); g.fill(); }
  else if (shape === 2) { g.beginPath(); g.moveTo(cx, cy - r * 0.92); g.lineTo(cx + r * 0.95, cy + r * 0.72); g.lineTo(cx - r * 0.95, cy + r * 0.72); g.closePath(); g.fill(); }
  else {
    g.beginPath(); g.arc(cx - r * 0.34, cy, r * 0.6, 0, TAU); g.fill();
    g.globalCompositeOperation = 'screen'; g.fillStyle = vivid ? VIOLET : '#77747f';
    g.beginPath(); g.arc(cx + r * 0.34, cy, r * 0.6, 0, TAU); g.fill();
  }
  g.restore();
}
function monogram(a: Art, cx: number, cy: number, r: number, shape: number, colour: string) {
  const { g, name, disp } = a;
  // (a short name is its own monogram: KP, MOI)
  const words = name.split(/\s+/).filter((w) => /[A-Za-z]/.test(w[0] ?? ''));
  const ini = (words.length === 1 && words[0].length <= 3 ? words[0] : words.map((w) => w[0]).join('').slice(0, 2)).toUpperCase() || name.slice(0, 1);
  g.fillStyle = colour; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `800 ${Math.round(r * (ini.length > 2 ? 0.48 : ini.length > 1 ? 0.62 : 0.8))}px ${disp}`;
  g.fillText(ini, cx, cy + (shape === 2 ? r * 0.2 : 0));
}
function brand(a: Art) {
  const { g, b, rnd, A, B, note, mono, disp } = a;
  if (note && /before/i.test(note)) return beforeAfter(a);
  const wide = b.w > b.h * WIDE;
  const shape = Math.floor(rnd() * 4);
  const r = wide ? Math.min(b.h * 0.4, b.w * 0.2) : Math.min(b.w * 0.32, b.h * 0.3);
  const cx = wide ? b.x + b.w * 0.25 : b.x + b.w / 2, cy = wide ? b.y + b.h * 0.47 : b.y + b.h * 0.38;
  mark(a, cx, cy, r, shape);
  monogram(a, cx, cy, r, shape, shape === 0 ? PAPER : INK);
  const sw = [A, B, VIOLET, PAPER, '#2a2733'];
  if (wide) {
    const tx = b.x + b.w * 0.55;
    g.fillStyle = PAPER; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.font = `700 ${Math.round(b.h * 0.36)}px ${disp}`;
    g.fillText('Aa', tx, b.y + b.h * 0.48);
    g.fillStyle = ca(PAPER, 0.5); g.font = `400 ${Math.round(b.h * 0.07)}px ${mono}`;
    g.fillText('ABCDEFG 0123', tx, b.y + b.h * 0.6);
    const s = Math.min(b.h * 0.13, (b.w * 0.42) / 6);
    sw.forEach((c, i) => { g.fillStyle = c; rr(g, tx + i * s * 1.2, b.y + b.h * 0.72, s, s, s * 0.25); g.fill(); });
  } else {
    const s = Math.min(b.w / 7.5, b.h * 0.1);
    const x0 = b.x + b.w / 2 - (sw.length * s * 1.25 - s * 0.25) / 2;
    sw.forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(x0 + i * s * 1.25 + s / 2, b.y + b.h * 0.84, s / 2, 0, TAU); g.fill(); });
  }
}
// the old mark and the new, side by side (one over the other where the pane stands tall)
function beforeAfter(a: Art) {
  const { g, b, rnd, mono } = a;
  const wide = b.w >= b.h;
  const halves: Box[] = wide
    ? [{ x: b.x, y: b.y, w: b.w / 2, h: b.h }, { x: b.x + b.w / 2, y: b.y, w: b.w / 2, h: b.h }]
    : [{ x: b.x, y: b.y, w: b.w, h: b.h / 2 }, { x: b.x, y: b.y + b.h / 2, w: b.w, h: b.h / 2 }];
  const shape = Math.floor(rnd() * 4);
  halves.forEach((hb, i) => {
    g.fillStyle = i ? 'rgba(255, 255, 255, 0.03)' : 'rgba(255, 255, 255, 0.06)';
    g.fillRect(hb.x, hb.y, hb.w, hb.h);
    const r = Math.min(hb.w, hb.h) * 0.3, cx = hb.x + hb.w / 2, cy = hb.y + hb.h * 0.54;
    if (i === 0) {
      // before: plain, grey, a serif on a box
      g.fillStyle = '#8f8c96'; rr(g, cx - r, cy - r * 0.62, r * 2, r * 1.24, 2); g.fill();
      g.fillStyle = '#2b2930'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `400 ${Math.round(r * 0.8)}px Georgia, "Times New Roman", serif`;
      g.fillText(a.name.slice(0, 3).toUpperCase(), cx, cy + r * 0.04);
    } else { mark(a, cx, cy, r, shape); monogram(a, cx, cy, r, shape, shape === 0 ? PAPER : INK); }
    g.fillStyle = i ? ca(a.B, 0.9) : 'rgba(255, 255, 255, 0.45)';
    g.font = `600 ${Math.round(Math.max(9, a.S * 0.045))}px ${mono}`; g.textAlign = 'left'; g.textBaseline = 'top';
    g.fillText(i ? 'AFTER' : 'BEFORE', hb.x + a.S * 0.03, hb.y + a.S * 0.03);
  });
  g.strokeStyle = 'rgba(255, 255, 255, 0.35)'; g.lineWidth = 2; g.beginPath();
  if (wide) { g.moveTo(b.x + b.w / 2, b.y); g.lineTo(b.x + b.w / 2, b.y + b.h); } else { g.moveTo(b.x, b.y + b.h / 2); g.lineTo(b.x + b.w, b.y + b.h / 2); }
  g.stroke();
}

/* ---- web: a site in its browser ---- */
function web(a: Art) {
  const { g, b, rnd, A, B, S } = a;
  const tall = b.h > b.w * 1.15;
  g.fillStyle = '#100e18'; rr(g, b.x, b.y, b.w, b.h, S * 0.03); g.fill();
  g.strokeStyle = ca(B, 0.3); g.lineWidth = 2; g.stroke();
  const top = Math.max(10, Math.min(b.h * 0.1, S * 0.08));
  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => { g.fillStyle = ca(c, 0.75); g.beginPath(); g.arc(b.x + top * (0.6 + i * 0.5), b.y + top / 2, top * 0.15, 0, TAU); g.fill(); });
  bar(g, b.x + top * 2.2, b.y + top * 0.28, Math.min(b.w * 0.5, b.w - top * 3), top * 0.44, 'rgba(255, 255, 255, 0.08)');
  const pad = S * 0.04, p = { x: b.x + pad, y: b.y + top + pad * 0.6, w: b.w - pad * 2, h: b.h - top - pad * 1.4 };
  const u = Math.min(p.h, p.w) * 0.06;
  // the nav: a logo, links
  g.fillStyle = A; rr(g, p.x, p.y, u * 2.4, u, u * 0.3); g.fill();
  for (let i = 0; i < 3; i++) bar(g, p.x + p.w - (i + 1) * u * 2.2, p.y + u * 0.3, u * 1.6, u * 0.45, 'rgba(255, 255, 255, 0.28)');
  const art = (x: number, y: number, w: number, h: number) => {
    const gr = g.createLinearGradient(x, y, x + w, y + h);
    gr.addColorStop(0, A); gr.addColorStop(0.55, mix(B, VIOLET, rnd() * 0.6)); gr.addColorStop(1, '#141020');
    g.fillStyle = gr; rr(g, x, y, w, h, u * 0.6); g.fill();
    g.save(); g.globalCompositeOperation = 'screen'; g.fillStyle = ca(PAPER, 0.35);
    g.beginPath(); g.arc(x + w * (0.3 + rnd() * 0.4), y + h * (0.35 + rnd() * 0.3), Math.min(w, h) * (0.18 + rnd() * 0.12), 0, TAU); g.fill(); g.restore();
  };
  const copy = (x: number, y: number, w: number) => {
    bar(g, x, y, w * (0.8 + rnd() * 0.2), u * 1.3, 'rgba(255, 255, 255, 0.9)');
    bar(g, x, y + u * 1.8, w * (0.5 + rnd() * 0.3), u * 1.3, 'rgba(255, 255, 255, 0.9)');
    bar(g, x, y + u * 3.9, w * 0.9, u * 0.45, 'rgba(255, 255, 255, 0.3)');
    bar(g, x, y + u * 4.7, w * 0.7, u * 0.45, 'rgba(255, 255, 255, 0.3)');
    g.save(); g.shadowColor = A; g.shadowBlur = u * 1.5; g.fillStyle = A; rr(g, x, y + u * 6, Math.max(u * 4, w * 0.35), u * 1.5, u * 0.75); g.fill(); g.restore();
  };
  if (!tall) {
    copy(p.x, p.y + u * 3, p.w * 0.42);
    art(p.x + p.w * 0.5, p.y + u * 2.2, p.w * 0.5, p.h - u * 5.5);
    for (let i = 0; i < 3; i++) { g.fillStyle = 'rgba(255, 255, 255, 0.07)'; rr(g, p.x + i * (p.w / 3), p.y + p.h - u * 2.4, p.w / 3 - u * 0.6, u * 2.4, u * 0.4); g.fill(); }
  } else {
    art(p.x, p.y + u * 2.2, p.w, p.h * 0.36);
    copy(p.x, p.y + u * 2.2 + p.h * 0.36 + u * 1.5, p.w);
    for (let i = 0; i < 2; i++) { g.fillStyle = 'rgba(255, 255, 255, 0.07)'; rr(g, p.x, p.y + p.h - (i + 1) * u * 2.8, p.w, u * 2.2, u * 0.4); g.fill(); }
  }
}

/* ---- social: a profile and its grid ---- */
function social(a: Art) {
  const { g, b, rnd, A, B, S, mono } = a;
  const head = Math.min(b.h * 0.24, S * 0.22);
  const av = head * 0.36, ax = b.x + av + S * 0.01, ay = b.y + head * 0.45;
  const ring = g.createLinearGradient(ax - av, ay - av, ax + av, ay + av);
  ring.addColorStop(0, PINK); ring.addColorStop(0.5, A); ring.addColorStop(1, '#ffb02e');
  g.strokeStyle = ring; g.lineWidth = av * 0.18; g.beginPath(); g.arc(ax, ay, av, 0, TAU); g.stroke();
  g.fillStyle = mix(B, INK, 0.3); g.beginPath(); g.arc(ax, ay, av * 0.78, 0, TAU); g.fill();
  const tx = ax + av * 1.6, tw = b.x + b.w - tx;
  bar(g, tx, ay - av * 0.6, tw * 0.5, av * 0.32, 'rgba(255, 255, 255, 0.85)');
  g.fillStyle = ca(PAPER, 0.6); g.textAlign = 'left'; g.textBaseline = 'middle';
  const fs = fit(g, '000 posts 00.0k followers', (px) => `500 ${px}px ${mono}`, av * 0.36, tw);
  g.font = `500 ${fs}px ${mono}`;
  g.fillText(`${Math.round(80 + rnd() * 400)} posts  ${(5 + rnd() * 90).toFixed(1)}k followers`, tx, ay + av * 0.35);
  // the grid
  const cols = b.w > b.h * WIDE ? 4 : 3, gap = S * 0.012;
  const gy = b.y + head, cw = (b.w - gap * (cols - 1)) / cols;
  const rows = Math.max(1, Math.floor((b.h - head + gap) / (cw + gap)));
  const ch = Math.min(cw, (b.h - head - gap * (rows - 1)) / rows);
  const hues = [A, B, VIOLET, PINK, '#ffb02e', '#1fd6b8'];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = b.x + c * (cw + gap), y = gy + r * (ch + gap);
    const h1 = hues[Math.floor(rnd() * hues.length)], h2 = hues[Math.floor(rnd() * hues.length)];
    const gr = g.createLinearGradient(x, y, x + cw, y + ch);
    gr.addColorStop(0, h1); gr.addColorStop(1, mix(h2, INK, 0.55));
    g.fillStyle = gr; g.fillRect(x, y, cw, ch);
    const kind = rnd();
    g.fillStyle = 'rgba(255, 255, 255, 0.85)';
    if (kind < 0.3) { g.beginPath(); g.moveTo(x + cw * 0.4, y + ch * 0.32); g.lineTo(x + cw * 0.66, y + ch * 0.5); g.lineTo(x + cw * 0.4, y + ch * 0.68); g.closePath(); g.fill(); } // a reel
    else if (kind < 0.55) { g.globalAlpha = 0.5; g.beginPath(); g.arc(x + cw * 0.5, y + ch * 0.55, Math.min(cw, ch) * 0.26, 0, TAU); g.fill(); g.globalAlpha = 1; }
    else if (kind < 0.75) { bar(g, x + cw * 0.15, y + ch * 0.4, cw * 0.7, ch * 0.09, 'rgba(255, 255, 255, 0.9)'); bar(g, x + cw * 0.25, y + ch * 0.55, cw * 0.5, ch * 0.07, 'rgba(255, 255, 255, 0.55)'); }
  }
  // a post doing well
  const hx = b.x + cw * 0.12, hy = gy + ch * 0.12, hs = Math.min(cw, ch) * 0.13;
  g.fillStyle = '#ff3b5c'; g.beginPath();
  g.moveTo(hx + hs, hy + hs * 1.8);
  g.bezierCurveTo(hx - hs * 0.6, hy + hs * 0.8, hx + hs * 0.2, hy - hs * 0.5, hx + hs, hy + hs * 0.4);
  g.bezierCurveTo(hx + hs * 1.8, hy - hs * 0.5, hx + hs * 2.6, hy + hs * 0.8, hx + hs, hy + hs * 1.8);
  g.fill();
  g.fillStyle = PAPER; g.font = `600 ${Math.round(hs * 1.3)}px ${mono}`; g.textBaseline = 'middle';
  g.fillText(`${(2 + rnd() * 40).toFixed(1)}k`, hx + hs * 2.5, hy + hs * 0.8);
}

/* ---- ads: the numbers and the curve ---- */
function ads(a: Art) {
  const { g, b, rnd, A, B, S, mono, disp } = a;
  const wide = b.w > b.h * WIDE;
  const kpis = [
    { v: `+${Math.round(120 + rnd() * 280)}%`, l: 'Revenue' },
    { v: `${(2.4 + rnd() * 4).toFixed(1)}×`, l: 'ROAS' },
    { v: `${(1.4 + rnd() * 3.2).toFixed(1)}%`, l: 'CTR' },
  ].slice(0, wide ? 3 : b.h > b.w * 1.15 ? 2 : 1);
  const kh = Math.min(b.h * 0.3, S * 0.3), kw = b.w / kpis.length;
  kpis.forEach((k, i) => {
    const x = b.x + i * kw;
    g.save(); if (i === 0) { g.shadowColor = A; g.shadowBlur = kh * 0.3; }
    g.fillStyle = i === 0 ? A : PAPER; g.textAlign = 'left'; g.textBaseline = 'top';
    g.font = `800 ${fit(g, k.v, (px) => `800 ${px}px ${disp}`, kh * 0.58, kw * 0.9)}px ${disp}`;
    g.fillText(k.v, x, b.y); g.restore();
    g.fillStyle = ca(PAPER, 0.5); g.font = `500 ${Math.round(Math.max(8, kh * 0.17))}px ${mono}`;
    g.fillText(k.l.toUpperCase(), x, b.y + kh * 0.66);
  });
  // the chart: faint rules, bars of spend behind, the curve over them
  const c = { x: b.x, y: b.y + kh + S * 0.02, w: b.w, h: b.h - kh - S * 0.02 };
  g.strokeStyle = 'rgba(255, 255, 255, 0.07)'; g.lineWidth = 1;
  for (let i = 0; i <= 3; i++) { g.beginPath(); g.moveTo(c.x, c.y + (c.h * i) / 3); g.lineTo(c.x + c.w, c.y + (c.h * i) / 3); g.stroke(); }
  const n = wide ? 14 : 9, pts: [number, number][] = [];
  let v = 0.15 + rnd() * 0.1;
  for (let i = 0; i < n; i++) {
    v = Math.min(0.95, v + (0.02 + rnd() * 0.12) * (rnd() < 0.2 ? -0.6 : 1));
    pts.push([c.x + (c.w * i) / (n - 1), c.y + c.h * (1 - v)]);
    const bw = (c.w / n) * 0.5, bh = c.h * (0.15 + rnd() * 0.4);
    g.fillStyle = ca(B, 0.16); g.fillRect(c.x + (c.w * i) / (n - 1) - bw / 2, c.y + c.h - bh, bw, bh);
  }
  const area = g.createLinearGradient(0, c.y, 0, c.y + c.h);
  area.addColorStop(0, ca(A, 0.45)); area.addColorStop(1, ca(A, 0));
  g.beginPath(); g.moveTo(pts[0][0], c.y + c.h); pts.forEach(([x, y]) => g.lineTo(x, y)); g.lineTo(pts[n - 1][0], c.y + c.h); g.closePath();
  g.fillStyle = area; g.fill();
  g.save(); g.shadowColor = A; g.shadowBlur = S * 0.03; g.strokeStyle = mix(A, PAPER, 0.25); g.lineWidth = Math.max(2, S * 0.012); g.lineJoin = 'round';
  g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.restore();
  const [lx, ly] = pts[n - 1];
  g.fillStyle = PAPER; g.beginPath(); g.arc(lx - S * 0.01, ly, Math.max(3, S * 0.014), 0, TAU); g.fill();
}

/* ---- film: a frame of the shoot, through the viewfinder ---- */
function film(a: Art) {
  const { g, b, rnd, A, B, S, mono } = a;
  const strip = Math.max(8, S * 0.06);
  const f = { x: b.x, y: b.y + strip, w: b.w, h: b.h - strip * 2 };
  // the scene: a dusk sky in the page's colour, a low sun, the land (or the product) dark against it
  const sky = g.createLinearGradient(0, f.y, 0, f.y + f.h);
  sky.addColorStop(0, '#0b0914'); sky.addColorStop(0.55, mix(A, '#0b0914', 0.35)); sky.addColorStop(1, mix(B, A, 0.4));
  g.fillStyle = sky; g.fillRect(f.x, f.y, f.w, f.h);
  g.save(); g.shadowColor = B; g.shadowBlur = S * 0.12; g.fillStyle = mix(B, PAPER, 0.5);
  g.beginPath(); g.arc(f.x + f.w * (0.3 + rnd() * 0.4), f.y + f.h * 0.62, Math.min(f.w, f.h) * 0.13, 0, TAU); g.fill(); g.restore();
  g.fillStyle = '#07060c';
  if (rnd() < 0.5) {
    // hills
    g.beginPath(); g.moveTo(f.x, f.y + f.h);
    for (let i = 0; i <= 8; i++) g.lineTo(f.x + (f.w * i) / 8, f.y + f.h * (0.68 + rnd() * 0.16));
    g.lineTo(f.x + f.w, f.y + f.h); g.closePath(); g.fill();
  } else {
    // the product on its plinth: a bottle, a box
    const px = f.x + f.w * (0.45 + rnd() * 0.1), pw = Math.min(f.w, f.h) * 0.16;
    g.fillRect(f.x, f.y + f.h * 0.86, f.w, f.h * 0.14);
    if (rnd() < 0.5) { rr(g, px - pw / 2, f.y + f.h * 0.42, pw, f.h * 0.44, pw * 0.25); g.fill(); g.fillRect(px - pw * 0.18, f.y + f.h * 0.3, pw * 0.36, f.h * 0.14); }
    else { g.fillRect(px - pw, f.y + f.h * 0.5, pw * 2, f.h * 0.36); }
  }
  // the strip: its holes along the top and the foot
  g.fillStyle = '#05040a'; g.fillRect(b.x, b.y, b.w, strip); g.fillRect(b.x, b.y + b.h - strip, b.w, strip);
  g.fillStyle = 'rgba(255, 255, 255, 0.55)';
  const holes = Math.max(4, Math.floor(b.w / (strip * 1.6)));
  for (let i = 0; i < holes; i++) {
    const hx = b.x + (b.w * (i + 0.5)) / holes - strip * 0.28;
    rr(g, hx, b.y + strip * 0.28, strip * 0.56, strip * 0.44, strip * 0.1); g.fill();
    rr(g, hx, b.y + b.h - strip * 0.72, strip * 0.56, strip * 0.44, strip * 0.1); g.fill();
  }
  // the viewfinder: corners, REC, the timecode
  const m = S * 0.04, L = S * 0.08;
  g.strokeStyle = 'rgba(255, 255, 255, 0.75)'; g.lineWidth = Math.max(1.5, S * 0.008);
  for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const x = sx ? f.x + f.w - m : f.x + m, y = sy ? f.y + f.h - m : f.y + m;
    g.beginPath(); g.moveTo(x + (sx ? -L : L), y); g.lineTo(x, y); g.lineTo(x, y + (sy ? -L : L)); g.stroke();
  }
  const fs = Math.round(Math.max(8, S * 0.05));
  g.fillStyle = '#ff2d4f'; g.beginPath(); g.arc(f.x + m * 1.6, f.y + m * 1.6 + fs * 0.5, fs * 0.32, 0, TAU); g.fill();
  g.fillStyle = PAPER; g.font = `600 ${fs}px ${mono}`; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText('REC', f.x + m * 1.6 + fs * 0.6, f.y + m * 1.6 + fs * 0.5);
  g.textAlign = 'right';
  const tc = (n: number) => String(Math.floor(n)).padStart(2, '0');
  g.fillText(`00:${tc(rnd() * 6)}:${tc(rnd() * 60)}:${tc(rnd() * 25)}`, f.x + f.w - m * 1.6, f.y + m * 1.6 + fs * 0.5);
}

/* ---- search: the results, the client on top ---- */
function search(a: Art) {
  const { g, b, rnd, A, B, S, mono, name } = a;
  const sh = Math.min(b.h * 0.15, S * 0.12);
  g.fillStyle = 'rgba(255, 255, 255, 0.08)'; rr(g, b.x, b.y, b.w, sh, sh / 2); g.fill();
  g.strokeStyle = ca(B, 0.5); g.lineWidth = 1.5; g.stroke();
  g.strokeStyle = ca(PAPER, 0.7); g.lineWidth = Math.max(1.5, sh * 0.08);
  g.beginPath(); g.arc(b.x + sh * 0.5, b.y + sh * 0.46, sh * 0.17, 0, TAU); g.stroke();
  g.beginPath(); g.moveTo(b.x + sh * 0.62, b.y + sh * 0.58); g.lineTo(b.x + sh * 0.74, b.y + sh * 0.7); g.stroke();
  g.fillStyle = ca(PAPER, 0.75); g.textAlign = 'left'; g.textBaseline = 'middle';
  const q = `best ${name.toLowerCase().split(' ')[0]} near me`;
  g.font = `500 ${fit(g, q, (px) => `500 ${px}px ${mono}`, sh * 0.38, b.w - sh * 1.4)}px ${mono}`;
  g.fillText(q, b.x + sh * 0.95, b.y + sh * 0.5);
  const wide = b.w > b.h * WIDE;
  const rw = wide ? b.w * 0.66 : b.w, n = b.h > b.w * 1.15 ? 4 : 3;
  const rh = (b.h - sh * 1.4) / n, u = Math.min(rh * 0.18, S * 0.035);
  for (let i = 0; i < n; i++) {
    const y = b.y + sh * 1.4 + i * rh;
    if (i === 0) { g.fillStyle = ca(A, 0.12); rr(g, b.x - u * 0.5, y - u * 0.5, rw + u, rh - u * 0.3, u); g.fill(); }
    bar(g, b.x, y, rw * 0.35, u * 0.6, ca('#3ddc84', 0.55));
    bar(g, b.x, y + u * 1.1, rw * (0.6 + rnd() * 0.3), u * 1.1, i === 0 ? A : ca(B, 0.75));
    bar(g, b.x, y + u * 2.7, rw * 0.92, u * 0.5, 'rgba(255, 255, 255, 0.25)');
    bar(g, b.x, y + u * 3.6, rw * (0.5 + rnd() * 0.3), u * 0.5, 'rgba(255, 255, 255, 0.25)');
    if (i === 0) {
      g.save(); g.shadowColor = A; g.shadowBlur = u * 2; g.fillStyle = A;
      rr(g, b.x + rw - u * 4.2, y, u * 4, u * 2, u); g.fill(); g.restore();
      g.fillStyle = INK; g.font = `700 ${Math.round(u * 1.3)}px ${mono}`; g.textAlign = 'center';
      g.fillText('#1', b.x + rw - u * 2.2, y + u);
      g.textAlign = 'left';
    }
  }
  if (wide) {
    // its rank, climbing
    const gx = b.x + b.w * 0.72, gw = b.w * 0.28, gy = b.y + sh * 1.4, gh = b.h - sh * 1.4;
    for (let i = 0; i < 5; i++) {
      const h = gh * (0.2 + i * 0.17) * (0.85 + rnd() * 0.15);
      g.fillStyle = i === 4 ? A : ca(B, 0.25 + i * 0.1); rr(g, gx + (gw * i) / 5, gy + gh - h, (gw / 5) * 0.7, h, 3); g.fill();
    }
  }
}

const ART: Record<ArtKind, (a: Art) => void> = { brand, web, social, ads, film, search };

/** A window's picture: about 300px to a pane, `aspect` its width over its height. */
export function windowArt(o: { kind: ArtKind; name: string; note?: string; sub: string; aspect: number; panes: number; colors: [string, string] }) {
  const L = 300 * Math.min(2, o.panes);
  const W = o.aspect >= 1 ? L : Math.round(L * o.aspect), H = o.aspect >= 1 ? Math.round(L / o.aspect) : L;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const [A, B] = o.colors;
  const draw = () => {
    const g = c.getContext('2d')!;
    const css = getComputedStyle(document.documentElement);
    const mono = css.getPropertyValue('--mono').trim() || 'ui-monospace, Menlo, monospace';
    const disp = `${css.getPropertyValue('--f-display').trim() || '"Bricolage Grotesque"'}, "Inter Tight", system-ui, sans-serif`;
    const S = Math.min(W, H), m = Math.round(S * 0.06);
    g.clearRect(0, 0, W, H);
    // the glass: dark, a wash of the page's colour from one corner
    const bg = g.createRadialGradient(W * 0.15, H * 0.1, 0, W * 0.15, H * 0.1, Math.hypot(W, H));
    bg.addColorStop(0, mix(A, INK, 0.72)); bg.addColorStop(0.6, '#0f0d17'); bg.addColorStop(1, '#09080f');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // the plate at its foot, measured first so the picture fits above it
    const fs = Math.round(Math.min(34, Math.max(13, S * 0.095))), fs2 = Math.round(fs * 0.55);
    const plate = fs * 1.15 + fs2 * 1.3 + S * 0.05;
    const rnd = seeded(hashOf(`${o.kind}:${o.name}`));
    g.save();
    ART[o.kind]({ g, b: { x: m, y: m, w: W - m * 2, h: H - m * 2 - plate - S * 0.03 }, rnd, A, B, name: o.name, note: o.note, mono, disp, S });
    g.restore();
    // the name: on a dark plate, a tick of the page's colour before it
    const py = H - m - plate;
    g.fillStyle = 'rgba(8, 7, 13, 0.82)'; rr(g, m, py, W - m * 2, plate, S * 0.02); g.fill();
    g.fillStyle = A; g.fillRect(m, py, Math.max(3, S * 0.012), plate);
    const tx = m + S * 0.045, tw = W - m * 2 - S * 0.07;
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    const nf = fit(g, o.name.toUpperCase(), (px) => `600 ${px}px ${mono}`, fs, tw);
    g.font = `600 ${nf}px ${mono}`; g.fillStyle = 'rgba(255, 255, 255, 0.95)';
    g.fillText(o.name.toUpperCase(), tx, py + S * 0.025 + fs * 0.92);
    g.font = `400 ${fs2}px ${mono}`; g.fillStyle = ca(B, 0.75);
    g.fillText(o.sub.toUpperCase(), tx, py + S * 0.025 + fs * 1.15 + fs2 * 1.05);
    // the glass over it all: a faint sheen
    const sheen = g.createLinearGradient(0, 0, W, H);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.07)'); sheen.addColorStop(0.35, 'rgba(255, 255, 255, 0)');
    g.fillStyle = sheen; g.fillRect(0, 0, W, H);
    t.needsUpdate = true;
  };
  draw();
  // drawn again once the page's fonts are in
  if (document.fonts?.ready) document.fonts.ready.then(draw).catch(() => {});
  return t;
}
