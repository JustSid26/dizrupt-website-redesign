import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAMERA_Z, COUNT, GPU, GPU_MS, MAX_PIXEL_RATIO, PIXEL_RATIO, TIER, TIER_WHY, isMobile, lean, reducedMotion } from './config';
import { ParticleField } from './field';
import { BUST_DROP, BUST_HEIGHT, loadMascot } from './mascot';
import { createIndex } from './spiral';
import { createWindowField } from './windowField';
import { createAtmosphere } from './atmosphere';
import { createCity } from './city';
import { BOARD_HEIGHT, createBillboard } from './billboard';
import { createMascotLine, particleBuilder, trainShape } from './mascotLine';
import { signals } from '@/lib/signals';
import { clients, slugOf, type Project } from '@/content/projects';
import { WORK_PAGES } from '@/content/workPages';
import { SOLUTIONS } from '@/content/solutions';
import { BANNERS } from '@/content/banners';
import { SOCIALS } from '@/content/socials';
import { site } from '@/content/site';
import { createAiWorld, type AiWorld } from './ai/world';
import { createTransitionPass } from './ai/transition';
import { createWorkTower } from './workTower';
import { breathe, compileFor, drawAll } from './warm';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { isPhoneLayout } from '@/lib/layout';
import { ENGINE_TIMEOUT_MS } from '@/lib/webgl';
import { engineFile } from '@/lib/engineFiles';
import { workP, WORK_LEAD } from '@/lib/stops';

/* =========================================================
   The engine: one canvas behind the whole site.

   Nothing in here decides where you are. The page's scroll writes
   signals (lib/signals.ts) and every frame the director reads them
   and works out what the particles should be — the mascot on the
   landing, a solution's model, the project cards, the mascot again
   at contact — and eases everything there. Scroll back and it all
   runs backwards, because it is all derived from where you are.
   ========================================================= */
export type EngineOptions = {
  canvas: HTMLCanvasElement;
  indexLayer: HTMLElement; // where the spiral's hit areas and labels are placed
  onOpenProject: (slug: string, card: HTMLElement | null) => void; // card: the clicked card's hit area, on screen
};

const MASCOT_COLORS: [string, string] = ['#c9b8ff', '#6f4dff'];
// he himself a deeper purple than the shapes he comes apart into (the count, his train): a lit figure, not a pale one,
// little green in either, so that where his points pile up and the glow spreads them he stays purple, not lilac
const MASCOT_DEEP: [string, string] = ['#9a5cff', '#6424f0'];
const CASE_SHIFT = 2.35;
const MENU_SHIFT = 2.95;
const HEAD_TURN = 1.9; // reading the count: slow, and it takes a moment to get going
const HEAD_TRACK = 4.5; // following the cursor: near enough immediate

