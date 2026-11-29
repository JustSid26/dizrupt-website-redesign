import * as THREE from 'three';
import { FACADE_GLSL, lightingUniforms } from './facade';
import { ROOF_GLSL } from './city';

/* =========================================================
   The work's building: one of the city's own, just behind the
   plaza, and the selected work is in its windows.

   It keeps its place, its footprint and its height in the
   skyline, and its own face: the shaft is the same glass curtain
   wall as the rest of the building (its setback and crown, above,
   which the city model draws) and the city's other glass towers,
   drawn by the city's own facade shader with this building's own
   seed. So its floors light up in the same stretches, in the same
   colours, and its grid runs on up into the setback unbroken: it
   is one building, not a dressed one.

   Each page of the work (a service: content/workPages.ts) is a
   loose cluster of windows on it, one to each client it was done
   for, a pane or a few each, set as the lit panes of a floor
   fall: side by side, now and then a floor up or one pane apart.
   For now each is a placeholder with the client's name on it.
   The page puts the service's name beside its cluster as the
   camera arrives (components/home/Projects.tsx), so the building
   reports where each cluster is on screen every frame.
   ========================================================= */

/* a curtain wall's bay and storey (facade.ts: the glass building's), and its mullions: the share of a
   cell they take each side, across and up. The building is glass (its material, from the model: the
   shader reads it) */
const BAY = 0.2, FLOOR = 0.22, MULL_X = 0.035, MULL_Y = 0.05;
const U0 = 500; // (the city calls facade() with the world's x or z plus this: city.ts)

/* ---- a window whose picture is still to come: dark glass, a hairline round it and its diagonals (the
   usual mark for an image not yet in), the client's name on a plate and under it PLACEHOLDER (or what
   it is to show). Drawn in white and tinted per page by its material. About 300px to a pane ---- */
function placeholderTexture(name: string, sub: string, aspect: number, panes: number) {
  const L = 300 * Math.min(2, panes);
  const W = aspect >= 1 ? L : Math.round(L * aspect), H = aspect >= 1 ? Math.round(L / aspect) : L;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const draw = () => {
    const g = c.getContext('2d')!;
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#2a2733'); bg.addColorStop(1, '#121019');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const m = Math.round(Math.min(W, H) * 0.07);
    g.strokeStyle = 'rgba(255, 255, 255, 0.16)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(m, m); g.lineTo(W - m, H - m); g.moveTo(W - m, m); g.lineTo(m, H - m); g.stroke();
    g.strokeStyle = 'rgba(255, 255, 255, 0.4)'; g.lineWidth = 3; g.strokeRect(m, m, W - m * 2, H - m * 2);
    // the page's mono face (next/font names it; the plain names if that isn't there yet)
    const mono = getComputedStyle(document.documentElement).getPropertyValue('--mono').trim() || 'ui-monospace, Menlo, monospace';
    /* the name as big as fits across the frame: on one line, or on two where one would be too small
       (split at the space nearest its middle) */
    const label = name.toUpperCase(), room = W - m * 2 - 28, top = Math.round(Math.min(W, H) * 0.13);
    const fit = (lines: string[]) => {
      g.font = `600 100px ${mono}`;
      const wide = Math.max(...lines.map((l) => g.measureText(l).width));
      return Math.min(top, Math.floor((100 * room) / wide));
    };
    let lines = [label], fs = fit(lines);
    const gaps = [...label.matchAll(/ /g)].map((x) => x.index!);
    if (gaps.length && fs < top * 0.75) {
      const at = gaps.reduce((a, b) => (Math.abs(b - label.length / 2) < Math.abs(a - label.length / 2) ? b : a));
      const two = [label.slice(0, at), label.slice(at + 1)];
      if (fit(two) > fs) { lines = two; fs = fit(two); }
    }
    const fs2 = Math.max(10, Math.round(fs * 0.5)), lh = fs * 1.15;
    g.font = `600 ${fs}px ${mono}`;
    const tw = Math.max(...lines.map((l) => g.measureText(l).width));
    const ph = lh * lines.length + fs2 * 1.4 + 18, pw = Math.min(W - m * 2 - 8, tw + 28);
    g.fillStyle = '#16141d'; g.fillRect(W / 2 - pw / 2, H / 2 - ph / 2, pw, ph); // (the label's plate: the diagonals stop at it)
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(255, 255, 255, 0.94)';
    const y0 = H / 2 - ph / 2 + 9 + lh / 2;
    lines.forEach((l, i) => g.fillText(l, W / 2, y0 + i * lh));
    g.font = `400 ${fs2}px ${mono}`; g.fillStyle = 'rgba(255, 255, 255, 0.5)';
    g.fillText(sub.toUpperCase(), W / 2, y0 + lines.length * lh - lh / 2 + fs2 * 0.7 + 4);
    t.needsUpdate = true;
  };
  draw();
  // drawn again once the page's fonts are in
  if (document.fonts?.ready) document.fonts.ready.then(draw).catch(() => {});
  return t;
}

