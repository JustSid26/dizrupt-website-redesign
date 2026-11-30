// Mutable per-frame values shared between the DOM and the WebGL engine. Written by scroll triggers
// and listeners, read by the engine every frame. Never triggers a React render.
export type Section = 'intro' | 'solutions' | 'bridge' | 'ai' | 'projects' | 'contact';

export const signals = {
  pointer: { x: 0, y: 0, px: 0, py: 0, active: false }, // ndc (-1..1) and pixels
  scroll: {
    velocity: 0,
    section: 'intro' as Section,
    intro: 0, // 0..1 through the pinned landing
    solutions: 0, // 0..1 through the pinned solutions
    solutionIndex: 0, // which solution is on (integer)
    trainS: 0, // where his train is on its line: 0 the plaza, 1..6 the stations
    projects: 0, // 0..1 through the pinned work
    projectIndex: 0, // float index of the front card
    projectsIn: 0, // 0..1 how much the work section holds the screen
    contact: 0, // 0..1 how far the contact hand-over has come
    bridge: 0, // 0..1 through the bridge: the train back into him, then into his heart
  },
  // where the mascot looks while the count is being read, or null to follow the cursor
  glance: null as [number, number] | null,
  // the intro's staged beats, written by <Intro/>
  introBeat: 'landing' as 'landing' | 'reveal' | 'stats' | 'profile',
  // how far the hole the cursor opens in the landing's black has opened (0 none, 1 whole): while it is
  // shut nothing of the canvas can be seen, and a phone needn't draw it (engine.ts)
  introHole: 0,
  // the case page's model, when a case study is open
  caseShape: null as null | { shape: string; colors: [string, string]; spin?: boolean },
  // the spiral card being presented before its case page opens (-1 none)
  presenting: -1,
  // the menu's hovered solution takes the field over
  preview: null as null | { shape: string; colors: [string, string] },
  menuOpen: false,
  // the count's four windows on screen (the engine writes them, the landing places the numbers in them)
  statWindows: Array.from({ length: 4 }, () => ({ x: 0, y: 0, w: 0, h: 0, yaw: 0, pitch: 0 })),
  // the billboard the train is standing at, on screen (the engine writes it; Solutions puts a link on it)
  billboardHit: { x: 0, y: 0, w: 0, h: 0, on: false, index: -1 },
  rideTarget: null as number | null, // the stop a swipe sent the train to (null: follow the scroll)
  rideEnd: 0, // when the ride under way lands (performance.now ms; 0: none): a stop's own animation ends with it
  rideS: 0, // where the train actually is (it drives itself towards trainS)
  /* the ride under way, as the scroll is riding it: from where, to where, over how long, on what curve
     (SmoothScroll.tsx). The train rides the same clock (engine.ts), read at its own frame's time, rather
     than the scroll's position as it happens to arrive: on a slow computer that came unevenly, and the
     train's speed jumped from frame to frame */
  rideClock: null as null | { t0: number; ms: number; y0: number; y1: number; ease: (t: number) => number; target: number | null },
  // where the train is on its line for a scroll position (SolutionsTrain.tsx: as its trigger works it out)
  trainAt: null as null | ((y: number) => number),
  // the social skyscrapers' logos on screen at contact (the engine writes them, SocialTowers links them)
  socials: Array.from({ length: 5 }, () => ({ x: 0, y: 0, w: 0, h: 0, on: false })),
  night: 1, // 0 blue hour, 1 full night (the nav's switch)
  // AI & Automation: its own world, handed over to through a transition (lib/engine/ai)
  ai: { mix: 0, p: 0, play: 0, mode: 0, warm: false }, // p: the scroll through it; play: where its animation is
  // the AI world's chip on screen: its centre and half its width in px (the engine writes it; the
  // section's network grows out of it)
  aiChip: { x: 0, y: 0, size: 0 },
  // until when (performance.now()) the page is jumping to a place the nav sent it: scenes it passes
  // on the way should be where the scroll is at once, not play their way there
  navJumpUntil: 0,
  // the pointer turning the chip (AiAutomation.tsx): movement since the world last read it, held or not, and when it last moved
  aiGrab: { dx: 0, dy: 0, down: false, at: 0 },
  // where the Mac should grow from when something other than a billboard opens it
  macFrom: null as null | { x: number; y: number; w: number; h: number },
  workApply: null as null | (() => void), // the work's tower: draw this scroll position's frame now
  // the work's tower: each page's cluster of windows on screen (the engine writes them: workTower.ts),
  // and the page's draw for the frame
  workWindows: Array.from({ length: 16 }, () => ({ x: 0, y: 0, w: 0, h: 0, on: false, face: 1, bx: 0, by: 0, bw: 0, bh: 0 })),
  workHand: 1, // scrolling back up from the contact: how far the camera has come back to the tower (1: there)
  covered: false, // a page opaque over the whole canvas is up (the type page): the 3D isn't drawn under it
  onWorkFrame: null as null | (() => void),
  ready: false, // the engine has built everything it needs
  /* a portrait screen keeps its lower part for the copy: the AI world's picture is moved up (lift, px),
     across (shift, px) and drawn smaller (zoom) so it sits in the room left above the words
     (AiNetwork.tsx writes it). 0, 0, 1: the full screen. */
  frame: { ai: { lift: 0, shift: 0, zoom: 1 } },
  /* scenes still playing out on their own clock after the scroll has landed: while any is, a gesture
     doesn't ride on to the next stop (SmoothScroll.tsx), so every beat is seen whole */
  busy: {
    ai: false, // an AI & Automation beat playing (AiNetwork.tsx)
    handover: false, // the glitch into or out of the AI world (AiAutomation.tsx)
    morph: false, // the particles reshaping on a timer, not the scroll (engine.ts)
    train: false, // the train still pulling in to its stop (engine.ts)
  },
};
