import * as THREE from 'three';
import { isMobile, lean } from './config';

/* =========================================================
   The billboard. The landing you first see — DIZRUPT on black
   snow — is this board, seen from so close it fills the screen.
   Scroll and the camera pulls back to show it standing on a
   tower in the middle of the city.

   So the swap is invisible, the board copies the page: each
   letter and each word of the line under it is drawn where the
   page has laid it out, scaled from the screen to the board.
   ========================================================= */
export const BOARD_HEIGHT = 4;

export function createBillboard(center: THREE.Vector3, normal: THREE.Vector3) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;

  const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, transparent: true });
  /* Everything that moves on the board is drawn by the GPU as the board is shown, over a canvas that
     holds the type at rest and is drawn (and sent to the GPU) once, again only when the layout changes.
     Drawn into the canvas, it changed on every redraw and was painted and sent whole: with its snow 30
     times a second, then with the Z tearing 15 times a second for a quarter of the time. On an Intel
     Mac's Safari each sending was 10-15ms, two or three times the rest of the frame.
     Each as the canvas did it, in its colours (the canvas's own, sRGB, back to the picture's at the end):
     - the snow, screened over at a tenth, a fresh roll at most 30 times a second (uSnowT), in 200
       coarse cells across;
     - the Z tearing (draw(): tear): the letter at rest taken out, and drawn again jumped (uJ), with a
       red and a blue copy of it thrown apart (uR, uB) and screened in under it, and a band of it lost
       (uBand: from its top, in its size, and how deep);
     - the board losing the signal (draw(): lost): copies of it shifted either way (uSp), turned red and
       blue by the filters the canvas used, screened over at 0.55; and up to four bands of rows slipped
       sideways (uBands: their rows and the shift);
     - the scanlines as on the page, a line a screen pixel every three (the board is the screen's height:
       uLines), held still as the page's are, taken at their share of each pixel so they never shimmer
       as the board goes small.
     Positions are the canvas's pixels (uSize), y down, as it was drawn */
  const fx = {
    uSnowT: { value: 0 }, uSnowGrid: { value: new THREE.Vector2(200, 112) }, uLines: { value: innerHeight }, uSize: { value: new THREE.Vector2(1, 1) },
    uZ: { value: new THREE.Vector4(0, 0, 0, 0) }, uZTop: { value: 0 }, uFs: { value: 100 },
    uTear: { value: 0 }, uJ: { value: new THREE.Vector2() }, uR: { value: new THREE.Vector2() }, uB: { value: new THREE.Vector2() }, uBand: { value: new THREE.Vector2() },
    uLost: { value: 0 }, uSp: { value: 0 }, uBands: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
  };
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, fx);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>
uniform float uSnowT, uLines, uZTop, uFs, uTear, uLost, uSp;
uniform vec2 uSnowGrid, uSize, uJ, uR, uB, uBand;
uniform vec4 uZ, uBands[4];
float scanRun(float y) { return floor(y / 3.0) + min(mod(y, 3.0), 1.0); }
// the canvas at a pixel of it, in its own colours; black off its edges
vec3 boardAt(vec2 q) {
  if (q.x < 0.0 || q.y < 0.0 || q.x > uSize.x || q.y > uSize.y) return vec3(0.0);
  return sRGBTransferOETF(vec4(texture2D(map, vec2(q.x / uSize.x, 1.0 - q.y / uSize.y)).rgb, 1.0)).rgb;
}
bool inZ(vec2 q) { return q.x >= uZ.x && q.x <= uZ.z && q.y >= uZ.y && q.y <= uZ.w; }
// how much of the Z (at rest) covers a pixel: its colour is #a310e7, so its blue over black is 0.906 of it
float zAt(vec2 q) { return inZ(q) ? clamp(boardAt(q).b / 0.906, 0.0, 1.0) : 0.0; }
vec3 screenIn(vec3 c, vec3 s) { return 1.0 - (1.0 - c) * (1.0 - s); }
// the board as drawn, the Z torn if it is
vec3 torn(vec2 q) {
  vec3 c = boardAt(q);
  if (uTear < 0.5 || q.x < uZ.x - uFs || q.x > uZ.z + uFs || q.y < uZ.y - uFs || q.y > uZ.w + uFs) return c;
  if (inZ(q)) c = vec3(0.0);
  c = screenIn(c, zAt(q - uJ - uR) * vec3(1.0, 0.176, 0.31));
  c = screenIn(c, zAt(q - uJ - uB) * vec3(0.184, 0.42, 1.0));
  vec2 s = q - uJ;
  float rel = (s.y - uZTop) / uFs;
  float kept = uBand.y > 0.0 && rel > uBand.x && rel < uBand.x + uBand.y ? 0.0 : 1.0;
  return mix(c, vec3(0.639, 0.063, 0.906), zAt(s) * kept);
}
vec3 rows3(vec3 a, vec3 b, vec3 c, vec3 v) { return clamp(vec3(dot(a, v), dot(b, v), dot(c, v)), 0.0, 1.0); }
// sepia(1) saturate(8) hue-rotate(deg), as the canvas's filter has them, each step clamped
vec3 tint(vec3 v, float deg) {
  v = rows3(vec3(0.393, 0.769, 0.189), vec3(0.349, 0.686, 0.168), vec3(0.272, 0.534, 0.131), v);
  v = rows3(vec3(0.213 + 0.787 * 8.0, 0.715 - 0.715 * 8.0, 0.072 - 0.072 * 8.0), vec3(0.213 - 0.213 * 8.0, 0.715 + 0.285 * 8.0, 0.072 - 0.072 * 8.0), vec3(0.213 - 0.213 * 8.0, 0.715 - 0.715 * 8.0, 0.072 + 0.928 * 8.0), v);
  float k = cos(radians(deg)), n = sin(radians(deg));
  return rows3(vec3(0.213 + k * 0.787 - n * 0.213, 0.715 - k * 0.715 - n * 0.715, 0.072 - k * 0.072 + n * 0.928),
               vec3(0.213 - k * 0.213 + n * 0.143, 0.715 + k * 0.285 + n * 0.140, 0.072 - k * 0.072 - n * 0.283),
               vec3(0.213 - k * 0.213 - n * 0.787, 0.715 - k * 0.715 + n * 0.715, 0.072 + k * 0.928 + n * 0.072), v);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  {
    vec2 p = vec2(vMapUv.x, 1.0 - vMapUv.y) * uSize;
    vec3 c = torn(p);
    if (uLost > 0.5) {
      float dx = 0.0; bool slipped = false;
      for (int i = 0; i < 4; i++) { vec4 b = uBands[i]; if (b.w > 0.5 && p.y >= b.x && p.y < b.y && p.x - b.z >= 0.0 && p.x - b.z <= uSize.x) { slipped = true; dx = b.z; } }
      if (slipped) c = torn(p - vec2(dx, 0.0));
      else {
        c = screenIn(c, 0.55 * tint(torn(p - vec2(uSp, 0.0)), -50.0));
        c = screenIn(c, 0.55 * tint(torn(p + vec2(uSp, 0.0)), 180.0));
      }
    }
    vec2 cell = floor(vMapUv * uSnowGrid);
    float n = fract(sin(dot(cell, vec2(12.9898, 78.233)) + mod(uSnowT, 97.0) * 1.618) * 43758.5453);
    c = screenIn(c, vec3(0.1 * n));
    float y = (1.0 - vMapUv.y) * uLines, w = max(fwidth(y), 1e-3);
    c *= 1.0 - 0.17 * clamp((scanRun(y + w * 0.5) - scanRun(y - w * 0.5)) / w, 0.0, 1.0);
    diffuseColor.rgb = diffuse * sRGBTransferEOTF(vec4(c, 1.0)).rgb;
  }`);
  };
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  const group = new THREE.Group();
  group.add(plane);
  group.position.copy(center);
  group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal.clone().normalize());

  // the frame round it: a lit edge and two legs down to the roof
  const framePts: number[] = [];
  const frameGeo = new THREE.BufferGeometry();
  const frame = new THREE.Points(
    frameGeo,
    new THREE.PointsMaterial({ color: '#b98bff', size: 0.05, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  group.add(frame);

  type Glyph = { text: string; x: number; y: number; font: string; color: string; flip?: boolean };
  let glyphs: Glyph[] = [];
  let aspect = 1;
  // the layout's version (draw: the canvas is drawn again when it changes), and a font arriving late is a change
  let layoutNo = 0, laidOut = '';
  document.fonts?.addEventListener?.('loadingdone', () => layoutNo++);

  // read the landing's layout off the page, as fractions of the screen
  function measure() {
    aspect = innerWidth / innerHeight;
    /* the board is drawn afresh and sent to the GPU whole whenever its type changes: a phone's no sharper
       than the picture it fills (a phone's screen at up to 2x, a quarter of a 1600-wide board stood on end) */
    /* a lean computer's is 1024 across: about what its picture is drawn at (0.75x to 1x of the page), and
       under half the pixels to draw and send of a 1600 */
    const W = lean ? Math.min(isMobile ? 1600 : 1024, Math.round(innerWidth * Math.min(2, devicePixelRatio))) : 1600;
    const H = Math.round(W / aspect);
    // (set only when it changes: setting a canvas's size, even to the same, throws its picture away)
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    fx.uSnowGrid.value.set(200, Math.max(1, Math.round(200 / aspect)));
    fx.uLines.value = innerHeight;
    const k = W / innerWidth;
    /* Measured against the landing's own frame, not the window: once you have scrolled on, the
       landing sits above the screen, and reading it against the window put every letter off the
       board — which is why it went blank. */
    const pin = document.querySelector('.intro-pin')?.getBoundingClientRect();
    const ox = pin?.left ?? 0, oy = pin?.top ?? 0;
    if (pin && pin.height < 10) return; // not laid out: keep what we have
    glyphs = [];
    /* Layout positions, not on-screen ones: the letters are forever animating (arriving, the Z
       tearing), and reading their transformed boxes caught them mid-move and scattered the word.
       Offsets ignore transforms, so the board always gets the word as it rests. */
    const pinEl = document.querySelector<HTMLElement>('.intro-pin');
    const offset = (el: HTMLElement) => {
      let x = 0, y = 0, e: HTMLElement | null = el;
      while (e && e !== pinEl) { x += e.offsetLeft; y += e.offsetTop; e = e.offsetParent as HTMLElement | null; }
      return { x, y };
    };
    document.querySelectorAll<HTMLElement>('#intro-word .char').forEach((el) => {
      const o = offset(el);
      const r = { left: o.x + ox, top: o.y + oy, width: el.offsetWidth };
      const cs = getComputedStyle(el);
      const flip = !!el.closest('.flip');
      glyphs.push({
        text: el.dataset.char ?? el.textContent ?? '',
        x: (r.left - ox + r.width / 2) * k,
        y: (r.top - oy) * k,
        font: `${cs.fontWeight} ${parseFloat(cs.fontSize) * k}px ${cs.fontFamily}`,
        color: flip ? '#a310e7' : '#ffffff',
        flip,
      });
    });
    const tag = document.querySelector<HTMLElement>('.intro-tag');
    const node = tag?.firstChild;
    if (tag && node && node.nodeType === Node.TEXT_NODE) {
      const cs = getComputedStyle(tag);
      const text = node.textContent ?? '';
      const range = document.createRange();
      let i = 0;
      for (const word of text.split(' ')) {
        range.setStart(node, i);
        range.setEnd(node, i + word.length);
        const r = range.getBoundingClientRect();
        glyphs.push({ text: word, x: (r.left - ox + r.width / 2) * k, y: (r.top - oy) * k, font: `${cs.fontWeight} ${parseFloat(cs.fontSize) * k}px ${cs.fontFamily}`, color: 'rgba(255,255,255,0.55)' });
        i += word.length + 1;
      }
    }
    const laid = JSON.stringify(glyphs);
    if (laid !== laidOut) { laidOut = laid; layoutNo++; }
    plane.scale.set(BOARD_HEIGHT * aspect, BOARD_HEIGHT, 1);
    // the frame follows the board's size
    framePts.length = 0;
    const w = (BOARD_HEIGHT * aspect) / 2 + 0.06, h = BOARD_HEIGHT / 2 + 0.06;
    const edge = (x0: number, y0: number, x1: number, y1: number) => {
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.02);
      for (let j = 0; j <= n; j++) framePts.push(x0 + ((x1 - x0) * j) / n, y0 + ((y1 - y0) * j) / n, -0.02);
    };
    edge(-w, -h, w, -h); edge(w, -h, w, h); edge(w, h, -w, h); edge(-w, h, -w, -h);
    for (const x of [-w * 0.55, w * 0.55]) for (let y = -h; y > -h - 2.4; y -= 0.03) framePts.push(x, y, -0.15);
    frameGeo.setAttribute('position', new THREE.Float32BufferAttribute(framePts, 3));
    frameGeo.computeBoundingSphere();
  }

  let frameNo = 0;
  let boardNext = 3, boardUntil = 0;
  let nextBurst = 0;
  let burstUntil = 0;
  let tearing = false, rolled = false; // (rolled: this burst has its own tear yet, not the last one's)
  // what the canvas holds: drawn again (and sent to the GPU) only when this changes
  let drawnAs = '';
  // text: false while the landing's own DOM word is up, so the cursor's hole in the veil shows
  // snow and not a second, slightly offset DIZRUPT behind the real one
  function draw(time: number, text = true) {
    fx.uSnowT.value = Math.floor(time * 30); // (the snow: its own roll, in the shader)
    if (frameNo++ % 2) return;
    const W = canvas.width, H = canvas.height;
    const z = glyphs.find((g) => g.flip);
    const fs = Math.max(8, parseFloat(z?.font.split(' ')[1] ?? '100'));
    /* The Z never stops losing the signal, the same fault it runs on the landing: every so often,
       at an interval rolled fresh each time, it tears for a few held steps — the three colour
       channels thrown apart by different amounts, the letter jumping, a band of it dropping out.
       (Drawn by the shader: its rolls go to it.) */
    if (time > nextBurst) {
      burstUntil = time + 0.2 + Math.random() * 0.3;
      nextBurst = burstUntil + 0.7 + Math.random() * 0.8;
    }
    tearing = text && !!z && time < burstUntil;
    if (!tearing) rolled = false;
    if (tearing && frameNo % 4 < 2) {
      rolled = true;
      const spread = fs * (0.05 + Math.random() * 0.2);
      fx.uJ.value.set((Math.random() - 0.5) * fs * 0.16, (Math.random() - 0.5) * fs * 0.06);
      // (the copies were drawn in the letter's mirrored frame: across, the other way)
      fx.uR.value.set(-(Math.random() - 0.5) * spread * 2, (Math.random() - 0.5) * fs * 0.08);
      fx.uB.value.set(-(Math.random() - 0.5) * spread * 2.4, (Math.random() - 0.5) * fs * 0.08);
      if (Math.random() < 0.35) fx.uBand.value.set(Math.random() * 0.55, 0.1 + Math.random() * 0.3);
      else fx.uBand.value.set(0, 0);
    }
    fx.uTear.value = tearing && rolled ? 1 : 0;
    /* Now and then the whole board loses the signal: the picture is copied back over itself in red
       and blue, pulled apart, and bands of it slip sideways, for a few held frames. */
    if (time > boardNext) { boardUntil = time + 0.18 + Math.random() * 0.25; boardNext = boardUntil + 2 + Math.random() * 4; }
    const lost = time < boardUntil;
    group.position.x = lost ? center.x + (Math.random() - 0.5) * 0.15 : center.x;
    // (with no type on it, the board is black: nothing to copy over itself)
    fx.uLost.value = lost && text ? 1 : 0;
    if (lost && text) {
      fx.uSp.value = W * (0.006 + Math.random() * 0.018);
      for (const b of fx.uBands.value) {
        const by = Math.random() * H, bh = H * (0.03 + Math.random() * 0.1);
        b.set(by, by + bh, (Math.random() - 0.5) * W * 0.08, Math.random() < 0.5 ? 0 : 1);
      }
    }
    // the canvas: the type at rest, drawn only when the layout (or whether it shows) has changed
    const as = `${W}x${H} ${layoutNo} ${text}`;
    if (as === drawnAs) return;
    drawnAs = as;
    fx.uSize.value.set(W, H);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const g of text ? glyphs : []) {
      ctx.font = g.font;
      ctx.fillStyle = g.color;
      if (g.flip) {
        ctx.save();
        ctx.translate(g.x, g.y);
        ctx.scale(-1, 1);
        ctx.fillText(g.text, 0, 0);
        ctx.restore();
        /* where the Z is, for the shader to tear it: its advance across, and its ink down (to the pixel:
           the line under the word starts close beneath it, and anything inside is taken for the Z) */
        const m = ctx.measureText(g.text), w = m.width;
        fx.uZ.value.set(g.x - w / 2, g.y - m.actualBoundingBoxAscent - 1, g.x + w / 2, g.y + m.actualBoundingBoxDescent + 1);
        fx.uZTop.value = g.y;
        fx.uFs.value = fs;
      } else ctx.fillText(g.text, g.x, g.y);
    }
    texture.needsUpdate = true;
  }

  /** The camera distance at which the board exactly fills a view of this field of view. */
  const fillDistance = (fov: number) => BOARD_HEIGHT / 2 / Math.tan(THREE.MathUtils.degToRad(fov / 2));

  return { group, plane, measure, draw, fillDistance, material };
}