/* ---- the clusters ---- */
type Pane = { c: number; r: number; w: number; h: number }; // in cells: first column and row, how many across and up
const SPREAD_H = 3; // the most a cluster spreads up, in floors (across: by how many windows it has)
// a pane, two side by side or two up; a name too long for one pane, two side by side
const SHAPES: [number, number][] = [[1, 1], [1, 1], [2, 1], [1, 2]];
const LONG = 11;
const hits = (a: Pane, b: Pane, gap = 0) => a.c < b.c + b.w + gap && b.c < a.c + a.w + gap && a.r < b.r + b.h + gap && b.r < a.r + a.h + gap;
const sideBySide = (a: Pane, b: Pane) => (a.c + a.w === b.c || b.c + b.w === a.c) && a.r < b.r + b.h && b.r < a.r + a.h;
const stacked = (a: Pane, b: Pane) => (a.r + a.h === b.r || b.r + b.h === a.r) && a.c < b.c + b.w && b.c < a.c + a.w;
// a small seeded random: each project's cluster its own, and the same on every visit
const seeded = (s: number) => () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };

/* One page's windows, a client to each, in its order: the first across four panes, the rest a pane or
   two (two side by side for a long name). Each goes beside one already there (most often along the
   floor, as a lit stretch runs), above or below one, or a pane clear of one; within a few panes across
   and three floors. `low`: none below the first (the first page, which the WORK sign stands under).
   Returned from the cluster's own corner: column 0, row 0 its lowest */
function cluster(k: number, names: string[], low: boolean) {
  const rnd = seeded(101 + k * 7919);
  const SPREAD_W = names.length > 5 ? 6 : 5;
  const panes: Pane[] = [{ c: 0, r: 0, w: 2, h: 2 }];
  for (let i = 1; i < names.length; i++) {
    const shape: [number, number] = names[i].length > LONG ? [2, 1] : SHAPES[Math.floor(rnd() * SHAPES.length)];
    for (const [w, h] of [shape, [1, 1]]) {
      const cands: { p: Pane; wt: number }[] = [];
      for (let r = low ? 0 : -SPREAD_H; r <= SPREAD_H; r++) for (let c = -SPREAD_W; c <= SPREAD_W; c++) {
        const p = { c, r, w, h };
        if (panes.some((q) => hits(p, q))) continue;
        const all = [...panes, p];
        if (Math.max(...all.map((q) => q.c + q.w)) - Math.min(...all.map((q) => q.c)) > SPREAD_W) continue;
        if (Math.max(...all.map((q) => q.r + q.h)) - Math.min(...all.map((q) => q.r)) > SPREAD_H) continue;
        const wt = panes.reduce((m, q) => Math.max(m, sideBySide(p, q) ? 4 : stacked(p, q) ? 2 : hits(p, q, 1) ? 1 : 0), 0);
        if (wt) cands.push({ p, wt });
      }
      if (!cands.length) continue; // (no room for that shape: a single pane)
      let x = rnd() * cands.reduce((s, e) => s + e.wt, 0);
      panes.push((cands.find((e) => (x -= e.wt) < 0) ?? cands[cands.length - 1]).p);
      break;
    }
  }
  const c0 = Math.min(...panes.map((q) => q.c)), r0 = Math.min(...panes.map((q) => q.r));
  panes.forEach((q) => { q.c -= c0; q.r -= r0; });
  return { panes, w: Math.max(...panes.map((q) => q.c + q.w)), h: Math.max(...panes.map((q) => q.r + q.h)) };
}