const damp = (a: number, b: number, lambda: number, dt: number) => a + (b - a) * (1 - Math.exp(-lambda * dt));
const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
const smooth = (a: number, b: number, t: number) => {
  const x = clamp01((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};

export async function createEngine({ canvas, indexLayer, onOpenProject }: EngineOptions) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  /* a lean computer's picture is lifted as it goes to the screen (the output pass: nothing extra to draw).
     Its scene is a phone's, lit for a phone's small bright screen, and on a laptop's it reads dull; more
     so without the glow (?glow=off), so it is lifted further then (frame(), below). A phone keeps the
     light it was tuned in */
  const lift = lean && !isMobile;
  // (and the page's own grain, laid over the whole picture on every frame, goes: globals.css, html.lean)
  document.documentElement.classList.toggle('lean', lift);
  /* Lifted through a filmic curve, not a straight one: a straight lift clips every light to a flat
     white square at the top; the curve lets them burn bright and roll off, with more colour in them,
     and the dark of the city stays dark. (?tone=linear and ?exp=1.6 to compare, while tuning) */
  const tuneQ = new URLSearchParams(location.search);
  const EXP = +(tuneQ.get('exp') ?? 0) || 0;
  const liftExp = (withGlow: boolean) => EXP || (withGlow ? 1.25 : 2.2); // (the glow supplies the light where it is on: the lift there only matches the full picture)
  const CITY_TONE = tuneQ.get('tone') === 'linear' ? THREE.LinearToneMapping : THREE.ACESFilmicToneMapping;
  if (lift) {
    renderer.toneMapping = CITY_TONE;
    renderer.toneMappingExposure = liftExp(true);
  }
  /* How bright the picture is (tuned by eye with a slider, 27 Nov 2026): the city at half what it was, and
     him in it at 0.4. The whole picture goes out at CITY_BRIGHT as it goes to the screen (the output pass:
     nothing extra to draw; a lean computer's lift is scaled by it); his own light is taken down by the
     rest (MASCOT_BRIGHT / CITY_BRIGHT), and the other shapes his points make (the numbers, the train) are
     lifted back to their own (uGain, below). The welcome board, while it fills the screen at the start,
     and the AI world keep theirs: the picture eases to them (frame(), bright). Computers only: a phone's
     picture is as it was. A full computer's picture goes out through a straight curve, which at 1 is the
     same picture as none (frame()) */
  const CITY_BRIGHT = isMobile ? 1 : 0.5, MASCOT_BRIGHT = isMobile ? 1 : 0.4;
  let bright = CITY_BRIGHT, liftNow = liftExp(true), fieldGain = 1;
  if (!lift && !isMobile) renderer.toneMapping = THREE.LinearToneMapping;
  /* the picture's resolution: the device's own, capped (config.ts). A phone's cap is only a floor to
     start from: once the scene is built it is measured against the phone it is on (see the benchmark
     before `ready`), and a phone that can afford it draws at up to 1.5x (config.ts: MAX_PIXEL_RATIO) */
  let pixelRatio = PIXEL_RATIO;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.setClearColor(0x000000, 1);
  renderer.localClippingEnabled = true; // the station is revealed below its build line

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 400);
  camera.position.z = CAMERA_Z;

  const field = new ParticleField(pixelRatio);
  const u = field.uniforms;
  u.uBustHalf.value = BUST_HEIGHT / 2;
  scene.add(field.group);
  const points = field.points;

  const atmosphere = createAtmosphere({ scene, camera, colorA: u.uColorA.value, colorB: u.uColorB.value });
  atmosphere.gradient.visible = false; // the city's night sky is the backdrop now

  // the spiral of client cards (spiral.ts); clicking one presents it, then its case page opens
  let presentTimer = 0;
  let isolating = false, wasIsolating = false; // the work's tower standing alone, this frame and last
  const index = createIndex({
    projects: clients,
    scene,
    camera,
    isMobile,
    container: indexLayer,
    onSelect: (p: Project) => openCard(clients.indexOf(p)),
  });
  // a card opens: it faults, squares up in the middle of the screen, then its page grows out of it
  function openCard(n: number) {
    const p = clients[n];
    if (!p) return;
    index.fault(n, 340);
    triggerGlitch(320, 0.9);
    index.present(n);
    signals.presenting = n;
    clearTimeout(presentTimer);
    presentTimer = window.setTimeout(() => onOpenProject(slugOf(p), index.hit(n)), 520);
  }
  const windowField = createWindowField({ scene, count: COUNT, cardScale: index.cardScale });

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(innerWidth, innerHeight);
  const renderPass = new RenderPass(scene, camera);
  const direct = () => !(glow && glow.enabled) && !aiPass.enabled;
  composer.addPass(renderPass);
  /* the bloom: the soft glow round every light in the city, as it always was, on every computer. A phone
     goes without, as it always did, and the heart keeps a halo of its own there (below). It is drawn
     from a picture the page's own size (not the device's: its spread is the same at any resolution),
     on every computer (glowSize, below: half only once the picture itself is below 1x). The governor
     switches it off last of all on a computer whose graphics can't afford it (quality, below) */
  const glow = isMobile ? null : new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.22, 0.26);
  if (glow) composer.addPass(glow);
  let glowOn = !!glow && new URLSearchParams(location.search).get('glow') !== 'off', glowIn = 0; // (glowIn: the landing brings it in, below; ?glow=off to see it without)
  // the hand-over to the AI world: both pictures, one transition (ai/transition.ts)
  const aiPass = createTransitionPass();
  aiPass.enabled = false;
  aiPass.uniforms.uRes.value.set(innerWidth * pixelRatio, innerHeight * pixelRatio);
  /* The AI world is nearly black, and on a full computer the page's grain (globals.css), laid over it,
     raises its blacks to a dark grey: most of the light there is. A lean computer goes without the
     grain (a full-screen layer to put together every frame), and its AI world read as the lights gone
     out after the zoom into his heart; its blacks are raised as much here instead, for nothing */
  if (lift) aiPass.uniforms.uLift.value = 0.0016;
  composer.addPass(aiPass);
  composer.addPass(new OutputPass());
  /* Quality: a governor, on every device (a weak laptop is as likely to struggle as a phone). The
     picture is drawn at one of a few resolutions, from the one the benchmark (before `ready`) found
     the device can hold down to 1x. Whenever frames run late it
     steps down a notch; once frames have been comfortably quick for a good while it steps back up.
     So the phone settles, in each view, at the sharpest picture it can draw at full frame rate: the
     close-ups sharp, the whole city from the air a notch softer, never a stutter in either. A notch
     up that can't be held isn't tried again for a while (longer each time), so it never see-saws
     between the two, stuttering every time it goes up. Below 1x there is one more step: his points
     thinned (fewer drawn, each brighter: the same light), down to about half. */
  let qualityAt = 0, goodFor = 0, upAt = -1e9, holdUntil = 0, hold = 15000, thin = 1;
  // a computer's steady 30: the browser's or its graphics' (see the governor), and the try under way
  let capKnown: 'browser' | 'graphics' | null = null;
  let probe: { at: number } | null = null;
  // the pace of frames that drew nothing (the DIZRUPT screen before the cursor moves; the probe): the
  // browser's own, with no graphics to wait for. A steady 30 there is the browser's doing
  const idleDts: number[] = [];
  let probedAt = -1e9; // (the try, at most once a minute: it holds the picture still for a moment)
  // (the landing's idle frames teach it once; the try may teach it again, should the browser's cap come
  // on partway through the visit (the battery run down), which would otherwise read as the graphics)
  const learnCap = (dt: number, again = false) => {
    if (capKnown !== null && !again) return;
    idleDts.push(dt);
    if (idleDts.length < 40) return;
    const sorted = [...idleDts].sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.2)], hi = sorted[Math.floor(sorted.length * 0.8)];
    capKnown = lo > 0.03 && hi < 0.036 ? 'browser' : 'graphics';
    idleDts.length = 0;
  };
  // what each section last held (see the governor)
  const held = new Map<string, { level: number; thin: number }>();
  let heldFor = '';
  let lateRun = false; // the last second had a few late frames (see the governor)
  /* where a frame's time goes, averaged over the last second or so (for ?perf, on a device that can't
     be measured from here): the page's logic, the boards drawn on canvases and the films sent up, the
     AI world, the draw itself as submitted, and the whole frame (the next frame's start less this one's).
     With ?perf, also what a frame asks the graphics to draw: its draw calls (each one a separate
     message to the chip, and in Safari a trip to its GPU process: dear on an Intel Mac's CPU), its
     triangles and its points, every pass and the AI world's included (renderer.info, counted per frame) */
  const cost = { logic: 0, boards: 0, ai: 0, draw: 0, frame: 0, gpu: -1, calls: 0, tris: 0, points: 0 };
  const costAcc = { logic: 0, boards: 0, ai: 0, draw: 0, frame: 0, n: 0, at: 0, gpu: 0, gpuN: 0, calls: 0, tris: 0, points: 0 };
  const counting = new URLSearchParams(location.search).has('perf');
  if (counting) renderer.info.autoReset = false; // (reset at each frame's start instead: frame())
  /* and the graphics chip's own time on the frame's draw, where the browser will say (Chrome and
     Firefox do; Safari won't): a timer query round each draw, read back a few frames later */
  const gl2 = renderer.getContext() as WebGL2RenderingContext;
  const gpuExt = gl2.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  const gpuQueries: WebGLQuery[] = [];
  let gpuOpen = false;
  const gpuBegin = () => {
    if (!gpuExt || gpuOpen || gpuQueries.length > 8) return;
    const q = gl2.createQuery();
    if (!q) return;
    gl2.beginQuery(gpuExt.TIME_ELAPSED_EXT, q);
    gpuQueries.push(q);
    gpuOpen = true;
  };
  const gpuEnd = () => {
    if (!gpuExt || !gpuOpen) return;
    gl2.endQuery(gpuExt.TIME_ELAPSED_EXT);
    gpuOpen = false;
    // the oldest answered (never the one just closed): read, or dropped if the clock was disjoint
    while (gpuQueries.length > 1 && gl2.getQueryParameter(gpuQueries[0], gl2.QUERY_RESULT_AVAILABLE)) {
      const q = gpuQueries.shift()!;
      if (!gl2.getParameter(gpuExt.GPU_DISJOINT_EXT)) { costAcc.gpu += (gl2.getQueryParameter(q, gl2.QUERY_RESULT) as number) / 1e6; costAcc.gpuN++; }
      gl2.deleteQuery(q);
    }
  };
  /* Where the browser won't (Safari), the chip's time is found another way: a fence after every fourth
     frame's draw, looked at between the page's tasks until the chip has done it, timed from the moment
     the draw began. Safari's chip, behind, holds the draw itself up as it is sent (the wait is there,
     not after it: with the chip loaded on this M5 in WebKit, sending took 25-60ms and the fence came
     back at once), so the sending is counted too. What is kept is the last moment it was seen still
     unfinished: the chip had the frame for at least that long, with whatever it still had queued
     before it (the page's compositing). Not the moment it was first seen done: on a page whose own work
     holds its tasks up, that is when the page next got round to looking, and a busy page read as a
     busy chip. The median of the last second's is the chip's time (cost.gpu, as the timer query's). So the governor can tell, in Safari as in Chrome,
     graphics that can't keep up from frames late for the browser's own reasons, which a softer
     picture wouldn't mend (timed on this M5 in WebKit against Chrome's own query for the same scene:
     9 to its 10ms, and 16 to its 18 at twice the pixels). A computer only: a phone's ladder is as it
     was tuned */
  const fenceMs: number[] = [];
  let fenceOut = false;
  const gpuFence = (t0: number) => {
    if (gpuExt || isMobile || fenceOut || frameNo % 4) return;
    const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) return;
    gl2.flush(); // (sent now, not when the frame is handed over: timed from here)
    fenceOut = true;
    let notYet = performance.now() - t0; // (the last look that found it unfinished: the sending, at least)
    const poll = () => {
      const ms = performance.now() - t0;
      const done = gl2.getSyncParameter(sync, gl2.SYNC_STATUS) === gl2.SIGNALED;
      if (!done) notYet = ms;
      if (!done && ms < 250) { setTimeout(poll, 0); return; }
      gl2.deleteSync(sync);
      fenceOut = false;
      if (fenceMs.length < 64) fenceMs.push(notYet);
    };
    setTimeout(poll, 0);
  };
  let frameStart = 0, boardsMs = 0, aiMs = 0;
  // the notch that is 1x (or the lowest, on a screen under 1x): where a lean computer's ladder pauses
  const oneX = () => { const i = levels.findIndex((v) => v <= 1.001); return i < 0 ? levels.length - 1 : i; };
  // the frames since the governor last looked: how long each took
  // (long: frames of a quarter to a whole second, counted apart: see frame())
  const late = { at: 0, n: 0, long: 0, idle: 0, dts: new Float32Array(256) };
  const bench: Record<string, number> = {}; // the benchmark's measurements, ms a frame at each resolution tried
  let levels: number[] = [PIXEL_RATIO, ...[1.75, 1.5, 1.25, 1].filter((v) => v < PIXEL_RATIO - 0.01)], level = 0, curPr = PIXEL_RATIO;
  /* draw at this many device pixels per CSS pixel: the renderer and the composer resized,
     and every material that sizes its points by the ratio told, so nothing drawn as points changes
     size on screen (the field's particles, the city's lights, the stations', the sky's) */
  const setRatio = (pr: number) => {
    renderer.setPixelRatio(pr);
    composer.setPixelRatio(pr);
    composer.setSize(innerWidth, innerHeight);
    glowSize();
    aiPass.uniforms.uRes.value.set(innerWidth * pr, innerHeight * pr);
    aiWorld?.setPixelRatio(pr); // (its own buffers, at the same resolution as the city's)
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
        const uni = (mat as THREE.ShaderMaterial).uniforms?.uPixelRatio;
        if (uni) uni.value = pr;
      }
    });
    u.uPixelRatio.value = pr;
  };
  let heldLevel: number | null = null; // a section's own resolution, waiting for the ride into it to land (see the governor)
  const setLevel = (i: number) => {
    heldLevel = null;
    level = Math.max(0, Math.min(levels.length - 1, i));
    curPr = levels[level];
    qualityAt = performance.now();
    setRatio(curPr);
  };
  /* the bloom's picture: the page's size, on every computer; half only once the governor has taken
     the picture itself below 1x (soft already). Drawn from a smaller picture the bloom spreads twice
     as wide, and on a big bright thing (him, lit, at the contact) that is a haze over the whole frame
     rather than a glow round it: a lean computer's was half-size for its GPU's sake, and its GPU, it
     turns out, had the room; what it hadn't was the browser's. (the composer sizes every pass to the
     device's pixels: this undoes that for the bloom) */
  function glowSize() {
    const k = level > 0 && curPr < 0.999 ? 0.5 : 1;
    glow?.setSize(Math.round(innerWidth * k), Math.round(innerHeight * k));
  }
  // the points thinned or brought back
  const setThin = (v: number) => {
    thin = v;
    qualityAt = performance.now();
    glowSize();
  };
  // held to 30 frames a second, or let go again (frame(), above)
  const setThirty = (on: boolean) => {
    thirty = on || force30;
    qualityAt = performance.now();
  };
  // the glow off or back on (the AI world's with it)
  const setGlow = (on: boolean) => {
    glowOn = on && !!glow;
    qualityAt = performance.now();
    aiWorld?.setGlow(glowOn);
  };
  let aiWorld: AiWorld | null = null;
  let aiIdle = 0; // seconds it has been out of reach
  let dark = false; // a phone, all the AI section's: the canvas cleared and left
  // is it in the camera's view at all (as of the last frame's matrices: near enough)
  const frustum = new THREE.Frustum(), viewProj = new THREE.Matrix4();
  const inView = (o: THREE.Object3D) => {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    return frustum.intersectsObject(o);
  };
  /* and how much of it: its size on screen, as a share of the view's height (0 out of shot). A moving
     picture (a board drawn in code, a film) is redrawn and sent to the GPU by it: under a tenth, not at
     all (it keeps its last picture, which at that size is the same thing); on a lean computer, the
     less of the screen it fills the less often (each redraw of one is a canvas drawn and a megabyte or
     more sent to the GPU, and on integrated graphics, Safari's above all, that was most of a frame).
     Filling half the screen or more, as often as ever */
  const seenBox = new THREE.Box3(), seenSize = new THREE.Vector3();
  const shareOf = (o: THREE.Object3D) => {
    if (!inView(o)) return 0;
    seenBox.setFromObject(o);
    const size = seenBox.getSize(seenSize).length();
    const dist = Math.max(0.01, seenBox.distanceToPoint(camera.position));
    return size / (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  };
  const redrawnAt = new WeakMap<object, number>();
  // (the boards draw on every other call of theirs: these are the calls, twice the redraws)
  const due = (o: THREE.Object3D, time: number) => {
    const sh = shareOf(o);
    if (sh < 0.1) return false;
    if (!lean || isMobile || sh > 0.5) return true;
    const last = redrawnAt.get(o) ?? -1e9;
    if (time - last < (sh > 0.2 ? 1 / 20 : 1 / 10)) return false;
    redrawnAt.set(o, time);
    return true;
  };
  const look = { share: shareOf, due };

  const resize = () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight, false);
    composer.setSize(innerWidth, innerHeight);
    glowSize();
    aiPass.uniforms.uRes.value.set(innerWidth * curPr, innerHeight * curPr);
    aiWorld?.resize();
    atmosphere.resize();
    if (!built) return;
    billboard.measure();

    const k = camKeys();
    paths = { pos: new THREE.CatmullRomCurve3(k.pos, false, 'centripetal'), look: new THREE.CatmullRomCurve3(k.look, false, 'centripetal') };
  };
  let built = false;
  addEventListener('resize', resize);

  /* ---------- the mascot ---------- */
  // (the downloads begun with the page, lib/engineFiles.ts)
  const gltf = (url: string) => engineFile(url).then((b) => new GLTFLoader().parseAsync(b, '/models/'));
  const loadModel = (url: string) => gltf(url).then((g) => g.scene).catch(() => null);
  const models = Promise.all([
    loadMascot(),
    // the NYC landmarks, modelled in Blender
    gltf('/models/nyc.glb').then((g) => {
      const out: { name: string; geometry: THREE.BufferGeometry }[] = [];
      g.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push({ name: o.name, geometry: (o as THREE.Mesh).geometry }); });
      return out;
    }).catch(() => []),
    // the whole city, modelled in Blender: one mesh of buildings, and the Times Square screens
    gltf('/models/nyc-city.glb').then((g) => {
      let city: THREE.BufferGeometry | null = null;
      const screens: THREE.BufferGeometry[] = [];
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.updateMatrixWorld();
        const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
        if (o.name === 'city') city = geo;
        else if (o.name.startsWith('screen')) screens.push(geo);
      });
      return city ? { city, screens } : null;
    }).catch(() => null),
    // the bullet train and its start station, modelled in Blender
    loadModel('/models/train.glb'),
    loadModel('/models/station.glb'),
  ]);
  const [mascot, landmarks, cityModel, trainModel, stationModel] = await models;
  if (mascot) {
    field.register('mascot:neutral', mascot.neutral);
    field.register('mascot:full', mascot.full);
    (field.geometry.attributes.aHead as THREE.BufferAttribute).array.set(mascot.head);
    field.geometry.attributes.aHead.needsUpdate = true;
    u.uHeadPivot.value.copy(mascot.pivot);
  } else {
    // without the files he is the wordmark, so the site still reads
    field.register('mascot:neutral', field.shape('wordmark'));
    field.register('mascot:full', field.shape('wordmark'));
  }
  /* ---------- the city, and the billboard the landing turns out to be ---------- */
  // he stands head to toe on a low plinth, so the ground is set by where his feet are
  const feetY = BUST_DROP + (mascot ? mascot.feet : -6);
  const PLINTH_TOP = feetY;
  const GROUND = feetY - 1.2;
  const boardAt = new THREE.Vector3(10, GROUND + 9.5, 22);
  const boardFacing = new THREE.Vector3(-0.25, 0, 1).normalize();
  const billboard = createBillboard(boardAt, boardFacing);
  const city = createCity(pixelRatio, { center: boardAt, normal: boardFacing, height: BOARD_HEIGHT }, GROUND, PLINTH_TOP, BUST_DROP + BUST_HEIGHT / 2, landmarks, cityModel);
  scene.add(city.group, billboard.group);
  /* The work's building: one of the city's own (nyc-city.glb), just behind the plaza on his left,
     facing him; its windows are the work (workTower.ts). Its footprint and height as the model has them. */
  const haze = (city.group.children.find((o) => ((o as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms?.uSkyHorizon) as THREE.Mesh | undefined);
  const tower = createWorkTower({
    // its shaft, from the top of the podium to the setback (both of which it keeps as they are)
    box: { x0: -4.368, x1: -1.232, z0: -15.4316, z1: -12.5684, y0: GROUND + 1.6, h: 13.533 },
    pages: WORK_PAGES,
    ground: GROUND,
    // the building as the model has it (its uv1): its whole height, and the number its glass and seed come from
    building: { h: 22.300214767456055, uv1y: -2.1402225494384766 },
    light: (haze?.material as THREE.ShaderMaterial | undefined)?.uniforms,
  });
  scene.add(tower.group);
  const towerA = new THREE.Vector3(), towerB = new THREE.Vector3(), towerC = new THREE.Vector3();
  // his own line, with a station for each solution
  const line = createMascotLine(pixelRatio, GROUND, PLINTH_TOP, isMobile ? 34 : 48,
    SOLUTIONS.map((sol) => ({
      name: sol.name, shape: field.shape(sol.shape).array as Float32Array, colors: sol.colors,
      /* a lean computer's film is its own cut (public/solutions/lean): only the strip the billboard
         shows, at 960 wide, not the whole 1280×720 frame. Each frame of a film is sent to the GPU,
         and on an Intel Mac's graphics in Safari that was a megapixel at a time for a picture drawn at
         1x or under; the cut is under half of it, and under half the download. Cut by filmY, so it
         fills the billboard as it is (content/solutions.ts) */
      film: lean && sol.film ? sol.film.replace('/solutions/', '/solutions/lean/') : sol.film,
      filmY: sol.filmY,
      live: sol.live,
      // the banner at each station shows the work that proves it
      images: [sol.image, ...sol.work.split('·').map((w) => w.trim().toLowerCase())
        .map((w) => Object.entries(BANNERS).find(([title]) => title.toLowerCase().startsWith(w.split(' ')[0]))?.[1])
        .filter((u): u is string => !!u)],
    })),
    stationModel ?? new THREE.Group());
  scene.add(line.group);
  const trainLocal = trainShape(trainModel);
  const TRAIN_HALF = (() => { let m = 0; for (let i = 2; i < trainLocal.length; i += 3) m = Math.max(m, trainLocal[i]); return m; })(); // origin to the nose tip
  /* The real train. Its particles land on it first; then it is shown solid, swept in from its
     wheels to its roof, and they fade. It rides wherever the particles do. */
  const trainClip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e4);
  /* The cabins lit inside, seen through the glass (train.glb: train_glass, near black), in a warm yellow
     light: the inside drawn with depth on the glass's own pixels, as the city's windows are (facade.ts:
     the rooms), nothing more to draw. Looking in, the eye meets, in turn, the seats on its own side of the
     aisle and the seats across it (each a row of seats in profile every 0.17 along, cushion and back, a
     passenger sitting in a third of them), then the far wall with its own windows dark, or the floor
     with its aisle, or the ceiling with its light down the middle; the glass's own gloss over it all.
     The side windows are a band along both flanks, three to a car (y 1.025 to 1.232, in the model's own
     frame); from z 3.45 on, the glass wrapping round the nose is the driver's cab: only the faint cold
     glow of a cab at night */
  const litCabins = (mat: THREE.MeshStandardMaterial) => {
    mat.emissive.setRGB(1, 0.82, 0.52);
    mat.emissiveIntensity = 1;
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'varying vec3 vCabinP;\nvarying vec3 vCabinN;\nvarying vec3 vCabinV;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n  vCabinP = position; vCabinN = normal; vCabinV = position - (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;');
      sh.fragmentShader = 'varying vec3 vCabinP;\nvarying vec3 vCabinN;\nvarying vec3 vCabinV;\n' + /* glsl */ `
        float cabinHash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
        /* a row of seats in profile, at (z, y) on a plane along the car: 1 the seat, 2 a passenger, 0 neither.
           They face forward (+z): the back at the rear of each 0.17, leaning back a little, the cushion in
           front of it; a passenger's head just in front of the back's top, their shoulders under it */
        float cabinSeats(float z, float y, float side) {
          float r = floor(z / 0.17), f = fract(z / 0.17);
          float back = step(0.84, y) * step(y, 1.12) * step(abs(f - (0.3 - (y - 0.84) * 0.35)), 0.045);
          float cushion = step(0.87, y) * step(y, 0.93) * step(0.28, f) * step(f, 0.74);
          float sat = step(cabinHash(r + side * 37.0), 0.34);
          float head = step(length(vec2((f - 0.42) * 0.17 / 0.033, (y - 1.165) / 0.042)), 1.0);
          float body = step(0.93, y) * step(y, 1.12) * step(abs(f - 0.43), 0.13 - max(0.0, y - 1.07));
          return sat * max(head, body) > 0.5 ? 2.0 : max(back, cushion);
        }
      ` + sh.fragmentShader.replace(
        '#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
  {
    vec3 P = vCabinP, V = normalize(vCabinV);
    float sx = sign(P.x);
    // a passenger window: glass facing sideways, behind the cab
    float cabin = smoothstep(0.55, 0.75, abs(vCabinN.x)) * (1.0 - smoothstep(3.42, 3.47, P.z));
    float vx = abs(V.x) > 1e-3 ? V.x : -sx * 1e-3;
    // the box of the car: the far wall, the floor or the ceiling, whichever the eye meets first
    float tW = max((-sx * 0.58 - P.x) / vx, 0.0);
    float tY = V.y > 0.0 ? (1.4 - P.y) / max(V.y, 1e-4) : (0.8 - P.y) / min(V.y, -1e-4);
    float t = min(tW, tY);
    vec3 Q = P + V * t;
    vec3 c;
    if (tW < tY) {
      // the far wall, pale, its windows dark and the rack over them
      float glass = step(1.025, Q.y) * step(Q.y, 1.232) * step(0.07, abs(fract(Q.z / 0.88) - 0.5) * 0.88);
      float rack = step(1.27, Q.y) * step(Q.y, 1.29);
      c = mix(vec3(0.62, 0.58, 0.52), vec3(0.03, 0.035, 0.06), max(glass, rack * 0.6));
    } else if (V.y > 0.0) {
      // the ceiling, its light down the middle
      c = mix(vec3(0.6, 0.57, 0.52), vec3(2.2), 1.0 - smoothstep(0.07, 0.1, abs(Q.x)));
    } else {
      // the floor, the aisle lighter down the middle
      c = mix(vec3(0.27, 0.22, 0.19), vec3(0.38, 0.33, 0.27), 1.0 - smoothstep(0.1, 0.13, abs(Q.x)));
    }
    // the seats, nearer: on this side of the aisle, then across it
    for (int k = 0; k < 2; k++) {
      float tk = ((k == 0 ? 0.34 : -0.34) * sx - P.x) / vx;
      if (tk <= 0.0 || tk >= t) continue;
      vec3 S = P + V * tk;
      float s = cabinSeats(S.z, S.y, sx * float(k + 1));
      if (s > 0.5) {
        c = s > 1.5 ? vec3(0.08, 0.06, 0.05) : vec3(0.15, 0.1, 0.28); // a passenger, dark; a seat's violet cloth
        break;
      }
    }
    // the light falls off a little with the depth of the car; and a glow on the glass where the light is
    c *= 1.0 - 0.3 * smoothstep(0.2, 1.2, t);
    c += 0.25 * smoothstep(0.5, 1.0, (P.y - 1.025) / 0.207);
    totalEmissiveRadiance = mix(vec3(0.05, 0.08, 0.14), emissive * c * 2.0, cabin);
  }`);
    };
    mat.customProgramCacheKey = () => 'train-cabins';
  };
  const trainSolid = new THREE.Group();
  if (trainModel) {
    trainModel.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      let mat = (m.material as THREE.MeshStandardMaterial).clone();
      // (a lean computer's paint without its clearcoat: the physical material's second lobe, shaded on
      // every pixel of the train, for a gloss the plain one's low roughness all but gives already)
      if (lean && (mat as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) mat = new THREE.MeshStandardMaterial().copy(mat);
      mat.clippingPlanes = [trainClip];
      mat.emissiveIntensity = Math.min(mat.emissiveIntensity, 0.8);
      if (mat.name === 'train_glass') litCabins(mat);
      m.material = mat;
    });
    trainSolid.add(trainModel);

  }
  trainSolid.visible = false;
  /* One soft light for the modelled things (the station and the train), in the evening's colours:
     a sky above and a warm low sun, dimmer at night. */
  const skyLight = new THREE.HemisphereLight('#9fb0ff', '#1c1826', 0.55);
  const dusk = new THREE.DirectionalLight('#ffc9a0', 0.75);
  dusk.position.set(-20, 18, 30);
  scene.add(skyLight, dusk);
  trainSolid.matrixAutoUpdate = false;
  scene.add(trainSolid);
  let solidK = 0;
  const pose0M = new THREE.Matrix4();
  field.register('train', new THREE.BufferAttribute(trainLocal, 3));
  // the same train, already standing at the start station, in world space: what the windows become
  {
    const pose0 = line.poseAt(0);
    const m = pose0M.compose(pose0.pos, pose0.quat, new THREE.Vector3(1, 1, 1));
    const arr = new Float32Array(trainLocal.length);
    const v = new THREE.Vector3();
    for (let i = 0; i < trainLocal.length; i += 3) {
      v.set(trainLocal[i], trainLocal[i + 1], trainLocal[i + 2]).applyMatrix4(m);
      arr[i] = v.x; arr[i + 1] = v.y; arr[i + 2] = v.z;
    }
    field.register('train:station', new THREE.BufferAttribute(arr, 3));
  }
  const aerialPos = new THREE.Vector3(0, GROUND + 22, 54);
  const stationCamPos = line.stationAt.clone().add(new THREE.Vector3(-10.5, 5.6, 1.5));
  const stationCamLook = line.stationAt.clone().add(new THREE.Vector3(0, 2.2, 6));
  const aerialLook = new THREE.Vector3(0, GROUND + 12, 0);

  const api0: Record<string, unknown> = {};
  const CAM_FOLLOW = 2.6; // how tightly the camera follows the train (per second)
  const CAM_FOLLOW_BACK = 5; // … and riding back, when its trailing would put it on the far side (see rideBack)
  /* ---------- his heart: the DIZRUPT mark, beating in his chest ---------- */
  const heartTex = new THREE.TextureLoader().load('/heart.png');
  heartTex.colorSpace = THREE.SRGBColorSpace;
  // (drawn over whatever is in front of it: it is light on his chest, never hidden behind his own particles or a building)
  const heartMat = new THREE.MeshBasicMaterial({ map: heartTex, color: new THREE.Color(0.95, 0.8, 1.15), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false });
  const heart = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), heartMat);
  const heartGlow = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), new THREE.MeshBasicMaterial({ map: heartTex, color: new THREE.Color("#b46bff"), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false }));
  heart.add(heartGlow);
  /* nothing draws a bloom (the haze it put round every light in the city): the heart's own glow
     stands in for it, a soft violet light round the mark, beating with it (drawn first, under it) */
  const haloTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(236, 214, 255, 1)');
    r.addColorStop(0.22, 'rgba(196, 140, 255, 0.55)');
    r.addColorStop(0.55, 'rgba(150, 70, 240, 0.16)');
    r.addColorStop(1, 'rgba(120, 40, 220, 0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const heartHalo = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false }));
  heartHalo.renderOrder = 39;
    heart.add(heartHalo);
  heart.renderOrder = 40;
  if (mascot) {
    // left of his chest (his left, your right), just in front of the surface
    const a3 = mascot.neutral.array as Float32Array;
    const cy = mascot.pivot.y - 1.85, cx = 1.0;
    let fz = 0;
    for (let i = 0; i < a3.length; i += 3) if (Math.abs(a3[i + 1] - cy) < 0.2 && Math.abs(a3[i] - cx) < 0.2) fz = Math.max(fz, a3[i + 2]);
    heart.position.set(cx, cy, fz + 0.05);
  }
  points.add(heart);
  (api0 as { heart?: THREE.Mesh }).heart = heart;



  /* ---------- the social banners: once he stands whole again at contact, light streams out of his
     hands and builds four banners in the air — two on his left, two on his right — each one of the
     studio's links (clickable, see SocialTowers.tsx), built bottom to top by the particles landing ---------- */
  type Banner = { mesh: THREE.Mesh; clip: THREE.Plane; pts: THREE.Points; u: Record<string, { value: unknown }>; bottom: number; h: number; side: number; ghosts: THREE.Mesh[]; base: THREE.Vector3; next: number; until: number };
  const socialBanners: Banner[] = [];
  // his hands, in his own frame: the outermost points at mid height of the full figure
  const hands = { l: new THREE.Vector3(-1.4, -0.8, 0.2), r: new THREE.Vector3(1.4, -0.8, 0.2) };
  if (mascot) {
    const a2 = mascot.full.array as Float32Array;
    let minY = Infinity, maxY = -Infinity;
    for (let i = 1; i < a2.length; i += 3) { minY = Math.min(minY, a2[i]); maxY = Math.max(maxY, a2[i]); }
    const lo = minY + (maxY - minY) * 0.38, hi = minY + (maxY - minY) * 0.62;
    let lx = Infinity, rx = -Infinity;
    for (let i = 0; i < a2.length; i += 3) {
      const y = a2[i + 1];
      if (y < lo || y > hi) continue;
      if (a2[i] < lx) { lx = a2[i]; hands.l.set(a2[i], y, a2[i + 2]); }
      if (a2[i] > rx) { rx = a2[i]; hands.r.set(a2[i], y, a2[i + 2]); }
    }
  }
  const BWd = 4.6, BHt = 4.6; // just the mark, in light
  const spots = [
    { x: -14, y: GROUND + 9, side: -1 }, { x: -8.5, y: GROUND + 14.5, side: -1 },
    { x: 8.5, y: GROUND + 14.5, side: 1 }, { x: 14, y: GROUND + 9, side: 1 },
  ];
  SOCIALS.slice(0, 4).forEach((soc, k) => {
    const sp = spots[k];
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const x = c.getContext('2d')!;
    // the mark alone, drawn in light: its colour lifted towards white, glowing round its edges
    const lit = new THREE.Color(soc.color).lerp(new THREE.Color(1, 1, 1), 0.35);
    const lc = `#${lit.getHexString()}`;
    x.shadowColor = lc; x.shadowBlur = 6;
    x.save(); x.translate(56, 56); x.fillStyle = lc; x.strokeStyle = lc;
    if (soc.path) { x.scale(400 / 24, 400 / 24); x.fill(new Path2D(soc.path)); }
    else if (soc.mark === 'in') {
      x.lineWidth = 30;
      x.beginPath(); x.moveTo(50, 10); x.arcTo(390, 10, 390, 390, 50); x.arcTo(390, 390, 10, 390, 50); x.arcTo(10, 390, 10, 10, 50); x.arcTo(10, 10, 390, 10, 50); x.closePath(); x.stroke();
      x.font = '800 260px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('in', 200, 214);
    } else {
      x.lineWidth = 30; x.lineJoin = 'round'; x.strokeRect(20, 70, 360, 260);
      x.beginPath(); x.moveTo(20, 70); x.lineTo(200, 215); x.lineTo(380, 70); x.stroke();
    }
    x.restore();
    const mark = x.getImageData(0, 0, 512, 512).data;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), -1e4);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(BWd, BHt), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: new THREE.Color(0.55, 0.55, 0.55), clippingPlanes: [clip], side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    mesh.renderOrder = 70; // never hidden behind a tower
    mesh.position.set(sp.x, sp.y, 3);
    mesh.lookAt(aerialPos.x, sp.y, aerialPos.z);
    mesh.visible = false;
    scene.add(mesh);
    mesh.updateMatrixWorld();
    // red and cyan copies of the mark, only seen while it glitches
    const ghosts = [new THREE.Color(1, 0.1, 0.3), new THREE.Color(0.1, 0.9, 1)].map((gc) => {
      const gm = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: gc.multiplyScalar(0.6), clippingPlanes: [clip], side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
      gm.renderOrder = 71;
      gm.visible = false;
      mesh.add(gm);
      return gm;
    });
    // the particles: each has its spot on the banner, and flies there from his hand, bottom row first
    const n = lean ? 2200 : 5000;
    const tgt = new Float32Array(n * 3), rnd = new Float32Array(n), col = new Float32Array(n * 3);
    const v = new THREE.Vector3(), brand = new THREE.Color(soc.color).lerp(new THREE.Color(1, 1, 1), 0.3);
    for (let i = 0; i < n; i++) {
      let px = 0, py = 0;
      for (let tries = 0; tries < 40; tries++) {
        px = Math.random() * 512; py = Math.random() * 512;
        if (mark[(Math.floor(py) * 512 + Math.floor(px)) * 4 + 3] > 120) break;
      }
      const edge = true;
      v.set(px / 512 - 0.5, 0.5 - py / 512, 0);
      v.x *= BWd; v.y *= BHt;
      v.applyMatrix4(mesh.matrixWorld);
      tgt.set([v.x, v.y, v.z], i * 3);
      rnd[i] = Math.random();
      const cc = edge ? brand : brand;
      col.set([cc.r, cc.g, cc.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(tgt, 3));
    g.setAttribute('aRand', new THREE.BufferAttribute(rnd, 1));
    g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
    const bottom = sp.y - BHt / 2;
    const u = { uT: { value: 0 }, uTime: { value: 0 }, uHand: { value: new THREE.Vector3() }, uBottom: { value: bottom }, uH: { value: BHt }, uPixelRatio: { value: pixelRatio } };
    const pts = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: /* glsl */ `
        uniform float uT, uTime, uBottom, uH, uPixelRatio; uniform vec3 uHand;
        attribute float aRand; attribute vec3 aCol;
        varying vec3 vCol; varying float vA;
        void main() {
          // its turn comes by how high on the banner it lands: bottom first
          float o = (position.y - uBottom) / uH * 0.75 + aRand * 0.25;
          float t = clamp((uT * 1.35 - o) / 0.35, 0.0, 1.0);
          float e = t * t * (3.0 - 2.0 * t);
          vec3 mid = (uHand + position) * 0.5 + vec3(0.0, 3.0 + aRand * 2.0, 0.0);
          float ie = 1.0 - e;
          vec3 p = ie * ie * uHand + 2.0 * ie * e * mid + e * e * position;
          p += vec3(sin(uTime * 2.0 + aRand * 30.0), cos(uTime * 1.7 + aRand * 20.0), 0.0) * 0.25 * sin(e * 3.14159);
          vA = step(0.001, t) * (1.0 - smoothstep(0.98, 1.0, uT) * 0.8);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(2.0, (2.4 + 3.0 * sin(e * 3.14159)) * 7.0 * uPixelRatio / -mv.z);
          if (vA < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // (nothing to show: clipped whole, rather than its pixels each thrown away)
          vCol = mix(vec3(0.85, 0.65, 1.0), aCol, e); // his violet, turning the banner's colour as it lands
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol; varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          if (d > 0.5 || vA < 0.01) discard;
          float core = smoothstep(0.5, 0.0, d);
          gl_FragColor = vec4(vCol * 1.5, (core * core * 0.7 + exp(-d * d * 40.0) * 0.8) * vA);
        }`,
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    }));
    pts.renderOrder = 70;
    pts.frustumCulled = false;
    pts.visible = false;
    scene.add(pts);
    socialBanners.push({ mesh, clip, pts, u, bottom, h: BHt, side: sp.side, ghosts, base: mesh.position.clone(), next: 2 + Math.random() * 3, until: 0 });
  });
  billboard.measure();
  built = true;

  /* The landing board as a real billboard: a steel back, lit violet edges, lattice columns down to
     the street, a catwalk and spotlight arms. The screen is there from the first frame (it is the
     landing); everything holding it up is built out of particles, bottom to top, with the city. */
  billboard.group.children.forEach((c) => { if ((c as THREE.Points).isPoints) c.visible = false; });
  const rig = new THREE.Group();
  {
    const BWb = BOARD_HEIGHT * (innerWidth / innerHeight), BHb = BOARD_HEIGHT;
    /* (a phone lights it matt: no metal's sheen, a fraction of the work for every pixel of it, and on the
       landing its steel back is the whole screen behind the board's picture. Its steel is darker for it:
       a metal shows little of its own colour) */
    const steel = lean ? new THREE.MeshLambertMaterial({ color: '#15171c' }) : new THREE.MeshStandardMaterial({ color: '#2b2f37', roughness: 0.4, metalness: 0.8 });
    const edge = lean ? new THREE.MeshLambertMaterial({ color: '#b98bff', emissive: '#b98bff', emissiveIntensity: 1.4 }) : new THREE.MeshStandardMaterial({ color: '#b98bff', emissive: '#b98bff', emissiveIntensity: 1.4, roughness: 0.4 });
    const lamp = new THREE.MeshBasicMaterial({ color: '#fff4dc' });
    const put = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, rz = 0) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, 0, rz);
      rig.add(mesh);
    };
    put(new THREE.BoxGeometry(BWb + 0.35, BHb + 0.35, 0.3), steel, 0, 0, -0.2);
    for (const [w, h, x, y] of [[BWb + 0.3, 0.07, 0, BHb / 2 + 0.1], [BWb + 0.3, 0.07, 0, -BHb / 2 - 0.1], [0.07, BHb + 0.3, BWb / 2 + 0.1, 0], [0.07, BHb + 0.3, -BWb / 2 - 0.1, 0]])
      put(new THREE.BoxGeometry(w, h, 0.06), edge, x, y, -0.02);
    const groundY = GROUND - boardAt.y, drop = -BHb / 2 - groundY;
    for (const cx of [-BWb * 0.3, BWb * 0.3]) {
      for (const [dx, dz] of [[-0.3, -0.25], [0.3, -0.25], [-0.3, -0.75], [0.3, -0.75]])
        put(new THREE.BoxGeometry(0.08, drop, 0.08), steel, cx + dx, groundY + drop / 2, dz);
      for (let y = groundY + 0.5; y < -BHb / 2; y += 1.0) {
        put(new THREE.BoxGeometry(0.72, 0.04, 0.04), steel, cx, y, -0.25, 0, 0.7);
        put(new THREE.BoxGeometry(0.72, 0.04, 0.04), steel, cx, y, -0.75, 0, -0.7);
      }
    }
    put(new THREE.BoxGeometry(BWb, 0.06, 0.8), steel, 0, -BHb / 2 - 0.25, 0.35);
    put(new THREE.BoxGeometry(BWb, 0.45, 0.03), steel, 0, -BHb / 2 - 0.02, 0.74);
    for (let i = 0; i < 5; i++) {
      const x = -BWb * 0.4 + (i * BWb * 0.8) / 4;
      put(new THREE.BoxGeometry(0.05, 0.05, 1.1), steel, x, BHb / 2 + 0.3, 0.35);
      put(new THREE.CylinderGeometry(0.1, 0.16, 0.26, 10), lamp, x, BHb / 2 + 0.22, 0.9, -0.7);
    }
  }
  billboard.group.add(rig);
  scene.updateMatrixWorld(true);
  const buildRig = particleBuilder(rig, scene, pixelRatio, 26);
  /* its pieces, once the particles have been sampled from them one by one, merged by material: three
     draws a frame where there were fifty-odd */
  {
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const m of [...rig.children] as THREE.Mesh[]) {
      m.updateMatrix();
      const mat = m.material as THREE.Material;
      if (!byMat.has(mat)) byMat.set(mat, []);
      byMat.get(mat)!.push(m.geometry.clone().applyMatrix4(m.matrix));
      m.geometry.dispose();
      rig.remove(m);
    }
    for (const [mat, gs] of byMat) {
      const g = mergeGeometries(gs);
      gs.forEach((x) => x.dispose());
      if (g) rig.add(new THREE.Mesh(g, mat));
    }
    rig.updateMatrixWorld(true);
  }

  /* The landing's camera move. It starts square on to the board at the distance where the board
     exactly fills the screen, so the page can hand over to it without a seam; pulls back and swings
     round to show the board on its tower; rises over the city; then flies in to him and ends on the
     same framing every later section uses, so the hand-over at the far end is seamless too. */
  const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), boardFacing).normalize().negate();
  const at = (v: THREE.Vector3, n: number, sd: number, up: number) =>
    v.clone().addScaledVector(boardFacing, n).addScaledVector(side, sd).add(new THREE.Vector3(0, up, 0));
  const CAM_KEYS = [0.015, 0.13, 0.26, 0.4, 0.55];
  const camKeys = () => {
    const fill = billboard.fillDistance(camera.fov);
    return {
      pos: [at(boardAt, fill, 0, 0), at(boardAt, 11, 5, -1.2), new THREE.Vector3(26, GROUND + 16, 46), new THREE.Vector3(0, GROUND + 22, 54), new THREE.Vector3(0, 0, CAMERA_Z)],
      look: [boardAt.clone(), at(boardAt, 0, 0, -1.2), new THREE.Vector3(6, GROUND + 6, 10), new THREE.Vector3(0, GROUND + 12, 0), new THREE.Vector3(0, 0, 0)],
    };
  };
  let paths = (() => {
    const k = camKeys();
    return { pos: new THREE.CatmullRomCurve3(k.pos, false, 'centripetal'), look: new THREE.CatmullRomCurve3(k.look, false, 'centripetal') };
  })();
  /* The scroll mapped onto the camera's path as one continuous flight, timed by distance: the camera
     covers the path at an even pace in space (a key is wherever that pace has it, not a set point in
     the scroll), so it never slows down or speeds up between the legs. Before, each leg was eased on
     its own and the build-up came in fits and starts. Easing in and out of the whole flight is the
     scroll's own (lib/stops.ts). */
  /* The first gesture's ride ends where he stands whole in the city (intro 0.42, lib/stops.ts), and
     that is the wide shot, the path's fourth key: the build-up covers the path to there at an even
     pace, and the next ride carries on from it. */
  const IP_BUILT = 0.42, KEY_BUILT = 3;
  let builtAt = { of: null as unknown, a: 0.75 }; // how far along the path, by distance, the wide shot is
  const camPath = (ip: number, pos: THREE.Vector3, look: THREE.Vector3) => {
    if (builtAt.of !== paths.pos) {
      const L = paths.pos.getLengths();
      builtAt = { of: paths.pos, a: L[Math.round((KEY_BUILT / (CAM_KEYS.length - 1)) * (L.length - 1))] / L[L.length - 1] };
    }
    const a0 = CAM_KEYS[0], a1 = CAM_KEYS[CAM_KEYS.length - 1];
    const a = ip <= IP_BUILT
      ? clamp01((ip - a0) / (IP_BUILT - a0)) * builtAt.a
      : builtAt.a + clamp01((ip - IP_BUILT) / (a1 - IP_BUILT)) * (1 - builtAt.a);
    const t = paths.pos.getUtoTmapping(a, 0);
    paths.pos.getPoint(t, pos);
    paths.look.getPoint(t, look);
  };
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  const tmpV = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();
  const tmpDir = new THREE.Vector3(), tmpOut = new THREE.Vector3(), tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpUp = new THREE.Vector3();

  field.place(field.shape('mascot:neutral'));
  field.colorA.set(MASCOT_DEEP[0]);
  field.colorB.set(MASCOT_DEEP[1]);
  field.uniforms.uColorA.value.set(MASCOT_DEEP[0]); // (and as it is drawn from the first frame, not eased to)
  field.uniforms.uColorB.value.set(MASCOT_DEEP[1]);
  // build the six solution models now, so scrolling onto one never stalls on it
  SOLUTIONS.forEach((s) => field.shape(s.shape));
  /* and compile every material and draw one frame now, behind the count, so the first frames of the
     landing aren't spent compiling shaders and uploading textures while the city is trying to move.
     Compiled as they will be drawn: into the composer's buffer (the same material drawn to the screen is
     another program, converting to sRGB on its way out, and compiling only that one left every hidden
     thing to compile in the middle of the ride that first shows it), and the hand-over's pass too.
     Then everything drawn once, hidden or not (warm.ts): what only a real draw puts on the GPU is there
     before the first ride too */
  await compileFor(renderer, scene, camera, composer.readBuffer);
  aiPass.enabled = true;
  composer.render();
  // (and the output pass as the AI world goes out on a lean computer, plain: frame(), the hand-over)
  if (lift) { renderer.toneMapping = THREE.NoToneMapping; composer.render(); renderer.toneMapping = CITY_TONE; }
  aiPass.enabled = false;
  drawAll(renderer, scene, camera, composer.readBuffer);
  // (and as drawn straight to the screen, which a lean computer without its glow is: frame(), below)
  if (lean) { await compileFor(renderer, scene, camera, null); drawAll(renderer, scene, camera, null); }
  await breathe();
  /* and the pictures not yet on the GPU (a client's banner, once it has loaded) go up one at a time
     while the page is still, not in the frame of a ride that first shows them */
  const unsent: THREE.Texture[] = [];
  scene.traverse((o) => {
    const ms = (o as THREE.Mesh).material;
    for (const m of Array.isArray(ms) ? ms : ms ? [ms] : []) {
      const vals = [...Object.values(m), ...Object.values((m as THREE.ShaderMaterial).uniforms ?? {}).map((v) => v?.value)];
      for (const t of vals) if (t?.isTexture && !t.isVideoTexture && !unsent.includes(t)) unsent.push(t);
    }
  });
  const sendOne = () => {
    for (let i = 0; i < unsent.length; i++) {
      const t = unsent[i];
      if ((renderer.properties.get(t) as { __version?: number }).__version !== undefined) { unsent.splice(i--, 1); continue; }
      if (t.version === 0) continue; // (its picture hasn't arrived)
      renderer.initTexture(t);
      unsent.splice(i, 1);
      return;
    }
  };
  /* Every device is measured, not assumed. The heaviest picture there is (the city whole, from the
     air, with him standing in it) is drawn a few frames at each resolution in turn, and the sharpest
     the device draws in well under a frame's budget (8ms of the 16.7: the landing's city building
     itself costs about twice what the city standing does, and the rest of the frame is the page's own
     layers over it and the frame's work) is the one it gets. A phone starts from its floor (config.ts)
     and is tried upwards: one that keeps up gets the desktop's picture. A computer starts from its
     screen's own (up to 1.5x) and is tried downwards to 1x: a weak laptop's integrated graphics get a
     picture they can hold, not a 2x one they can't. The count is still running: this takes a few
     tenths of a second behind it. */
  if (!reducedMotion) {
    const gl = renderer.getContext();
    camera.position.copy(aerialPos);
    camera.lookAt(aerialLook);
    city.update(0, 1, 1, camera.position, 1);
    tower.update(0, camera, 1);
    /* the frame is timed to the pixel: reading one back can't return until the GPU has drawn it
       (gl.finish() returns early on iOS, and would time only the handing over) */
    const px = new Uint8Array(4);
    const drawn = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    /* a frame's cost at a resolution: a phone's as the mean of a few (as it was tuned), a computer's as
       their median (its frames are quick enough that one held up by something else would decide) */
    const cost = (pr: number) => {
      setRatio(pr);
      composer.render();
      drawn(); // (the first frame at a size pays for its buffers: not counted)
      const N = 6, t: number[] = [];
      for (let i = 0; i < N; i++) { const t0 = performance.now(); composer.render(); drawn(); t.push(performance.now() - t0); }
      t.sort((a, b) => a - b);
      const ms = isMobile ? t.reduce((a, b) => a + b, 0) / N : (t[N / 2 - 1] + t[N / 2]) / 2;
      bench[pr.toFixed(2)] = +ms.toFixed(2); // (for ?perf: what each resolution cost)
      return ms;
    };
    const BUDGET = 8; // ms
    // (never sharper than config.ts allows; a lean computer down to 0.75x if it must: its 1x is still a laptop's whole screen)
    const cap = Math.min(MAX_PIXEL_RATIO, devicePixelRatio);
    let chosen = pixelRatio;
    if (isMobile) {
      for (const pr of [2, 1.75, 1.5].filter((v) => v <= cap && v > pixelRatio + 0.01)) {
        if (cost(pr) <= BUDGET) { chosen = pr; break; }
      }
      pixelRatio = chosen;
      // the governor's notches: from what the phone can hold, down to 1x
      levels = [2, 1.75, 1.5, 1.25, 1].filter((v) => v < chosen - 0.01);
      levels.unshift(chosen);
      if (levels[levels.length - 1] > 1) levels.push(1);
    } else {
      /* A computer: its screen's own resolution (up to 1.5x), unless that is over budget AND a lower one
         would actually be cheaper. A frame's cost is a part that goes with its pixels (the square of
         the ratio) and a part that doesn't (the city's geometry, his points placed, the frame's own
         work): timed at the top and at 1x, the two parts are told apart, and the sharpest notch whose
         cost comes within budget is the one. A fast GPU whose frames cost about the same at any
         resolution keeps its sharpest (lowering it would only blur it); a weak one that pays for its
         pixels comes down as far as it must. The governor may still take it back up (or down) from
         there, on what the real frames cost. */
      const floor = Math.min(1, cap);
      // (the governor's ladder runs on below 1x on a lean computer, in its turn: after his points are thinned)
      const notches = [cap, 1.75, 1.5, 1.25, 1, 0.85, 0.75].filter((v, k, a) => v <= cap + 0.001 && v >= (lean ? 0.75 : floor) - 0.001 && a.indexOf(v) === k);
      chosen = cap;
      const top = cost(cap);
      if (top > BUDGET && cap > floor + 0.01) {
        const low = cost(floor);
        const perPx = (top - low) / (cap * cap - floor * floor);
        if (perPx > 0 && low < top * 0.85) {
          const fixed = low - perPx * floor * floor;
          chosen = notches.find((pr) => pr >= floor - 0.001 && fixed + perPx * pr * pr <= BUDGET) ?? floor;
        }
      }
      pixelRatio = chosen;
      // the governor's notches: the screen's own down to 1x, starting at the one chosen (see below)
      levels = notches;
    }
  }
  setLevel(Math.max(0, levels.indexOf(pixelRatio)));
  // (and a frame at it: the buffers the resolution chosen needs, the glow's too, made now, not in the first ride's first frame)
  composer.render();
  /* The AI world, built now too, behind the count, rather than as the page comes up to it: built, it
     was the longest stall of the whole page (its lighting baked, its shaders compiled, its buffers
     made), in the middle of the ride out of the bridge. Built after the benchmark, so its buffers are
     made at the resolution chosen, and drawn whole once (warm.ts) so its first frames on screen have
     nothing to make. A computer only: a phone has no AI world, and a touch screen frees it once the
     page is past it and builds it again ahead of the way back (below), as it always has. And only if
     the loading hasn't already been long (a slow connection, a slow machine): the page gives up on the
     3D if it isn't ready in time (Stage.tsx), and the AI world can still be built on the way to it */
  if (!isMobile && !isPhoneLayout() && performance.now() < ENGINE_TIMEOUT_MS * 0.6) {
    await breathe();
    aiWorld = createAiWorld(renderer, curPr);
    aiWorld.setGlow(glowOn);
    await aiWorld.warm();
  }
  signals.ready = true;

  /* ---------- glitch bursts (Spider-Verse: rare, abrupt, over in a few held frames) ---------- */
  const burst = { start: 0, end: 0, strength: 0 };
  let lastReseed = 0;
  function triggerGlitch(ms = 165, strength = 0.72) {
    const now = performance.now();
    u.uGlitchSeed.value = Math.random() * 100;
    burst.start = now;
    burst.end = now + ms;
    burst.strength = strength;
  }
  let glitchTimer = 0;
  const scheduleGlitch = () => {
    glitchTimer = window.setTimeout(() => {
      if (key.startsWith('mascot:') && !reducedMotion) triggerGlitch(200 + Math.random() * 180, 0.85 + Math.random() * 0.15);
      scheduleGlitch();
    }, 900 + Math.random() * 1900);
  };
  scheduleGlitch();

  /* ---------- pointer ---------- */
  const raycaster = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const mouseWorld = new THREE.Vector3();
  const ndc = new THREE.Vector2();
  const head = { yaw: 0, pitch: 0, yawV: 0, pitchV: 0 };

  /* ---------- the window field's view of the mascot (window.ts flies to and from this) ---------- */
  let fieldOpacity = 0;
  let mascotVisible = 1;
  const source = {
    shape: () => field.target.array,
    matrix: () => points.matrixWorld,
    showing: () => fieldOpacity > 0.3,
  };

  const profileShift = () => {
    if (innerWidth <= 900) return 0;
    const visible = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * CAMERA_Z;
    return -visible * camera.aspect * 0.17;
  };

  let key = 'mascot:neutral'; // the shape the field is heading for
  let scrubbing = false; // uProgress is being driven by the scroll
  let scrubFrom = '';
  const ride = { s: 0, v: 0 };
  let rideOff = 0, rideClockWas: unknown = null; // (riding a ride's clock: how far off its curve the train began, and which ride)
  let rideBack = 0; // 0..1, how much the train is riding back: the camera follows it tighter then (see follow)
  const contactLook = new THREE.Vector3();
  let wasContact = false;
  /* scrolling back up from the contact into the work: the camera eases from where the contact left it
     over to the tower (handBack 0 → 1) instead of cutting there in a frame. The section the camera was
     last framed for (camSection) tells the way in */
  const handFrom = { pos: new THREE.Vector3(), look: new THREE.Vector3() }, handLook = new THREE.Vector3();
  let handBack = 1, camSection = '';
  let formedAt = -1;
  let headSrc: Float32Array | undefined;
  let heartShow = 0; // when he stood whole at contact (the banners build from then) // and what it is scrubbing away from

  /* The count, as four windows of his light. Laid out for the close framing the camera lands on
     (2 × 2 across a wide screen, stacked on a narrow one), each a lit frame round a pane of glass
     made of the same particles he was. Rebuilt when the window changes shape: once the page is still,
     not in the frame the window changed (a phone's toolbar going away is a resize), unless the count is
     wanted first (see `want`). */
  type Panel = { x: number; y: number; z: number; w: number; h: number; yaw: number; pitch: number; m: THREE.Matrix4 };
  const statPanels: Panel[] = [];
  let statGlyphs: number[][] | null = null; // the figures' lit pixels: the window's shape doesn't change them
  let statsStale = false;
  function buildStatWindows() {
    statsStale = false;
    const aspect = innerWidth / innerHeight;
    const halfH = CAMERA_Z * Math.tan(THREE.MathUtils.degToRad(22.5));
    const halfW = halfH * aspect;
    statPanels.length = 0;
    const mk = (x: number, y: number, z: number, w: number, h: number, yaw: number, pitch: number) => {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
      statPanels.push({ x, y, z, w, h, yaw, pitch, m });
    };
    if (aspect > 1) {
      /* A curved HUD round you: the outer windows come forward and turn in, the top pair leans down
         to you and the bottom pair up, so the four read as one bent sheet of light. */
      const w = Math.min(2.7, halfW * 0.6), h = Math.min(1.35, halfH * 0.48);
      const gx = Math.min(halfW - w / 2 - 0.2, w / 2 + 0.45), gy = Math.min(halfH - h / 2 - 0.5, h / 2 + 0.32);
      for (const [sx, sy] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) mk(sx * gx, sy * gy - 0.15, 0.3, w, h, -sx * 0.5, sy * 0.24);
    } else {
      // a phone: the four stacked straight, square to you and parallel, so each figure reads at once
      const w = halfW * 1.6, h = Math.min(1.2, (halfH * 2 - 1.6) / 4 - 0.25);
      for (let i = 0; i < 4; i++) mk(0, (1.5 - i) * (h + 0.3) - 0.2, 0, w, h, 0, 0);
    }
    /* No windows: his particles write the numbers themselves, big, one figure in each place. Each
       number is set in type on a small canvas and the particles land on its lit pixels; particle i
       goes to a number by its own random number, so as the morph runs the four arrive together. */
    const glyphs = (statGlyphs ??= site.stats.map((st) => {
      const W = 512, H = 176;
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d')!;
      g.fillStyle = '#fff';
      g.font = '600 150px "JetBrains Mono", ui-monospace, Menlo, monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(`${st.to}${st.suffix}`, W / 2, H / 2 + 6);
      const data = g.getImageData(0, 0, W, H).data;
      const px: number[] = [];
      for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (data[(y * W + x) * 4 + 3] > 128) px.push(x / W - 0.5, 0.5 - y / H);
      return px;
    }));
    const arr = new Float32Array(COUNT * 3);
    const v = new THREE.Vector3();
    const R = field.randoms;
    let seed = 9;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    /* each figure gets particles in proportion to its size, so all four are lit as densely: shared
       out evenly, the year (four digits) would be spread half as thin as the others and read dimmer */
    const sizes = glyphs.map((g) => g.length / 2), total = sizes.reduce((a, b) => a + b, 0);
    const cum: number[] = [];
    sizes.reduce((acc, s) => (cum.push((acc + s) / total), acc + s), 0);
    for (let i = 0; i < COUNT; i++) {
      let pi = 0;
      while (pi < 3 && R[i] > cum[pi]) pi++;
      const pnl = statPanels[pi];
      const g = glyphs[pi];
      const k = Math.floor(rnd() * (g.length / 2)) * 2;
      // the figure fills the upper part of its place; the label sits under it
      const x = g[k] * pnl.w * 0.95 + (rnd() - 0.5) * 0.012;
      const y = g[k + 1] * pnl.h * 0.6 + pnl.h * 0.1 + (rnd() - 0.5) * 0.012;
      v.set(x, y, (rnd() - 0.5) * 0.04).applyMatrix4(pnl.m);
      arr[i * 3] = v.x; arr[i * 3 + 1] = v.y; arr[i * 3 + 2] = v.z;
    }
    const attr = new THREE.BufferAttribute(arr, 3) as THREE.BufferAttribute & { edge?: THREE.BufferAttribute };
    // the same particles carry his rim light while they are still leaving him
    attr.edge = field.shape('mascot:full').edge;
    field.register('stats', attr);
  }
  buildStatWindows();
  addEventListener('resize', () => { statsStale = true; });
  // (and once the page's fonts are in, so the figures are set in their own face, not the stand-in)
  void document.fonts?.ready.then(() => { statGlyphs = null; statsStale = true; });
  const corner = new THREE.Vector3();
  let wasCase = false;
  const rideCamPos = new THREE.Vector3(), rideCamLook = new THREE.Vector3();
  /* the frame the ride's camera last ran (if not the one before, it is picked up afresh: by frames, not
     time, so a slow frame (a shader compiled the first time the station is seen) doesn't snap it) */
  let rideCamFrame = -2, frameNo = 0;
  const rideFrame = { flat: 0, out: 0 }; // the ride camera's framing directions, as headings, eased riding back
  let wasBridge = false;
  let bridgeZoom = 0;
  const bridgeLook = new THREE.Vector3(), bridgeFrom = new THREE.Vector3(), bridgeFromLook = new THREE.Vector3(), heartWorld = new THREE.Vector3();
  let sky = 0;
  let boardMeasure = 0;
  let cityDim = 1;
  let stationT = 0;
  let trackShow = 1; // the track's light, 1 with the train about, 0 once it has gone (see the frame)
  let night = signals.night;
  const clock = new THREE.Timer();
  let raf = 0;
  // a steady 30 frames a second, only when asked for (?fps=30, to see it): the governor never holds the pace down
  const force30 = new URLSearchParams(location.search).get('fps') === '30';
  let thirty = force30, lastDrawn = 0;
  let pinned = false; // (engine.pin(), for measuring: the governor leaves the picture as it is set)
  let undrawn = false; // (engine.hold(), for measuring: ?perf's "Time parts" counts real frames with the 3D not drawn)

  function frame(at?: number) {
    raf = requestAnimationFrame(frame);
    /* Everything is moved on the frame's own time: the refresh it will be seen on, the same for all
       that is drawn in it and as evenly spaced as the screen's refreshes. Not the moment this code got
       its turn: on a slow machine that comes later or sooner in each frame (whatever ran before it took
       longer or less), and the train moved on in uneven steps while the screen showed them evenly. */
    const t0 = at ?? performance.now();
    if (frameStart) costAcc.frame += performance.now() - frameStart; // (the last frame, whole: to this one's start)
    frameStart = performance.now();
    boardsMs = 0; aiMs = 0;
    if (counting) renderer.info.reset();
    /* held to 30 a second: every other refresh (every fourth at 120Hz) is skipped whole, so each frame
       has twice the time and every one takes the same, where a device that can't keep 60 would otherwise
       jump between the two. What moves is timed by the clock, not by frames, so nothing slows; the
       page's own scroll runs at its own rate (SmoothScroll.tsx). (Counted on the refreshes' own times,
       a frame is never skipped for having started late in its refresh: a 33ms one slipping to 50) */
    if (thirty && !probe && t0 - lastDrawn < 1000 / 30 - 4) return; // (not while the try measures the browser's own pace)
    lastDrawn = t0;
    frameNo++;
    clock.update(t0);
    const rawDt = Math.max(0, clock.getDelta()); // (the first frame's time is the page's: never behind the last)
    const dt = Math.min(rawDt, 0.05);
    const time = clock.getElapsed();
    const now = performance.now();
    // how long each frame took is what the quality decision reads (the governor, below); a pause (the
    // tab away, the phone asleep) isn't a frame
    /* (a frame of a quarter to a whole second is the page struggling, not a pause: a device that can only
       manage a few frames a second draws nothing but those, and counted as pauses they would leave the
       governor a second with no frames in it, which it took for a good one) */
    if (rawDt < 0.25 && late.n < late.dts.length) late.dts[late.n++] = rawDt;
    else if (rawDt < 1) late.long++;
    const s = signals.scroll;
    const view = signals.caseShape;
    const preview = signals.preview;
    // behind the AI world the city holds where the bridge left it: in his heart
    /* behind AI & Automation the city holds what it handed over from: the bridge's view on the way in;
       on the way out to the work (its second half) the tower's wide shot, so as the AI world hands back,
       or comes up again on the way back, the city behind it is already where the work begins */
    const section = s.section === 'ai' ? (signals.ai.p > 0.5 ? 'projects' : 'bridge') : s.section;
    const ip = s.intro;
    // a phone has no train: Solutions is a carousel of cards there, and he stays himself behind it
    const phone = isPhoneLayout();

    /* ---- what the field should be ---- */
    let want = key;
    let colors: [string, string] = MASCOT_COLORS;
    if (view) {
      want = view.shape;
      colors = view.colors;
    } else if (preview) {
      want = preview.shape;
      colors = preview.colors;
    } else if (section === 'intro') {
      // whole in the city → comes apart into the four windows of the count → back into him for the profile
      // whole in the city → four windows of the count → the bullet train at its start station
      want = ip >= 0.785 ? (phone ? 'mascot:full' : ride.s > 0.001 ? 'train' : 'train:station') : ip >= 0.44 ? 'stats' : 'mascot:full';
    } else if (section === 'solutions') {
      // he stands whole in the city for a moment, then becomes his train
      want = phone ? 'mascot:full' : 'train';
    } else if (section === 'projects') {
      want = key; // hidden: its particles are out being the cards
    } else {
      want = 'mascot:full'; // back where he began, head to toe on his plinth
    }
    // coming apart into the windows is scrubbed by the scroll, as the camera flies in
    // the count laid out again for the window's new shape: now if it's wanted, else once the page is still
    if (statsStale && key !== 'stats' && (want === 'stats' || now > signals.rideEnd)) buildStatWindows();
    const gather = section === 'intro' && !view && !preview
      && ((key === 'mascot:full' && want === 'stats') || (key === 'stats' && want === 'train:station'));
    // the train leaving its station and setting off are the same particles: swap the frame, not the shape
    const handTrain = (key === 'train:station' && want === 'train') || (key === 'train' && want === 'train:station');
    if (want !== key && handTrain) {
      field.place(field.shape(want));
      key = want;
      scrubbing = false;
      if (want === 'train:station') { points.position.set(0, 0, 0); points.quaternion.identity(); }
      else { const p0 = line.poseAt(ride.s); points.position.copy(p0.pos); points.quaternion.copy(p0.quat); }
    }
    // the bridge: the train flows back into him as a wave across the city. He is set where he will
    // stand at once, and his particles are carried over from the train, so they travel the whole way
    if (want !== key && section === 'bridge' && key.startsWith('train') && want === 'mascot:full') {
      points.updateMatrix();
      const oldM = points.matrix.clone();
      points.position.set(0, BUST_DROP, 0);
      points.quaternion.identity();
      points.scale.setScalar(1);
      points.updateMatrix();
      field.morphTo(field.shape(want), 2000, 0.6); // (quick: he is whole again a moment after the train turns back into him)
      field.rebase(points.matrix.clone().invert().multiply(oldM));
      u.uWave.value = 1;
      scrubFrom = key;
      scrubbing = false;
      key = want;
    }
    if (want !== key) {
      scrubFrom = key;
      const bothMascot = want.startsWith('mascot:') && key.startsWith('mascot:');
      field.morphTo(field.shape(want), gather ? null : bothMascot ? 900 : 1700, gather ? (want === 'stats' ? 2.2 : 1.4) : bothMascot ? 0.1 : 1);
      scrubbing = gather;
      key = want;
    }
    if (scrubbing && key === 'stats' && section === 'intro') u.uProgress.value = smooth(0.44, 0.5, ip);
    else if (scrubbing && key === 'train:station' && section === 'intro') u.uProgress.value = smooth(0.79, 0.94, ip);
    else if (scrubbing) {
      scrubbing = false;
      u.uProgress.value = 1;
    }
    if (colors === MASCOT_COLORS && want.startsWith('mascot')) colors = MASCOT_DEEP; // (eased across, as every change of colour is: field.ts)
    field.colorA.set(colors[0]);
    field.colorB.set(colors[1]);
    const isMascot = key.startsWith('mascot:');

    /* ---- the landing: a beam runs down him and leaves him lit ---- */
    const onIntro = section === 'intro' && !view && !preview;
    if (section !== 'contact') wasContact = false;
    if (section !== 'bridge') { wasBridge = false; bridgeZoom = 0; }
    const reveal = onIntro ? smooth(0.22, 0.4, ip) : 1;
    u.uBeamOn.value = onIntro && ip < 0.44 ? 1 : 0;
    // from below his feet up past his crown: he is built foot to head
    const feetY = mascot ? mascot.feet : -6;
    u.uBeam.value = feetY - 0.4 + reveal * (BUST_HEIGHT / 2 - feetY + 1.0);
    u.uBodyReveal.value = onIntro ? reveal : 1;
    u.uEyeReveal.value = onIntro ? reveal : 1;
    const fromWhole = scrubbing && scrubFrom === 'mascot:full';
    const whole = key === 'mascot:full' || fromWhole ? 1 - (fromWhole ? u.uProgress.value : 0) : 0;
    // (whole in the city he is filled with his light, and sparks through it (fieldShaders: spark): a figure of it in front of the towers' lit windows, not an outline lost among them)
    u.uFill.value = whole;
    u.uKindle.value = (0.94 + 0.06 * Math.sin(now * 0.0042) + 0.02 * Math.sin(now * 0.017)) * (1 + whole * 2.2); // (a dark violet glows only when it is bright: kept bright, its colour kept dark)

    /* ---- where it stands ---- */
    const menuOpen = signals.menuOpen;
    let tx = 0, ty = 0, sc = 1, rot: number | null = 0;
    if (view) {
      tx = isMobile ? 0 : CASE_SHIFT;
      sc = 0.78;
      rot = null;
    } else if (preview) {
      tx = isMobile ? 0 : MENU_SHIFT;
      ty = isMobile ? 1.9 : 0;
      sc = isMobile ? 0.5 : 0.8;
      rot = null;
    } else if (onIntro) {
      /* the profile: on a wide screen he turns side on and the line stands in the space he leaves. A
         phone has no such space (and rides on past it to the train), so he keeps facing you */
      const turned = signals.introBeat === 'profile' && !phone;
      tx = turned && key !== 'train:station' ? profileShift() : 0;
      ty = key === 'stats' || key === 'train:station' ? 0 : BUST_DROP;
      sc = 1;
      rot = key === 'train:station' ? 0 : turned ? -Math.PI / 2 : signals.pointer.x * 0.25;
    } else if (key === 'train') {
      rot = null;
    } else if (section === 'solutions' || section === 'projects') {
      tx = 0;
      ty = BUST_DROP;
      sc = 1;
      rot = 0;
    } else {
      tx = 0;
      ty = BUST_DROP;
      sc = 1;
      rot = signals.pointer.x * 0.25; // he turns a little towards you
    }
    const riding = key === 'train' && !view && !preview;
    /* The train drives itself: the scroll only says which stop it is heading for, and it gets there
       on a spring with a speed limit — a gentle pull away, a steady run, a slow arrival — so however
       the scroll jumps, the ride stays slow and smooth. */
    {
      if (section !== 'intro' && section !== 'solutions') signals.rideTarget = null;
      const keyed = signals.rideTarget !== null;
      const target = signals.rideTarget ?? s.trainS; // it follows the scroll from the moment the landing lets go
      if (keyed) {
        /* a gesture sent it to a stop: the scroll is already riding there on a fixed, eased clock,
           so the train rides with it, tightly, and pulls in as the scroll does */
        const prev = ride.s;
        /* (the scroll comes to rest a hair past the stop, 0.01 of a station: the train follows it only as
           far as the stop, and eases the last of the way in on the same spring. It was snapped onto the
           stop from 0.02 out, six frames' travel in one, a hop at every station) */
        /* (riding back, the scroll comes to rest that same hair on the near side of the stop, short of
           it: followed only that far, the train stood 0.01 of a station out, never quite in. Back, it
           follows the scroll less that hair, and reaches the stop as the scroll comes to rest) */
        /* Where the scroll is on its ride, from the ride's own clock (lib/signals.ts: rideClock) read at
           this frame's time, not from the scroll as it arrives. On a slow computer the scroll's
           position came unevenly (two frames' travel at once, then none), the train chased it on its
           spring, and its speed jumped about from frame to frame: measured on a simulated Intel Mac,
           by nine tenths of itself at 60 a second. On the clock, the train is where the ride's curve
           puts it at the moment the frame is shown, however unevenly the frames come. The scroll's own
           position stands in if the two ever part (a page that changed height under the ride) */
        const clock = signals.rideClock, trainAt = signals.trainAt;
        let along = s.trainS, onClock = false;
        if (clock && clock.target === target && trainAt) {
          const at = trainAt(clock.y0 + (clock.y1 - clock.y0) * clock.ease(Math.min(1, Math.max(0, (t0 - clock.t0) / clock.ms))));
          if (Math.abs(at - s.trainS) < 0.5) { along = at; onClock = true; }
        }
        const aim = ride.s <= target ? Math.min(along, target) : Math.max(along - 0.01, target);
        if (onClock && clock !== rideClockWas) { rideOff = ride.s - aim; rideClockWas = clock; } // (what it was off the curve as the ride began)
        if (onClock) {
          // on the curve, exactly, less whatever it was off it as the ride began, closed over a few frames
          rideOff = damp(rideOff, 0, 7, dt);
          ride.s = aim + rideOff;
        } else {
          rideOff = 0;
          ride.s = damp(ride.s, aim, 7, dt);
        }
        ride.v = (ride.s - prev) / Math.max(dt, 1e-4);
      } else {
        // the scroll drives it: close behind, smoothed, never waiting at a station
        const prev = ride.s;
        ride.s = damp(ride.s, target, 3.2, dt);
        ride.v = (ride.s - prev) / Math.max(dt, 1e-4);
      }
      if (Math.abs(target - ride.s) < 0.0005 && Math.abs(ride.v) < 0.002) { ride.s = target; ride.v = 0; }
      signals.rideS = ride.s;
    }
    const pose = line.poseAt(ride.s);
    /* The camera frames each stop the same way: while the train stands at a station it holds on
       that station's own framing, rather than drifting with the train through it. */
    const nearStop = Math.round(ride.s);
    const dock = nearStop >= 1 ? 1 - smooth(0.03, 0.14, Math.abs(ride.s - nearStop)) : 0; // only as it pulls in
    /* Riding back, the camera's follow (below) trails the train the way it came, which going back is
       ahead of it: left loose, it ends up on the far side looking away. Aiming it further along the
       line to make up for that sent it far from the train on a fast ride or through a bend (the train
       off the bottom of the screen near a billboard; out of frame altogether on the way back to the
       station) and swung it back round on arrival. So riding back it follows tighter, and is aimed
       ahead by exactly what that follow trails at the train's speed (a follow of rate k trails a steady
       speed v by v / k): it frames the train as it does riding forward, and as the train slows the aim
       comes back onto it, never past the stop it is riding to. */
    rideBack = damp(rideBack, ride.v < -0.01 ? 1 : 0, 4, dt);
    const camBase = signals.rideTarget !== null ? ride.s + (nearStop - ride.s) * dock : ride.s; // scrolling: no hold at a station
    const followK = CAM_FOLLOW + (CAM_FOLLOW_BACK - CAM_FOLLOW) * rideBack;
    let camS = camBase + (ride.v < 0 ? (ride.v / followK) * rideBack : 0);
    if (signals.rideTarget !== null && ride.v < 0) camS = Math.max(camS, Math.min(camBase, signals.rideTarget));
    const camPose = line.poseAt(Math.max(0, camS));
    if (riding) {
      // on the line: eased onto it while the morph lands, then held to it exactly
      const k = u.uProgress.value >= 1 ? 1 : 1 - Math.exp(-5 * dt);
      points.position.lerp(pose.pos, k);
      points.quaternion.slerp(pose.quat, k);
      points.scale.setScalar(damp(points.scale.x, 1, 5, dt));
    } else {
    points.rotation.x = damp(points.rotation.x, 0, 4, dt);
    points.rotation.z = damp(points.rotation.z, 0, 4, dt);
    points.position.x = damp(points.position.x, tx, onIntro ? 2.2 : 3, dt);
    points.position.z = damp(points.position.z, 0, 3, dt); // the train left him wherever it stopped
    if (!riding && rot !== null) { const q = tmpQ.setFromEuler(tmpE.set(0, rot, 0)); points.quaternion.slerp(q, 1 - Math.exp(-3 * dt)); }
    if (key === 'stats' && onIntro) {
      points.rotation.x = damp(points.rotation.x, -signals.pointer.y * 0.1, 3, dt);
      points.rotation.y = damp(points.rotation.y, signals.pointer.x * 0.16, 3, dt);
    }
    points.position.y = onIntro ? ty : damp(points.position.y, ty, 4, dt);
    points.scale.setScalar(onIntro ? sc : damp(points.scale.x, sc, 4, dt));
    if (rot !== null && !(key === 'stats' && onIntro)) points.rotation.y = damp(points.rotation.y, rot, 2.4, dt);
    else if (view?.spin) points.rotation.y += dt * 0.35;
    else {
      // sway around the model's front, the shortest way back after a spin
      const target = Math.sin(time * 0.3) * 0.45;
      const diff = Math.atan2(Math.sin(target - points.rotation.y), Math.cos(target - points.rotation.y));
      points.rotation.y += diff * (1 - Math.exp(-1.5 * dt));
    }
    }
    for (const g of field.ghosts) {
      g.position.copy(points.position);
      g.rotation.copy(points.rotation);
      g.scale.copy(points.scale);
      g.quaternion.copy(points.quaternion);
    }

    /* ---- light: the aurora belongs to him, not to the models ---- */
    const lit = isMascot ? Math.min(u.uProgress.value, 1) : 0;
    // the full figure turns its head too, with weights that leave his legs where they are
    const headArr = field.geometry.attributes.aHead as THREE.BufferAttribute;
    const wantHead = key === 'mascot:full' ? mascot?.fullHead : mascot?.head;
    if (wantHead && headSrc !== wantHead) { (headArr.array as Float32Array).set(wantHead); headArr.needsUpdate = true; headSrc = wantHead; }
    const headOn = scrubbing ? 0 : lit;
    u.uHeadOn.value = damp(u.uHeadOn.value, headOn, 4, dt);
    // coming apart into the windows, his light fades with the scroll rather than switching off
    /* drawn as light (the soft glow with the rim, sparks through it) on every computer, a lean one's too (a
       lean computer's thinner points and smaller sprites keep its cost down, as on the bridge); a phone draws
       him standing in the city as it draws everything else, as his points, crisp and violet: finer to look at
       on its screen, and the glow's blended sprites were the dearest pixels on its page. Except on the way
       into his heart: there the light is the animation (the camera comes in and he dissolves round the heart
       into it), so a phone draws him as light there too, from the bridge to the hand-over */
    const intoHeart = section === 'bridge' || s.section === 'ai';
    if (isMobile && !intoHeart) u.uAurora.value = 0;
    else if (fromWhole) u.uAurora.value = 1 - smooth(0.35, 1, u.uProgress.value);
    else u.uAurora.value = damp(u.uAurora.value, isMascot ? 1 : 0, 4, dt);

    // he looks at the count as it arrives, and at you the rest of the time — on a spring
    const p = signals.pointer;
    const glance = onIntro ? (signals.introBeat === 'profile' ? [0, 0] : signals.glance) : null;
    const yawTo = glance ? glance[0] : p.x * 0.55;
    const pitchTo = glance ? glance[1] : -p.y * 0.3;
    const turn = glance ? HEAD_TURN : HEAD_TRACK;
    const settle = 1 - Math.exp(-turn * 4 * dt);
    head.yawV += ((yawTo - head.yaw) * turn - head.yawV) * settle;
    head.pitchV += ((pitchTo - head.pitch) * turn - head.pitchV) * settle;
    head.yaw += head.yawV * dt;
    head.pitch += head.pitchV * dt;
    u.uHeadYaw.value = head.yaw;
    u.uHeadPitch.value = head.pitch;

    if (now < burst.end) {
      const e = now - burst.start;
      // it stutters: the tear is re-rolled every few frames for as long as the burst lasts
      if (now - lastReseed > 55) {
        u.uGlitchSeed.value = Math.random() * 100;
        lastReseed = now;
      }
      const stepped = Math.floor(e / 52) % 3 === 1 ? 0.74 : 1;
      u.uGlitch.value = burst.strength * stepped * Math.min(e / 60, 1, (burst.end - now) / 90);
    } else u.uGlitch.value = damp(u.uGlitch.value, 0, 12, dt);

    // the cursor parts the models, never him
    ndc.set(p.x, p.y);
    raycaster.setFromCamera(ndc, camera);
    if (raycaster.ray.intersectPlane(plane, mouseWorld)) u.uMouse.value.lerp(mouseWorld, 1 - Math.exp(-8 * dt));
    u.uMouseStrength.value = damp(u.uMouseStrength.value, p.active && !isMascot && !view && !key.startsWith('train') && key !== 'stats' ? 1 : 0, 3, dt);

    /* ---- the spiral ---- */
    if (wasCase && !view) {
      index.release();
      signals.presenting = -1;
    }
    wasCase = !!view;
    const open = false; // the work is a tower of windows now (components/home/Projects.tsx), not the spiral
    indexLayer.parentElement?.classList.toggle('open', open && s.contact < 0.4);
    if (!view && signals.presenting < 0) index.drive(s.projectIndex);
    index.setExit(Math.max(smooth(0, 0.45, s.contact), menuOpen ? 1 : 0));
    index.update(dt, open || (s.contact > 0 && s.contact < 1), time);

    /* ---- the field's own visibility ---- */
    const landing = onIntro && ip < 0.015;
    const fieldTarget = landing || (section === 'projects' && !view) ? 0 : view ? (isMobile ? 0.3 : 0.9) : 1;
    fieldOpacity = damp(fieldOpacity, fieldTarget, handBack < 1 ? 9 : 4, dt); // (quicker back up from the contact: the camera heads past him)
    const trainOn = key.startsWith('train') && !view && !preview && (section === 'intro' || section === 'solutions') && !!trainModel;
    const landed = trainOn && u.uProgress.value >= 0.999;
    solidK = landed ? Math.min(1, solidK + dt / 1.1) : trainOn ? 0 : Math.max(0, solidK - dt / 0.4);
    trainSolid.visible = solidK > 0.001;
    if (trainSolid.visible) {
      trainSolid.matrix.copy(points.matrixWorld);
      if (key === 'train:station') trainSolid.matrix.multiply(pose0M);
      trainSolid.matrixWorldNeedsUpdate = true;
      trainSolid.updateMatrixWorld(true);
      // wheels to roof, in the train's own height, measured in the world
      const baseY = new THREE.Vector3().setFromMatrixPosition(trainSolid.matrix).y;
      trainClip.constant = solidK >= 1 ? 1e4 : baseY - 0.05 + solidK * 1.8;
    }
    /* the solid train in, his points stay on it as a faint shimmer; a lean computer lets them go
       altogether, and they aren't drawn (forty thousand points over the train on every frame of the
       ride, a fifth of the frame there on integrated graphics) */
    u.uOpacity.value = fieldOpacity * mascotVisible * (1 - (lean && !isMobile ? 1 : 0.92) * Math.max(0, (solidK - 0.3) / 0.7));
    // faded right out (the work, the landing's black) his points aren't drawn at all: forty thousand of
    // them at nothing are still forty thousand to place and fill (his heart, hung on them, still is)
    (points.material as THREE.Material).visible = u.uOpacity.value > 0.002;
    field.update(now, time, dt);
    // what is still playing after the scroll lands: the scroll waits for it (SmoothScroll.tsx)
    signals.busy.morph = field.morphing && !view;
    signals.busy.train = signals.rideTarget !== null && Math.abs(signals.rideTarget - ride.s) > 0.02;

    const upright = onIntro || section === 'contact' || section === 'projects' || section === 'solutions';
    field.group.rotation.x = damp(field.group.rotation.x, upright ? 0 : -p.y * 0.2, 2, dt);
    field.group.rotation.z = damp(field.group.rotation.z, upright ? 0 : -p.x * 0.08, 2, dt);
    if (onIntro && ip > 0.76 && ride.s <= 0.001 && !phone) {
      // out of the count: back over the city, then down onto the plaza where the station is going up
      const k = smooth(0.76, 0.9, ip);
      const up = Math.sin(k * Math.PI) * 6;
      camPos.set(0, 0, CAMERA_Z).lerp(stationCamPos, k);
      camPos.y += up;
      camPos.z += Math.sin(k * Math.PI) * 10;
      camLook.set(0, 0, 0).lerp(stationCamLook, k);
      camera.position.copy(camPos);
      camera.position.x += p.x * 0.3 * k;
      camera.position.y += p.y * 0.2 * k;
      camera.lookAt(camLook);
    } else if (onIntro && ip < CAM_KEYS[CAM_KEYS.length - 1]) {
      // the landing's move owns the camera; the cursor leans it only once the board has let go
      camPath(ip, camPos, camLook);
      const lean = smooth(0.015, 0.1, ip);
      camera.position.copy(camPos);
      camera.position.x += p.x * 0.35 * lean;
      camera.position.y += p.y * 0.2 * lean;
      camera.lookAt(camLook);
    } else if (section === 'bridge' && !view && !preview) {
      /* The bridge: from wherever the train left the camera, round to face him as he forms again,
         then in, into the heart beating in his chest. The glitch into the AI world takes it from there. */
      if (!wasBridge) {
        bridgeLook.copy(camera.position).add(camera.getWorldDirection(tmpV).multiplyScalar(12));
        bridgeFrom.copy(camera.position);
        bridgeFromLook.copy(bridgeLook);
      }
      wasBridge = true;
      const bp = s.section === 'ai' ? 1 : s.bridge;
      const k1 = smooth(0.0, 0.3, bp), k2 = smooth(0.45, 0.92, bp);
      heart.getWorldPosition(heartWorld);
      // facing him across the city, the way he was first seen whole: head to toe, over the rooftops
      // the shot he was first seen whole from: head to toe on his plinth, over the city
      tmpA.copy(bridgeFrom).lerp(tmpUp.set(p.x * 2, GROUND + 22 + p.y * 1.5, 54), k1);
      tmpB.copy(bridgeFromLook).lerp(tmpOut.set(0, GROUND + 12, 0), k1);
      // then in: over the rooftops first, coming down level with the heart only at the end, where the
      // plaza round him is clear, and square on to it
      // it stops with the heart big over the rooftops, the towers still round it: the glitch takes it from there
      const fy = tmpA.y, dz = heartWorld.z + 5.2, ty = heartWorld.y - 0.4;
      tmpA.x += (heartWorld.x - tmpA.x) * k2;
      tmpA.z += (dz - tmpA.z) * k2;
      tmpA.y = fy + (ty - fy) * smooth(0.4, 1, k2);
      tmpB.lerp(heartWorld, k2);
      bridgeZoom = k2;
      const k = 1 - Math.exp(-3.2 * dt);
      camera.position.lerp(tmpA, k);
      bridgeLook.lerp(tmpB, k);
      camera.lookAt(bridgeLook);
    } else if (section === 'contact' && !view && !preview) {
      // back to the view the city was first seen from: a slow rise from wherever the camera was
      if (!wasContact) contactLook.copy(camera.position).add(camera.getWorldDirection(tmpV).multiplyScalar(camera.position.length() || 7));
      wasContact = true;
      const k = smooth(0.3, 0.75, s.contact);
      tmpA.set(0, 0, CAMERA_Z).lerp(aerialPos, k);
      tmpB.set(0, 0, 0).lerp(aerialLook, k);
      tmpA.x += p.x * 0.6 * k;
      tmpA.y += p.y * 0.4 * k;
      camera.position.lerp(tmpA, 1 - Math.exp(-2.2 * dt));
      contactLook.lerp(tmpB, 1 - Math.exp(-2.2 * dt));
      camera.lookAt(contactLook);
    } else if ((section === 'solutions' || (onIntro && ride.s > 0.001)) && !view && !preview && !phone) {
      const sp = s.solutions;
      const a = 0, b = smooth(0.0, 0.35, ride.s); // leaves the station view as the train does
      void sp;
      camPos.copy(stationCamPos).lerp(aerialPos, a);
      camLook.copy(stationCamLook).lerp(aerialLook, a);
      // alongside the train, on the outside of the loop, a little behind and above it
      const flat = tmpDir.set(camPose.dir.x, 0, camPose.dir.z).normalize();
      /* Beside the train, always on its left: the side the station camera was on, and, the loop
         running clockwise, the outside of the curve once it is out on it. It turns with the train
         through the bend onto the loop; picking a side by which way it pointed flipped the camera
         across the train halfway round. Settled onto the loop's own outward line once there. */
      const r = Math.hypot(camPose.pos.x, camPose.pos.z);
      const beside = tmpOut.set(-flat.z, 0, flat.x);
      const radial = tmpB.set(camPose.pos.x, 0, camPose.pos.z).normalize();
      const out = beside.lerp(radial, smooth(33, 36, r)).normalize(); // only once it is on the loop itself
      /* Riding back the camera follows the train tightly (rideBack), so it would turn as fast as the line
         does where it comes off the loop: there the framing turns at its own pace instead, as it does
         going forward behind the looser follow. Going forward it is the line's own, as it always was. */
      /* (turned as headings, the short way round: eased as vectors, one swinging round to face the
         other way passes through nothing and snaps) */
      const freshRide = rideCamFrame !== frameNo - 1;
      rideCamFrame = frameNo;
      const kDir = freshRide ? 1 : 1 - Math.exp(-(30 - 27 * rideBack) * dt);
      const turn = (from: number, to: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * kDir;
      rideFrame.flat = turn(rideFrame.flat, Math.atan2(flat.x, flat.z));
      rideFrame.out = turn(rideFrame.out, Math.atan2(out.x, out.z));
      flat.set(Math.sin(rideFrame.flat), 0, Math.cos(rideFrame.flat));
      out.set(Math.sin(rideFrame.out), 0, Math.cos(rideFrame.out));
      // docked, it stands further back and wider, so the whole billboard is in frame beside the train
      const chase = tmpA.copy(camPose.pos).addScaledVector(out, 9 + 3 * dock).addScaledVector(flat, -5 - 5 * dock).add(tmpUp.set(0, 6 + 0.5 * dock + 5 * (1 - dock) * smooth(0.05, 0.3, ride.s), 0)); // over the rooftops while it runs
      // between the train and its billboard (which stands on the far side of the track), a little ahead
      const target = tmpB.copy(camPose.pos).addScaledVector(flat, 5 - 3 * dock).addScaledVector(out, -2.5 - 1.5 * dock).add(tmpUp.set(0, 2.2 + 0.4 * dock - 2.4 * (1 - dock) * smooth(0.05, 0.3, ride.s), 0)); // raised, it looks down to keep the train in frame
      // the copy is on the left: lean the view so the train sits right of centre
      const left = tmpUp.copy(target).sub(chase).normalize().cross(new THREE.Vector3(0, -1, 0)).normalize();
      target.addScaledVector(left, innerWidth > 900 ? -3 : 0); // the copy is on the right: train and board sit left
      camPos.lerp(chase, b);
      camLook.lerp(target, Math.max(b, smooth(0, 0.12, ride.s))); // turn to the train as soon as it moves
      /* The camera follows that framing with a little weight rather than bolted to the train: through
         a bend, and as it settles into or swings out of a billboard's framing, the view eases round
         instead of whipping round with the train. Picked up where it is on the first frame. */
      if (freshRide) { rideCamPos.copy(camPos); rideCamLook.copy(camLook); }
      const follow = 1 - Math.exp(-followK * dt);
      rideCamPos.lerp(camPos, follow);
      rideCamLook.lerp(camLook, follow);
      camera.position.copy(rideCamPos);
      camera.position.x += p.x * 0.3;
      camera.position.y += p.y * 0.2;
      camera.lookAt(rideCamLook);
    } else if (section === 'projects' && !view && !preview) {
      // (see below: the city is isolated round the tower while the camera is at it)
      /* The work: from the whole tower into the first window, then out to the facade and across into
         the next, up the building. The camera always faces the facade square on, so each window stays
         a true rectangle on screen for the page to lay its project over. */
      const wp = workP(s.projects), N = tower.count;
      // (in from the contact, and not jumped here by the menu or a case: eased over; any other way in, cut)
      if (camSection !== 'projects') {
        handBack = camSection === 'contact' && performance.now() > signals.navJumpUntil ? 0 : 1;
        handFrom.pos.copy(camera.position);
        handFrom.look.copy(contactLook);
      }
      const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 2, aspect = camera.aspect;
      const dWide = Math.max((tower.height + 12) / tanH, (tower.width * 1.7) / (tanH * aspect));
      const dFacade = Math.max((tower.dims.cellH * 16) / tanH, (tower.width * 0.6) / (tanH * aspect)); // pulled back: the floors round the window
      /* at a page: held back from its cluster of windows (a client to each: workTower.ts), the whole
         cluster in shot, about half the screen's width and left of the middle so the service's name
         stands to its right (most of the width on a phone or a narrow window, the name under it), the
         facade round it */
      const beside = aspect >= 1 && innerWidth > 800; // (as the page places the name: Projects.tsx, and the caption's width in globals.css)
      const closeOf = (k: number) => { const b = tower.blockOf(k); return Math.max(b.h / (0.62 * tanH), b.w / ((beside ? 0.52 : 0.88) * tanH * aspect)); };
      // the camera looks a little right of the cluster, so its middle is at about 36% of the width
      const focus = (k: number, out: THREE.Vector3) => tower.blockWorld(k, out).addScaledVector(tower.rightOf(k), beside ? 0.14 * closeOf(k) * tanH * aspect : 0);
      let dClose = closeOf(0);
      const easeIO = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
      const logLerp = (a: number, b: number, k: number) => Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * k);
      let dist: number;
      if (wp <= 0 || wp >= N - 1) {
        // the first and the last are on the front: in from the wide shot, out to it
        const first = wp <= 0, tScroll = clamp01(first ? (wp + WORK_LEAD) / WORK_LEAD : 1 - (wp - (N - 1)) / WORK_LEAD);
        /* (back up from the contact the way in starts from the wide shot whatever the scroll has reached,
           and catches up with it: the way out to the contact, played backwards, and never through him,
           who stands between the two) */
        const t = handBack < 1 && !first ? Math.min(tScroll, easeIO(handBack)) : tScroll;
        focus(first ? 0 : N - 1, towerA);
        dClose = closeOf(first ? 0 : N - 1);
        // in to the window at an even pace the whole way (equal steps in log distance read as steady),
        // lined up on it in the first part of the move
        towerC.copy(tower.centre()).lerp(towerA, easeIO(smooth(0, 0.55, t)));
        dist = logLerp(dWide, dClose, smooth(0.04, 1, t));
        camera.position.copy(towerC).addScaledVector(tower.normal, dist);
      } else {
        /* from window i to window i+1: out from the glass, across, in again. On another side of the
           building the camera goes round it: its bearing about the building's axis turns from the one
           facing the first window to the one facing the next, pulled back enough to clear the corner. */
        const i = Math.floor(wp), f = wp - i;
        focus(i, towerA); focus(i + 1, towerB);
        const nA = tower.normalOf(i), nB = tower.normalOf(i + 1);
        const turn = nA.dot(nB) < 0.99;
        const travel = easeIO(smooth(turn ? 0.12 : 0.22, turn ? 0.88 : 0.78, f));
        towerC.copy(towerA).lerp(towerB, travel);
        /* never far enough back for anything but the tower to be in shot: at most the distance where
           its narrower face still covers the frame's width; between windows far apart it pans along the
           facade instead of pulling out, and round a corner it stays tight to the building */
        const dFill = (Math.min(tower.width, tower.depth) / (tanH * aspect)) * 0.78;
        /* (a page's cluster stands much wider than one window did, and held back that far the camera had
           nowhere further to go: it slid across at one distance. So it pulls back out from each page as
           it did from a window, to well over twice as far, the whole face in shot with a little of the
           night either side at most, and dives in to the next) */
        dClose = logLerp(closeOf(i), closeOf(i + 1), travel);
        const span = Math.max(
          Math.min(dFill, Math.max(dFacade, (towerA.distanceTo(towerB) * 1.5) / tanH)),
          Math.min(dClose * 2.4, (Math.max(tower.width, tower.depth) * 1.4) / (tanH * aspect)),
        );
        dist = logLerp(dClose, span, Math.sin(Math.PI * smooth(0.02, 0.98, f)));
        const camA = tmpA.copy(towerA).addScaledVector(nA, dist), camB = tmpB.copy(towerB).addScaledVector(nB, dist);
        if (!turn) camera.position.lerpVectors(camA, camB, travel);
        else {
          const ax = tower.axis();
          const bear = (v: THREE.Vector3) => Math.atan2(v.x - ax.x, v.z - ax.z);
          const ta = bear(camA);
          let tb = bear(camB);
          while (tb - ta > Math.PI) tb -= Math.PI * 2;
          while (tb - ta < -Math.PI) tb += Math.PI * 2;
          const th = ta + (tb - ta) * travel;
          const rad = Math.hypot(camA.x - ax.x, camA.z - ax.z) * (1 - travel) + Math.hypot(camB.x - ax.x, camB.z - ax.z) * travel;
          camera.position.set(ax.x + Math.sin(th) * rad, camA.y + (camB.y - camA.y) * travel, ax.z + Math.cos(th) * rad);
        }
      }
      /* close to the tower it stands alone: the rest of the city dissolves, so nothing else is ever
         in shot as the camera works round it; it comes back as the camera pulls out to a wide shot */
      const alone = wp <= 0 ? smooth(-WORK_LEAD * 0.7, -WORK_LEAD * 0.35, wp) : wp >= N - 1 ? 1 - smooth(N - 1 + WORK_LEAD * 0.35, N - 1 + WORK_LEAD * 0.7, wp) : 1;
      const ax0 = tower.axis();
      city.setIsolate(alone, ax0.x, ax0.z);
      billboard.group.visible = alone < 0.5;
      isolating = true;
      // the pointer leans the view only on the wide shots: close to the tower a lean would bring the
      // street into the edges of the frame
      const lean = wp <= 0 || wp >= N - 1 ? smooth(dClose * 1.6, dFacade, dist) * smooth(dFacade, dFacade * 2, dist) : 0;
      camera.position.x += p.x * 0.6 * lean;
      camera.position.y += p.y * 0.4 * lean;
      handLook.copy(towerC);
      if (handBack < 1) {
        // from the contact's view over to the tower's wide shot in the first part; the rest is the way in
        const e = easeIO(smooth(0, 0.4, handBack));
        camera.position.lerpVectors(handFrom.pos, tmpA.copy(camera.position), e);
        handLook.lerpVectors(handFrom.look, towerC, e);
        handBack = Math.min(1, handBack + dt / 1.3);
      }
      signals.workHand = handBack;
      camera.lookAt(handLook);
    } else {
      camera.position.x = damp(camera.position.x, p.x * 0.35, 2, dt);
      camera.position.y = damp(camera.position.y, p.y * 0.2, 2, dt);
      camera.position.z = damp(camera.position.z, CAMERA_Z - 1.1 * smooth(0.2, 1, s.contact) * (view ? 0 : 1), 1.6, dt);
      camera.lookAt(0, 0, 0);
    }
    camSection = (section === 'projects' || section === 'contact') && !view && !preview ? section : '';
    if (camSection !== 'projects') { handBack = 1; signals.workHand = 1; }

    /* ---- the work's tower: its rooms seen from here, and each project window's place on screen ---- */
    camera.updateMatrixWorld();
    tower.group.visible = !(onIntro && ip < 0.6); // the city builds itself in the landing: it is one of its buildings
    tower.update(time, camera, 0.4 + 0.6 * cityDim);
    if (section === 'projects' && !view) {
      for (let k = 0; k < tower.count; k++) tower.screenRect(k, camera, signals.workWindows[k]);
      signals.onWorkFrame?.(); // the page lays the projects over them in this same frame
    }

    if (!isolating && wasIsolating) { city.setIsolate(0, 0, 0); billboard.group.visible = true; }
    wasIsolating = isolating;
    isolating = false;
    // from across the city his light is spread over far fewer pixels; swell the points so he still reads
    const far = camera.position.distanceTo(points.getWorldPosition(tmpV)) / CAMERA_Z;
    u.uSolid.value = damp(u.uSolid.value, key.startsWith('train') ? 1 : 0, 3, dt);
    // (a phone draws its points smaller, there being more of them (config.ts: COUNT); its count's figures bigger, to stand out against the city)
    u.uSize.value = 22 * (lean ? 0.95 : 1) * Math.min(3.2, Math.max(1, Math.sqrt(far))) * (key.startsWith('train') ? 1.1 : key === 'stats' && phone ? 1.45 : 1);
    // a phone's figure, drawn as points rather than light, is lifted well up so his violet reads against the city
    // (as points only: drawn as light, on the way into his heart, he is as bright as he ever was)
    fieldGain = damp(fieldGain, (lean && isMascot ? 1 + 2.2 * (1 - u.uAurora.value) : 1) * (isMascot ? MASCOT_BRIGHT : 1), 4, dt);
    u.uGain.value = fieldGain / bright; // (his light at MASCOT_BRIGHT, whatever the picture's brightness; the other shapes at their own)
    /* drawn as light, every point is a wide soft sprite piled on the next: a phone draws half as many
       of them then (each brighter, the same light), which is what it drew before it had finer points */
    u.uKeep.value = (lean ? 0.75 - 0.28 * u.uAurora.value : 1) * thin; // (thin: the governor's last step, see quality; as light, a lean computer keeps near half of his points, enough that the towers behind don't take him over)

    // the city is the world he stands in: whole on the landing, a dim backdrop behind everything else
    // whole while it is the subject; stepping back once he is (the count, the profile, the rest)
    /* (a phone, while he stands whole in the city on the landing: the city steps back a little, or his
       points, drawn without the glow a wide screen gives him, are lost among its windows) */
    // (only without the glow: with it his points stand out on their own, and the city needn't go dull for them)
    const himWhole = lean && !(glow && glowOn) && onIntro && ip > 0.2 && ip < 0.5;
    cityDim = damp(cityDim, himWhole ? 0.7 : section === 'bridge' ? 1 - 0.7 * smooth(0.4, 0.9, s.section === 'ai' ? 1 : s.bridge) : (onIntro && (ip < 0.5 || ip > 0.76)) || (section === 'solutions' && !preview && !phone) || section === 'projects' || section === 'contact' ? 1 : view ? 0.15 : 0.35, 2, dt);
    night = damp(night, signals.night, 1.5, dt); // the switch between blue hour and night is a slow fade, not a cut
    city.update(time, onIntro ? smooth(0.1, 0.4, ip) : 1, cityDim, camera.position, night);
    // the board's rig goes up first, as the camera pulls back from its screen
    buildRig(onIntro ? smooth(0.02, 0.2, ip) : 1, time);
    skyLight.intensity = 0.55 - 0.3 * night;
    dusk.intensity = 0.75 - 0.6 * night;
    billboard.material.opacity = Math.min(1, cityDim * 1.5);
    const stationTarget = phone ? 0 : section === 'intro' ? smooth(0.77, 0.92, ip) : section === 'solutions' ? 1 : 0;
    stationT = section === 'intro' ? stationTarget : damp(stationT, stationTarget, 3, dt);
    const at0 = line.stops[0] + 0.012;
    // laid a metre and a half ahead of the train's nose from the moment it leaves the station
    const ahead = pose.u + (TRAIN_HALF + 1.5) / line.length;
    const lineReveal = ride.s > 0.001 ? Math.max(at0, ahead)
      : section === 'intro' ? at0 * smooth(0.79, 0.9, ip) : section === 'solutions' ? Math.max(at0, ahead) : 1.02;
    // (a phone never has the line: its boards aren't drawn, nor its first film fetched)
    /* the track's light goes with the train: once it has turned back into him (the bridge on), the line
       of violet light round the city is a glare for nothing, and is faded out; it comes back as the page
       returns to the ride */
    trackShow = damp(trackShow, section === 'intro' || section === 'solutions' ? 1 : 0, 2, dt);
    city.setRailway(trackShow > 0.05); // (the city's own elevated railway and its trains go with it)
    { const tb = performance.now(); if (!phone) line.update(time, lineReveal, cityDim, ride.s, stationT, look, trackShow); boardsMs += performance.now() - tb; }
    if (wasIsolating || phone) line.group.visible = false; // the work's tower alone: the line and its stations go with the city (a phone never has them)
    city.setPlinth(stationT < 0.05); // the station takes the plinth's place
    // the board stays live (its snow and its Z) for as long as it can be seen
    { const tb = performance.now(); if (billboard.material.opacity > 0.05 && (landing || due(billboard.plane, time))) billboard.draw(time, !landing); boardsMs += performance.now() - tb; }
    if (landing && (boardMeasure++ % 30 === 0)) billboard.measure();

    sky = damp(sky, onIntro ? smooth(0.1, 0.3, ip) : 1, 3, dt);
    atmosphere.setFade(sky);
    atmosphere.setDrift(0);
    atmosphere.update(time);

    /* ---- the window field: the front card made of his particles, or back into the field ---- */
    field.group.updateMatrixWorld(true);
    const wantCard = open && s.contact < 0.02 && !menuOpen && !preview && index.presented() < 0.01;
    const back = !view && !wantCard && windowField.target();
    windowField.go(wantCard ? { kind: 'card', n: index.front() } : back ? { kind: 'mascot' } : null, {
      index,
      field: source,
    });
    mascotVisible = windowField.update(dt, time, { index, field: source, camera, height: innerHeight * pixelRatio });

    // the windows hang in front of the city, never behind a tower
    const onTop = key === 'stats';
    for (const pts of [points, ...field.ghosts]) {
      const m = pts.material as THREE.ShaderMaterial;
      if (m.depthTest === onTop) { m.depthTest = !onTop; m.needsUpdate = true; }
    }
    points.renderOrder = onTop ? 50 : 0;
    if (key === 'stats') {
      statPanels.forEach((pnl, i) => {
        const out = signals.statWindows[i];
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          corner.set((cx * pnl.w) / 2, (cy * pnl.h) / 2, 0).applyMatrix4(pnl.m).applyMatrix4(points.matrixWorld).project(camera);
          const sx = (corner.x * 0.5 + 0.5) * innerWidth, sy = (-corner.y * 0.5 + 0.5) * innerHeight;
          x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
        }
        out.x = x0; out.y = y0; out.w = x1 - x0; out.h = y1 - y0;
        out.yaw = pnl.yaw + points.rotation.y;
        out.pitch = pnl.pitch + points.rotation.x;
      });
    }
    // the billboard the train stands at, on screen, so it can be clicked
    {
      const out = signals.billboardHit;
      const k = Math.round(ride.s) - 1;
      const docked = section === 'solutions' && !view && !preview && k >= 0 && Math.abs(ride.s - (k + 1)) < 0.15 && line.screens[k];
      out.on = !!docked;
      out.index = k;
      if (docked) {
        const scr = line.screens[k];
        scr.updateMatrixWorld();
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        const g = (scr.geometry as THREE.PlaneGeometry).parameters;
        for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          corner.set((cx * g.width) / 2, (cy * g.height) / 2, 0).applyMatrix4(scr.matrixWorld).project(camera);
          const sx = (corner.x * 0.5 + 0.5) * innerWidth, sy = (-corner.y * 0.5 + 0.5) * innerHeight;
          x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
        }
        Object.assign(out, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      }
    }
    {
      const atContact = section === 'contact' && !view;
      const whole = atContact && key === 'mascot:full' && u.uProgress.value >= 0.999 && mascotVisible > 0.95 && fieldOpacity > 0.9 && s.contact > 0.55;
      if (whole && formedAt < 0) formedAt = time;
      if (!atContact) formedAt = -1;
      socialBanners.forEach((bn, i) => {
        // he stands for a moment, then the banners build one after another
        // only once he is whole again: then they build on their own clock, one after another
        const t = atContact && formedAt > 0 ? Math.min(1, Math.max(0, (time - formedAt - 0.6 - i * 0.45) / 2.4)) : 0;
        bn.u.uT.value = t;
        bn.u.uTime.value = time;
        (bn.u.uHand.value as THREE.Vector3).copy(bn.side < 0 ? hands.l : hands.r).applyMatrix4(points.matrixWorld);
        bn.pts.visible = t > 0.001 && t < 0.999;
        bn.mesh.visible = t > 0.35;
        /* It loses the signal now and then, like his Z: the mark jumps, its red and cyan pull
           apart, it stretches for a frame — in short bursts, at intervals rolled fresh each time. */
        if (time > bn.next) { bn.until = time + 0.15 + Math.random() * 0.25; bn.next = bn.until + 1.5 + Math.random() * 3; }
        const tearing = t >= 0.999 && time < bn.until && !reducedMotion;
        const jig = tearing ? (Math.random() - 0.5) * 0.5 : 0;
        bn.mesh.position.copy(bn.base);
        bn.mesh.translateX(jig);
        bn.mesh.scale.set(tearing && Math.random() < 0.3 ? 1.15 : 1, tearing && Math.random() < 0.2 ? 0.9 : 1, 1);
        bn.ghosts.forEach((gm, gi) => {
          gm.visible = tearing;
          gm.position.set((gi ? 1 : -1) * (0.12 + Math.random() * 0.35), (Math.random() - 0.5) * 0.12, 0.01);
        });
        bn.clip.constant = t >= 0.999 ? 1e4 : bn.bottom + bn.h * Math.min(1, Math.max(0, (t * 1.35 - 0.35) / 0.9));
        const out = signals.socials[i];
        out.on = t >= 0.999;
        if (!out.on) return;
        const g2 = (bn.mesh.geometry as THREE.PlaneGeometry).parameters;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          corner.set((cx * g2.width) / 2, (cy * g2.height) / 2, 0).applyMatrix4(bn.mesh.matrixWorld).project(camera);
          const sx = (corner.x * 0.5 + 0.5) * innerWidth, sy = (-corner.y * 0.5 + 0.5) * innerHeight;
          x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
        }
        Object.assign(out, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
      });
      for (let i = socialBanners.length; i < signals.socials.length; i++) signals.socials[i].on = false;
    }
    {
      // lub-dub: two beats close together, then a rest
      const P = 1.0, ph = time % P; // one beat a second
      const beat = Math.exp(-Math.pow((ph - 0.05) / 0.06, 2)) + 0.65 * Math.exp(-Math.pow((ph - 0.3) / 0.07, 2));
      // (on the landing, it lights as the beam passes his chest, not once he is whole: seen within the ride)
      const show = key.startsWith('mascot:') && !scrubbing && u.uProgress.value > 0.9 && (u.uAurora.value > 0.5 || lean) && (!onIntro || reveal > 0.75) ? fieldOpacity * mascotVisible : 0;
      heartShow = damp(heartShow, show, 4, dt);
      heart.visible = heartShow > 0.01;
      heart.scale.setScalar(1 + beat * 0.22);
      // up close it would fill the screen with white: held down as the camera comes in
      const close = 1 - 0.3 * bridgeZoom;
      heartMat.opacity = heartShow * (0.55 + 0.45 * beat) * close;
      heartGlow.scale.setScalar(1.25 + beat * 0.5);
      (heartGlow.material as THREE.MeshBasicMaterial).opacity = heartShow * beat * 0.18 * close;
      // (the stand-in for the glow, where there is none: wider and brighter as the camera comes in to it)
      heartHalo.visible = !glowOn;
      heartHalo.scale.setScalar(2.4 + beat * 0.5 + bridgeZoom * 1.2);
      (heartHalo.material as THREE.MeshBasicMaterial).opacity = heartShow * (0.32 + 0.22 * beat) * (0.25 + 0.75 * bridgeZoom); // (faint while he stands in the city: it is the zoom in it belongs to)
    }
    /* ---- AI & Automation: built ahead of time, drawn only while it is on screen. A phone has no AI
       world: the page draws its chip (AiNetwork.tsx), the hand-over is to the dark, and once it is
       dark nothing is drawn here at all ---- */
    {
      const ai = signals.ai;
      if (!aiWorld && !phone && (ai.warm || ai.mix > 0)) {
        aiWorld = createAiWorld(renderer, curPr);
        aiWorld.setGlow(glowOn);
        aiWorld.render(dt, time, 0, 0, 0); // compile it now, not on the first frame of the transition
      }
      // a touch screen can't hold both worlds for long: once the page is well past it, it is freed (and
      // built again ahead of the way back)
      aiIdle = aiWorld && isMobile && !ai.warm && ai.mix === 0 ? aiIdle + dt : 0;
      if (aiWorld && (phone || aiIdle > 1.5)) {
        aiPass.uniforms.tAi.value = null;
        aiWorld.dispose();
        aiWorld = null;
        aiIdle = 0;
      }
      const on = ai.mix > 0.0001 && (!!aiWorld || phone);
      aiPass.enabled = on;
      const full = ai.mix >= 0.9999;
      renderPass.enabled = !full;
      if (glow) {
        // the bloom, while there is a city to see: the landing brings it in as the board comes away from
        // the screen (the board fills it at first, and must meet the page's own picture without a seam)
        glowIn = onIntro && s.intro < 0.2 ? smooth(0.015, 0.12, s.intro) : damp(glowIn, 1, 3, dt);
        glow.strength = 0.45 * glowIn;
        glow.enabled = glowOn && !full;
      }
      // (the lift: a little with the glow, more without it, easing between)
      // (eased over a few seconds: the glow coming or going is a change the eye would otherwise see as
      // the whole picture pumping brighter and dimmer)
      // the picture's brightness (CITY_BRIGHT, above): the board's own while it fills the screen, the AI world's as it takes over
      bright = 1 + (CITY_BRIGHT - 1) * (onIntro && s.intro < 0.2 ? smooth(0.015, 0.12, s.intro) : 1) * (1 - ai.mix);
      if (lift) { liftNow = damp(liftNow, liftExp(!!glow && glowOn), 0.7, dt); renderer.toneMappingExposure = liftNow * bright; }
      else if (!isMobile) renderer.toneMappingExposure = bright;
      /* The AI world is a dark one, dim neon traces on black, and the filmic curve the city is lifted
         through crushes exactly that: its toe takes a dim light down to half, and the traces all but
         went out (half the full computer's light there). Once the hand-over is past halfway, inside its
         glitch, its picture goes out as a full computer's does, plain; back to the curve halfway on the
         way out. Only while the hand-over's pass is drawing: then the output pass alone depends on it
         (the scene goes into the composer's buffer, never straight to the screen), and both of its
         programs were made behind the count */
      if (lift) {
        const tm = on && ai.mix > 0.5 ? THREE.NoToneMapping : CITY_TONE;
        if (renderer.toneMapping !== tm && (on || tm === CITY_TONE)) renderer.toneMapping = tm;
      }
      if (on) {
        if (aiWorld) { const ta = performance.now(); aiPass.uniforms.tAi.value = aiWorld.render(dt, time, ai.play, signals.pointer.x, signals.pointer.y); aiMs += performance.now() - ta; }
        aiPass.uniforms.uMix.value = ai.mix;
        aiPass.uniforms.uMode.value = ai.mode;
        aiPass.uniforms.uTime.value = time;
      } else aiWorld?.sleep();
      // once it is all the AI section's, a phone draws nothing more: one clean dark frame (the hand-over's
      // last still has its tear in it), then the canvas keeps it
      if (phone && full) {
        if (!dark) {
          renderer.setRenderTarget(null);
          renderer.setClearColor(0x040509, 1);
          renderer.clear();
          renderer.setClearColor(0x000000, 1);
          dark = true;
        }
        // (the frames here are the page's, not the picture's: the governor doesn't count them)
        late.at = now; late.n = 0; late.long = 0; late.idle = 0;
        frameStart = 0; // (not a drawn frame: the next one's whole isn't measured from it)
        return;
      }
      dark = false;
    }
    /* the governor, once a second: a second with more than a sixth of its frames late steps the picture
       down a notch at once; five comfortably quick seconds in a row step it back up, one notch, unless a
       notch up has just failed (see quality, above), and only while the page is still (a change remakes
       the picture's buffers: a hitch, which a ride would show). The second after a change isn't judged:
       its first frames pay for the new buffers */
    /* Each section keeps what it last settled at. They cost very different amounts (the work's tower,
       its city dissolved round it, a fraction of the train's ride through the whole city, and the chip
       more than either): the governor learns each one's best once, and coming into it again the
       picture is at once what it held there, rather than shaking while it is learnt again (the work
       left at the chip's softer picture, or the train's ride at the work's sharper one) */
    if (s.section !== heldFor) {
      if (heldFor) held.set(heldFor, { level, thin });
      const h = held.get(s.section);
      if (h && !probe) {
        // (not in the middle of a ride: a new resolution's first frame is a lurch in it. Once it lands)
        if (h.level !== level) { if (now < signals.rideEnd) heldLevel = h.level; else setLevel(h.level); }
        if (h.thin !== thin) setThin(h.thin);
      }
      heldFor = s.section;
      late.at = now; late.n = 0; late.long = 0; late.idle = 0; // (the new section judged on its own frames)
    }
    if (heldLevel !== null && now >= signals.rideEnd && !probe) setLevel(heldLevel);
    if (now - late.at > 1000 && !pinned) {
      /* late: a refresh missed. A phone held to 30 frames a second (iOS's Low Power Mode does it) runs
         every frame at 33ms, steadily; that is its pace, not lateness, and nothing here would mend it */
      const dts = late.dts.subarray(0, late.n).sort(), n = late.n;
      const steady30 = n > 10 && dts[Math.floor(n * 0.2)] > 0.03 && dts[Math.floor(n * 0.8)] < 0.036;
      /* A computer's steady 30 can be either: the browser holding it there (Chrome's Energy Saver, on
         battery), or graphics that need a little more than a refresh for every frame and settle into
         every other one just as steadily (a weak laptop's, in the city). Told apart by the frames that
         draw nothing (the landing, before the cursor moves; or the try, below). A phone's is its own, and
         so is ours */
      const capped = steady30 && (isMobile || thirty || capKnown === 'browser');
      /* (only judged on frames that drew the picture: with nothing to draw, the DIZRUPT screen, the
         browser may well take its frames at 30 by itself, and that says nothing about the graphics) */
      const drawing = late.idle <= n * 0.1;
      /* (asked when the frames are at a steady 30 nobody asked for: at most once a minute until it is
         known, and once it is known to be the graphics, only every five minutes, in case the browser's
         cap has come on since (the battery run down). Each try holds the picture still for a moment) */
      const unsure = steady30 && !capped && capKnown !== 'browser' && now - probedAt > (capKnown ? 300000 : 60000);
      const period = capped ? 1 / 30 : 1 / 60;
      let slow = late.long;
      for (let i = 0; i < n; i++) if (dts[i] > period * 1.45) slow++;
      const share = n + late.long ? slow / (n + late.long) : 0;
      /* Neither the glow nor the pace is the governor's to take. The glow is the picture's light: taken,
         the whole picture went dark for a few seconds while the lift caught up, on any computer. And a
         steady 30 is no fix for a laptop that should hold 50 to 60: what it can still take is the
         resolution and his points, nothing else */
      const gpuShare = cost.gpu >= 0 && cost.frame > 0 ? cost.gpu / cost.frame : -1;
      // (where the chip's time isn't known yet, or at all, only a lean computer's chip is taken to be busy)
      const gpuBusy = gpuShare < 0 ? lean : gpuShare > 0.45;
      /* And in Safari, where that time is the fence's (gpuFence), the picture is made softer or sparser
         only when it is the chip that is behind. Frames late for anything else (the browser's own work,
         the page's, a screen being recorded) are left as they are: a softer, thinner picture would mend
         none of it, and Safari was left with one, his points halved and the city blurred, still late.
         Where the browser times the chip itself (Chrome), every step
         is as it was: its query times the frame's draw alone, not the rest of what the chip is asked to
         do, which the picture's resolution can still relieve. Nor on a lean computer (an Intel Mac, in
         Safari): its graphics are what was found weak before anything was drawn, the fence's reading
         of them runs from a couple of ms to fifty from one second to the next, and a quiet one must
         never hold a picture there that the chip can't draw */
      const soften = !!gpuExt || lean || gpuShare < 0 || gpuBusy;
      const midRide = now < signals.rideEnd; // (a ride to a stop under way: see down)
      const down = () => {
        if (now - upAt < 10000) { holdUntil = now + hold; hold = Math.min(120000, hold * 2); }
        /* Each a notch down its own ladder (and back up it the same way, below).
           A lean computer: down to 1x, his points thinned, only then softer than 1x.
           A full computer: down to its lowest resolution, then his points */
        const step = (s: number) => setThin(Math.max(0.5, thin - s));
        /* In the middle of a ride, nothing that rebuilds the picture: a new resolution remakes its
           buffers, and the first frame at it is a long one, a lurch in the train's run, on a slow
           computer most of all, whose rides are when its frames run late. His points are thinned
           (nothing to remake); the resolution waits for the train to pull in, and is judged on what the
           frames cost then */
        if (midRide) {
          if (soften && thin > 0.5) step(0.25);
        } else if (lean) {
          if (soften && level < oneX()) setLevel(level + 1);
          else if (soften && thin > 0.5) step(0.25);
          else if (soften && level < levels.length - 1) setLevel(level + 1);
        } else {
          if (soften && level < levels.length - 1) setLevel(level + 1);
          else if (soften && thin > 0.5) step(0.25);
        }
      };
      const up = () => {
        // (in Safari, with the chip keeping up, the resolution comes back before his points do)
        if (!soften || lean) {
          if (level > oneX()) setLevel(level - 1);
          else if (thin < 1) setThin(Math.min(1, thin + 0.25));
          else setLevel(level - 1);
        } else {
          if (thin < 1) setThin(Math.min(1, thin + 0.25));
          else setLevel(level - 1);
        }
        upAt = now;
      };
      /* the try (below): still a steady 30 with nothing drawn, the browser's, and the governor judges
         frames against 30 from then on; 60, it was the graphics, and a steady 30 is lateness like any
         other, which the resolution and his points answer */
      if (!drawing || probe) goodFor = 0; // (nothing drawn, nothing to judge: neither way, nor the try)
      else if (unsure) {
        /* the try: a second and a half drawing nothing (the picture holds its last frame), while the
           page is still, never in the middle of a ride. Frames still at a steady 30 with no graphics to
           wait for are the browser's doing (Chrome's Energy Saver); at 60, it was the graphics. (It was
           tried at the cheapest picture before, which on a laptop whose cheapest picture takes a frame
           and a half looked the same as the browser's cap, and was taken for it) */
        if (now - qualityAt >= 900 && now > signals.rideEnd) { probe = { at: now }; probedAt = now; idleDts.length = 0; }
        goodFor = 0;
      } else if (now - qualityAt < 900) goodFor = 0;
      /* (a few late frames a second, every second, is the shake that reads as jitter: a frame rate in the
         fifties, one frame in ten held twice as long. Two such seconds running step down too: one alone
         is a hitch, not a pace) */
      else if (share > 0.16 || (share > 0.06 && lateRun)) {
        const more = () => soften && (midRide ? thin > 0.5 : level < levels.length - 1 || thin > 0.5);
        if (more()) down();
        // (most of the second's frames late: two notches, so a section far over budget shakes for a second or two, not five)
        if (share > 0.5 && more() && now - upAt >= 10000) down(); // (not after a notch up that failed: that one goes back one, and waits)
        goodFor = 0;
      } else if (share < 0.03) {
        if (++goodFor >= 5 && (level > 0 || thin < 1) && now > holdUntil && now > signals.rideEnd) { up(); goodFor = 0; }
      } else goodFor = 0;
      lateRun = drawing && share > 0.06 && share <= 0.16;
      late.at = now; late.n = 0; late.long = 0; late.idle = 0;
    }
    if (unsent.length && now > signals.rideEnd && frameNo % 10 === 0) sendOne(); // (still: no ride under way)
    /* the DIZRUPT screen: the canvas is under solid black until the hole the cursor opens has opened.
       A phone has no cursor, so until it is touched nothing of the picture can be seen, and drawing
       it would only be work: the frame's state is kept up, the picture is skipped */
    // (and under a page that covers it all, components/fonts: nothing of it can be seen either)
    if ((lean && landing && !view && !preview && signals.introHole < 0.02) || probe || signals.covered) {
      late.idle++; frameStart = 0;
      if (rawDt < 0.25) learnCap(rawDt, !!probe);
      if (probe && (now - probe.at > 1500 || idleDts.length === 0)) { probe = null; qualityAt = now; }
      return;
    }
    idleDts.length = 0; // (a drawn frame: the idle run, if any, is over)
    if (undrawn) { frameStart = 0; return; } // (everything moved on, nothing drawn or sent: the canvas keeps its last picture)
    /* With no glow and no hand-over under way the composer has nothing to add: the picture is drawn
       straight to the screen, which saves a pass over every pixel and the 16-bit buffer the composer
       draws into (on integrated graphics, Safari's above all, a frame's worth of both). The output
       (the tone mapping, sRGB) is the renderer's own either way, the same picture. */
    const td = performance.now();
    gpuBegin();
    if (direct()) renderer.render(scene, camera);
    else composer.render();
    gpuEnd();
    gpuFence(td);
    const tEnd = performance.now();
    costAcc.draw += tEnd - td; costAcc.boards += boardsMs; costAcc.ai += aiMs; costAcc.logic += td - frameStart - boardsMs - aiMs; costAcc.n++;
    if (counting) { const r = renderer.info.render; costAcc.calls += r.calls; costAcc.tris += r.triangles; costAcc.points += r.points; }
    if (tEnd - costAcc.at > 1000) {
      const n = Math.max(1, costAcc.n);
      cost.logic = costAcc.logic / n; cost.boards = costAcc.boards / n; cost.ai = costAcc.ai / n; cost.draw = costAcc.draw / n; cost.frame = costAcc.frame / n;
      cost.calls = costAcc.calls / n; cost.tris = costAcc.tris / n; cost.points = costAcc.points / n;
      if (gpuExt) cost.gpu = costAcc.gpuN ? costAcc.gpu / costAcc.gpuN : cost.gpu;
      // (too few to go on, a slow second's: kept for the next)
      else if (fenceMs.length >= 3) { fenceMs.sort((a, b) => a - b); cost.gpu = fenceMs[fenceMs.length >> 1]; fenceMs.length = 0; }
      costAcc.logic = costAcc.boards = costAcc.ai = costAcc.draw = costAcc.frame = costAcc.n = costAcc.gpu = costAcc.gpuN = costAcc.calls = costAcc.tris = costAcc.points = 0; costAcc.at = tEnd;
    }
  }
  frame();

  /* ?perf's "Time parts": what each part of the picture costs this machine, in this view, now. The frame
     as it stands is drawn again and again, each timed to its last pixel as the benchmark is, whole and
     then without each part in turn (the scene's, and the city's own): the difference is that part's.
     The glow too, and the welcome board's redrawing and sending (a canvas, sent whole to the GPU every
     time it changes); where the hand-over shows the AI world, its own picture with it (its scene's
     parts and its glow, drawn first as the frame draws it). Lights are never taken out (that would rebuild every shader). Only when asked:
     the page holds still for a few seconds while it measures */
  const breakdown = () => {
    const gl = renderer.getContext(), px = new Uint8Array(4);
    // where the hand-over shows the AI world, its own picture is drawn first, as the frame draws it (frame(): aiWorld.render)
    const aiw = aiPass.enabled && aiWorld ? aiWorld : null, at = clock.getElapsed(), sa = signals.ai, pt = signals.pointer;
    const draw = () => {
      if (aiw) aiPass.uniforms.tAi.value = aiw.render(0, at, sa.play, pt.x, pt.y);
      if (direct()) renderer.render(scene, camera); else composer.render();
    };
    // a frame's cost: three drawn back to back and waited for (the wait shared between them), the middle of three such
    const time = (before?: () => void) => {
      const runs: number[] = [];
      for (let r = 0; r < 3; r++) {
        const t0 = performance.now();
        for (let i = 0; i < 3; i++) { before?.(); draw(); }
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        runs.push((performance.now() - t0) / 3);
      }
      return runs.sort((a, b) => a - b)[1];
    };
    // each part against the whole frame timed just before it: a machine warming or cooling as it goes
    // doesn't count. Put back however the timing ends (an error included)
    const less = (off: () => void, on: () => void) => { const whole = time(); off(); try { return whole - time(); } finally { on(); } };
    const hide = (os: THREE.Object3D[]) => () => os.forEach((o) => (o.visible = false));
    const show = (os: THREE.Object3D[]) => () => os.forEach((o) => (o.visible = true));
    const count = (o: THREE.Object3D) => (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : ((o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined)?.attributes.position?.count ?? 0;
    const named = new Map<THREE.Object3D, string>([[field.group, 'mascot & particles'], [city.group, 'city (all of it)'], [billboard.group, 'welcome board'], [tower.group, 'work tower'], [line.group, 'train line & stations'], [trainSolid, 'train']]);
    const label = (o: THREE.Object3D) => { const n = count(o); return `${named.get(o) ?? (o.name || o.type)}${n ? ` (${n >= 1000 ? `${Math.round(n / 1000)}k` : n})` : ''}`; };
    const shown = (o: THREE.Object3D) => o.visible && !(o as THREE.Light).isLight;
    const parts: [string, number][] = [];
    time(); time(); // (the first may pay for something else)
    const all = time();
    // the city's picture, where it is drawn (not once the AI world has the whole screen)
    if (renderPass.enabled) {
      for (const o of scene.children.filter(shown)) parts.push([label(o), less(hide([o]), show([o]))]);
      // the city's own: each that is big (a thousand points or corners) or drawn as points on its own; the many small pieces (signs, screens) together
      const cityParts = city.group.children.filter(shown);
      const big = cityParts.filter((o) => (o as THREE.Points).isPoints || count(o) >= 1000), small = cityParts.filter((o) => !big.includes(o));
      for (const o of big) parts.push([`city › ${label(o)}`, less(hide([o]), show([o]))]);
      if (small.length) parts.push([`city › ${small.length} small pieces together`, less(hide(small), show(small))]);
      if (glow?.enabled) parts.push(['glow (and the passes it needs)', less(() => (glow.enabled = false), () => (glow.enabled = true))]);
    }
    // the AI world's: what is in its scene, and its own passes
    if (aiw) {
      for (const o of aiw.scene.children.filter(shown)) parts.push([`AI › ${label(o)}`, less(hide([o]), show([o]))]);
      const { glow: ag, clamp } = aiw.passes;
      if (ag?.enabled) parts.push(['AI › its glow (and the clamp before it)', less(() => { ag.enabled = false; if (clamp) clamp.enabled = false; }, () => { ag.enabled = true; if (clamp) clamp.enabled = true; })]);
      // and, once it has the whole screen, the page's passes it goes out through (the hand-over's, the output)
      if (!renderPass.enabled) parts.push(['AI › the hand-over and output passes', time() - (() => { const t0 = performance.now(); for (let r = 0; r < 3; r++) aiw.render(0, at, sa.play, pt.x, pt.y); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return (performance.now() - t0) / 3; })()]);
    }
    // (only where the frame redraws it: on screen, a tenth of it or more: due(), above)
    if (billboard.group.visible && billboard.material.opacity > 0.05 && shareOf(billboard.plane) >= 0.1) parts.push(['welcome board, redrawn and sent', time(() => billboard.draw(clock.getElapsed())) - time()]);
    return { all, parts: parts.filter(([, ms]) => ms >= 0.3).sort((a, b) => b[1] - a[1]) };
  };

  const api = { triggerGlitch, field, index, windowField, camera, scene, signals, renderer, breakdown, hold: (on: boolean) => { undrawn = on; }, get aiWorld() { return aiWorld; }, pin: (pr: number, th = thin, t30 = thirty, gl = glowOn) => { pinned = true; let i = 0; levels.forEach((v, j) => { if (Math.abs(v - pr) < Math.abs(levels[i] - pr)) i = j; }); setLevel(i); setThin(th); setThirty(t30); setGlow(gl); }, quality: () => ({ frames: frameNo, cost, low: curPr < pixelRatio, base: pixelRatio, thin, pr: curPr, levels, bench, tier: TIER, why: TIER_WHY, gpu: GPU, gpuMs: GPU_MS, glow: glow ? glowOn : null, fps30: thirty, cap: capKnown, trying: !!probe }), ...api0 };
  (window as unknown as { engine: typeof api }).engine = api;

  return {
    ...api,
    dispose() {
      cancelAnimationFrame(raf);
      clearTimeout(glitchTimer);
      clearTimeout(presentTimer);
      removeEventListener('resize', resize);
      renderer.dispose();
    },
  };
}