const facadeVert = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;
/* the city's own facade (facade.ts) and its haze and dimming (city.ts: cityLight), called as the city
   model calls them for this building (city.ts: modelFragment) */
const facadeFrag = FACADE_GLSL + ROOF_GLSL + /* glsl */ `
  uniform float uDim, uGround, uBuildingH, uUv1y;
  uniform vec3 uCam, uNormal;
  varying vec3 vWorld;
  void main() {
    // its material and seed, from the number the model carries for it, read as modelVertex reads it
    float ms = 1.0 - uUv1y;
    float mat = floor(ms + 0.001), seed = fract(ms) / 0.9;
    vec3 n = uNormal, view = normalize(uCam - vWorld);
    float u = abs(n.x) > abs(n.z) ? vWorld.z : vWorld.x;
    // (the tint is a stone's or a brick's: a glass wall has none)
    vec3 col = facade(vWorld, n, view, mat, vec3(0.1, 0.12, 0.16), seed, u + ${U0.toFixed(1)}, 10000.0, vWorld.y - uGround, uBuildingH, uGround);
    gl_FragColor = vec4(cityLight(col, fGlow, distance(vWorld, uCam), uDim), 1.0);
  }
`;

export type Box = { x0: number; x1: number; z0: number; z1: number; y0: number; h: number };

export function createWorkTower(opts: {
  box: Box;
  pages: { clients: { name: string; note?: string }[]; colors: [string, string] }[]; // the work's pages (content/workPages.ts)
  ground: number; // the city's ground (the facade's floors are counted from it)
  building: { h: number; uv1y: number }; // the model's building: its whole height, and the number its material and seed are read from (its uv1)
  light?: Record<string, THREE.IUniform>; // the city's light (city.ts: its buildings' uniforms), so the tower is lit, dimmed and hazed as they are
}) {
  const { box } = opts;
  const n = opts.pages.length;
  const group = new THREE.Group();
  const grow = 0.03; // a hair outside the building's own walls
  const W = box.x1 - box.x0 + grow * 2, Dp = box.z1 - box.z0 + grow * 2, H = box.h + grow;
  group.position.set((box.x0 + box.x1) / 2, box.y0, box.z1 + grow); // the foot of the front face
  const foot = box.y0 - opts.ground; // its foot above the ground: the facade's storeys count from the ground

  /* the city's light, shared: what it doesn't have (none, without the city) the tower keeps for itself */
  const L = opts.light ?? {};
  const own = { ...lightingUniforms(), uTime: { value: 0 }, uDim: { value: 1 } };
  const light = Object.fromEntries(Object.entries(own).map(([k, v]) => [k, L[k] ?? v])) as typeof own;
  const ownTime = !L.uTime, ownDim = !L.uDim;
  const camPos = { value: new THREE.Vector3() };

  /* which face each page is on, in order round the building: front, right, back, left, front …
     It goes all the way round and ends on the front again, so the way out to the contact is the same
     front view the way in was; where there are more pages than turns, the camera stays on a face for
     a page or two. Faces: 0 front (+z), 1 right (+x), 2 back, 3 left. */
  const turns = Math.floor((n - 1) / 4) * 4, stays = n - 1 - turns;
  const faceOf: number[] = [0];
  for (let k = 1, f = 0, stayed = 0; k < n; k++) {
    const due = Math.round(((k) * stays) / Math.max(1, n - 1)) > stayed; // spread the stays along the way
    if (due && stayed < stays) stayed++; else f = (f + 1) % 4;
    faceOf.push(f);
  }
  const FACES = [
    { width: W, at: new THREE.Vector3(0, 0, 0), rotY: 0 },
    { width: Dp, at: new THREE.Vector3(W / 2, 0, -Dp / 2), rotY: Math.PI / 2 },
    { width: W, at: new THREE.Vector3(0, 0, -Dp), rotY: Math.PI },
    { width: Dp, at: new THREE.Vector3(-W / 2, 0, -Dp / 2), rotY: -Math.PI / 2 },
  ];
  const normals = FACES.map((F) => new THREE.Vector3(Math.sin(F.rotY), 0, Math.cos(F.rotY)));
  // the face's own across, in the world (its x): the way the screen's right runs, square on to it
  const rights = FACES.map((F) => new THREE.Vector3(Math.cos(F.rotY), 0, -Math.sin(F.rotY)));
  /* each face's grid, as the facade draws it: its u is the world's x (front, back) or z (the sides),
     running with the face's x or against it (s); the whole bays on it, one clear of each corner */
  const grids = FACES.map((F, fi) => {
    const r = rights[fi], alongX = Math.abs(r.x) > 0.5;
    const s = alongX ? r.x : r.z;
    const mid = alongX ? group.position.x + F.at.x : group.position.z + F.at.z;
    return { s, mid, c0: Math.ceil((mid - F.width / 2 + U0) / BAY) + 1, c1: Math.floor((mid + F.width / 2 + U0) / BAY) - 2 };
  });
  // a run of panes (cells c.., r.., w across, h up) on a face: its glass, mullion to mullion, in the face's own frame
  const paneRect = (fi: number, c: number, r: number, w: number, h: number) => {
    const g = grids[fi];
    const xa = ((c + MULL_X) * BAY - U0 - g.mid) * g.s, xb = ((c + w - MULL_X) * BAY - U0 - g.mid) * g.s;
    const ya = (r + MULL_Y) * FLOOR - foot, yb = (r + h - MULL_Y) * FLOOR - foot;
    return { x: (xa + xb) / 2, y: (ya + yb) / 2, w: Math.abs(xb - xa), h: yb - ya };
  };

  /* ---- the sign at its foot (drawn below): its size first, as the first page's windows stand
     clear above it ---- */
  const SIGN_CW = 1024, SIGN_CH = 200;
  const SIGN_W = W * 1.8, SIGN_H = SIGN_W * (SIGN_CH / SIGN_CW), SIGN_LIFT = 0.08;

  /* ---- where each page's windows are: the clusters spread up the building, floors apart, the first
     just clear of the sign, the last a floor under the roof; across each face somewhere different,
     never at a corner ---- */
  const rowFirst = Math.ceil(foot / FLOOR), rowLast = Math.floor((foot + H) / FLOOR) - 1;
  const rowLow = Math.ceil((SIGN_LIFT + SIGN_H + 0.04 + foot) / FLOOR - MULL_Y), rowHigh = rowLast - SPREAD_H;
  const fract = (x: number) => x - Math.floor(x);
  const pages = opts.pages.map((pg, k) => {
    const fi = faceOf[k], g = grids[fi], cl = cluster(k, pg.clients.map((c) => c.name), k === 0);
    const col = g.c0 + Math.round(Math.max(0, g.c1 - g.c0 + 1 - cl.w) * fract(0.3 + k * 0.618034));
    const row = Math.max(rowFirst, rowLow + Math.round((k * (rowHigh - rowLow)) / Math.max(1, n - 1)));
    const panes = cl.panes.map((q) => ({ ...q, c: col + q.c, r: row + q.r }));
    return { fi, panes, box: paneRect(fi, col, row, cl.w, cl.h) };
  });

  const faces: { mesh: THREE.Mesh }[] = [];
  FACES.forEach((F, fi) => {
    const u = {
      ...light,
      uCam: camPos,
      uNormal: { value: normals[fi] },
      uGround: { value: opts.ground },
      uBuildingH: { value: opts.building.h },
      uUv1y: { value: opts.building.uv1y },
    };
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(F.width, H).translate(0, H / 2, 0),
      new THREE.ShaderMaterial({ vertexShader: facadeVert, fragmentShader: facadeFrag, uniforms: u }),
    );
    mesh.position.copy(F.at);
    mesh.rotation.y = F.rotY;
    group.add(mesh);
    faces.push({ mesh });
  });
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(W, Dp), new THREE.MeshBasicMaterial({ color: '#05050a' }));
  roof.rotation.x = -Math.PI / 2;
  roof.position.set(0, H, -Dp / 2);
  group.add(roof);

  /* the windows: on the glass of their panes (the curtain wall's mullions frame them), tinted with the
     page's lighter colour, each a little brighter or dimmer than the next, as the lit panes round them are */
  const geos = new Map<string, THREE.PlaneGeometry>();
  pages.forEach((p, k) => {
    const rnd = seeded(7 + k * 4513);
    const tint = new THREE.Color(opts.pages[k].colors[1]).multiplyScalar(0.9);
    p.panes.forEach((q, i) => {
      const at = paneRect(p.fi, q.c, q.r, q.w, q.h), client = opts.pages[k].clients[i];
      const shape = `${q.w}x${q.h}`;
      // (a hair over the glass's own edge: a lit room under it showed as a bright line round it)
      if (!geos.has(shape)) geos.set(shape, new THREE.PlaneGeometry(at.w + 0.006, at.h + 0.006));
      const map = placeholderTexture(client.name, client.note ?? 'Placeholder', at.w / at.h, q.w * q.h);
      const glass = new THREE.Mesh(geos.get(shape)!, new THREE.MeshBasicMaterial({ map, color: tint.clone().multiplyScalar(0.8 + 0.2 * rnd()), toneMapped: false }));
      glass.position.set(at.x, at.y, 0.006);
      faces[p.fi].mesh.add(glass);
    });
  });

  /* ---- the sign at its foot: WORK, in the studio's neon, a hoarding standing in front of the
     building on its podium, facing the way the camera comes. The panel is the building's own dark
     with a hairline of violet round it; the word is white tubes over a violet glow. Wide and low:
     it stays under the first page's windows, and the camera flying in to them passes over it. ---- */
  const signCanvas = document.createElement('canvas');
  signCanvas.width = SIGN_CW; signCanvas.height = SIGN_CH;
  const signTex = new THREE.CanvasTexture(signCanvas);
  signTex.colorSpace = THREE.SRGBColorSpace;
  signTex.anisotropy = 4;
  const drawSign = () => {
    const g = signCanvas.getContext('2d')!;
    const sw = signCanvas.width, sh = signCanvas.height;
    g.clearRect(0, 0, sw, sh);
    g.fillStyle = '#07060e'; g.fillRect(0, 0, sw, sh);
    g.strokeStyle = 'rgba(196, 92, 255, 0.85)'; g.lineWidth = 6; g.strokeRect(16, 16, sw - 32, sh - 32);
    // the display face, as the page has it (next/font names it; the plain name if that isn't there yet)
    const fam = (typeof getComputedStyle === 'function' && getComputedStyle(document.documentElement).getPropertyValue('--f-display').trim()) || '"Bricolage Grotesque"';
    g.font = `800 158px ${fam}, "Inter Tight", system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = '#c45cff'; g.shadowBlur = 40; g.fillStyle = '#c45cff';
    g.fillText('WORK', sw / 2, sh / 2 + 8);
    g.shadowBlur = 12; g.fillStyle = '#fff4ff';
    g.fillText('WORK', sw / 2, sh / 2 + 8);
    signTex.needsUpdate = true;
  };
  drawSign();
  // drawn again once the page's fonts are in, so the word is set in the display face
  if (typeof document !== 'undefined' && document.fonts?.ready) document.fonts.ready.then(drawSign).catch(() => {});
  // nearly twice the building's width, standing a little way out from its front on short legs
  const SIGN_Y = SIGN_LIFT + SIGN_H / 2, SIGN_Z = 1.3; // out in front of the face (z runs out of the wall)
  const signMat = new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false, color: new THREE.Color(0.9, 0.9, 0.9) });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(SIGN_W, SIGN_H), signMat);
  sign.position.set(0, SIGN_Y, SIGN_Z);
  group.add(sign);
  // its steel: a slab behind the panel, and legs down to the podium
  const steel = new THREE.MeshBasicMaterial({ color: '#15141f' });
  const signBack = new THREE.Mesh(new THREE.BoxGeometry(SIGN_W + 0.08, SIGN_H + 0.08, 0.08), steel);
  signBack.position.set(0, SIGN_Y, SIGN_Z - 0.05);
  group.add(signBack);
  for (const sx of [-0.42, 0.42, -0.14, 0.14]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, SIGN_LIFT + 0.04, 0.06), steel);
    leg.position.set(sx * SIGN_W, SIGN_LIFT / 2, SIGN_Z - 0.05);
    group.add(leg);
  }

  /* ---- where things are ---- */
  const normal = normals[0];
  const normalOf = (k: number) => normals[faceOf[k]];
  // the middle of a page's cluster (its windows' outer edges), in its face's own frame and in the world
  const blockLocal = (k: number) => { const b = pages[k].box; return new THREE.Vector3(b.x, b.y, 0.002); };
  const blockWorld = (k: number, out = new THREE.Vector3()) => { group.updateMatrixWorld(); return out.copy(blockLocal(k)).applyMatrix4(faces[faceOf[k]].mesh.matrixWorld); };
  const corner = new THREE.Vector3(), toCam = new THREE.Vector3(), wc = new THREE.Vector3(), fwd = new THREE.Vector3();
  /* a page's cluster on screen, in CSS pixels (x…, and again as b…); face: how square on to the facade
     the camera looks (1 straight on, when the cluster is a true rectangle on screen wherever it is in
     the frame: it is framed off the middle) */
  function screenRect(k: number, camera: THREE.Camera, out: { x: number; y: number; w: number; h: number; on: boolean; face?: number; bx?: number; by?: number; bw?: number; bh?: number }) {
    const c = blockLocal(k), b = pages[k].box, m = faces[faceOf[k]].mesh.matrixWorld;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, behind = false;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      corner.set(c.x + (sx * b.w) / 2, c.y + (sy * b.h) / 2, c.z).applyMatrix4(m).project(camera);
      if (corner.z > 1) behind = true;
      const x = (corner.x * 0.5 + 0.5) * innerWidth, y = (-corner.y * 0.5 + 0.5) * innerHeight;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    out.x = out.bx = x0; out.y = out.by = y0; out.w = out.bw = x1 - x0; out.h = out.bh = y1 - y0;
    wc.copy(c).applyMatrix4(m);
    camera.getWorldDirection(fwd);
    out.face = -fwd.dot(normalOf(k));
    out.on = !behind && toCam.copy(camera.position).sub(wc).dot(normalOf(k)) > 0;
  }

  function update(time: number, camera: THREE.Camera, dim: number) {
    group.updateMatrixWorld();
    camPos.value.copy(camera.position);
    // (the city's own clock and dimming, when it shares them: then its frame sets them)
    if (ownTime) light.uTime.value = time;
    if (ownDim) light.uDim.value = dim;
    // the sign dims with the building, never all the way: it is lit from within
    signMat.color.setScalar(0.5 + 0.35 * dim);
  }

  group.updateMatrixWorld();
  return {
    group, update, screenRect, normal, normalOf, faceOf, count: n,
    // where the camera looks at a page from: its cluster's middle and size; and the way across its face
    blockWorld, blockOf: (k: number) => pages[k].box, rightOf: (k: number) => rights[faceOf[k]],
    centre: () => new THREE.Vector3(0, H * 0.5, 0).applyMatrix4(group.matrixWorld),
    height: H, width: W,
    dims: { cellH: FLOOR },
    // the building's own axis, on the ground
    axis: () => new THREE.Vector3(0, 0, -Dp / 2).applyMatrix4(group.matrixWorld),
    depth: Dp,
  };
}
