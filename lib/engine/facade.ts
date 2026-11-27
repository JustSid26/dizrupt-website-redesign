import * as THREE from 'three';
import { lean } from './config';

/* =========================================================
   Real facades, drawn in the shader so the whole city costs one
   pass: brick walk-ups with fire escapes and cornices, limestone
   and granite with Art Deco piers, glass curtain walls that
   reflect the sky, white concrete grids — each with windows set
   in frames, some lit from inside, and a row of shopfronts along
   the street. Lit by the sky and a low sun (blue hour) or the
   moon (night); both come from the uniforms below, eased between.

   All colour here is in linear light.
   ========================================================= */
export const MAT = { BROWNSTONE: 0, BRICK: 1, LIMESTONE: 2, GLASS: 3, CONCRETE: 4, GRANITE: 5, STEEL: 6 } as const;

export function lightingUniforms() {
  return {
    uSunDir: { value: new THREE.Vector3(0.35, 0.22, -0.9).normalize() },
    uSunCol: { value: new THREE.Color(0.5, 0.3, 0.22) },
    uSkyTop: { value: new THREE.Color(0.022, 0.045, 0.13) },
    uSkyHorizon: { value: new THREE.Color(0.13, 0.12, 0.19) },
    uAmbient: { value: 0.85 },
    uLit: { value: 0.4 }, // how many are in: the share of office floors and of homes with their lights on (facade(): who is in)
    uNight: { value: 0 },
  };
}

/** Blue hour (0) → full night (1). */
export function setMode(u: ReturnType<typeof lightingUniforms>, night: number) {
  const k = night;
  u.uNight.value = k;
  u.uSunDir.value.set(0.35, 0.22 + 0.25 * k, -0.9).normalize();
  u.uSunCol.value.setRGB(0.75 * (1 - k) + 0.06 * k, 0.45 * (1 - k) + 0.075 * k, 0.32 * (1 - k) + 0.13 * k);
  // (full night is a dark night: the sky black overhead, the least of the city's own light at the horizon)
  u.uSkyTop.value.setRGB(0.022 * (1 - k) + 0.0008 * k, 0.045 * (1 - k) + 0.001 * k, 0.13 * (1 - k) + 0.0026 * k);
  u.uSkyHorizon.value.setRGB(0.13 * (1 - k) + 0.006 * k, 0.12 * (1 - k) + 0.006 * k, 0.19 * (1 - k) + 0.009 * k);
  u.uAmbient.value = 0.85 * (1 - k) + 0.12 * k;
  u.uLit.value = 0.38 + 0.22 * k; // (more in as the night comes on; a lean computer the same, now it has the glow too)
}

export const FACADE_GLSL = /* glsl */ `
uniform vec3 uSunDir, uSunCol, uSkyTop, uSkyHorizon;
uniform float uAmbient, uLit, uNight, uTime;
/* the share of what facade() returned that is light from inside (lit rooms, shops, signs, the warning
   lights), so the city's dimming and its haze can take less of it than of the walls: a dimmed city's
   lights still shine (city.ts) */
vec3 fGlow;
float fhash(vec2 p, float s) { return fract(sin(dot(p, vec2(127.1, 311.7)) + s * 91.3) * 43758.5453); }
// a box from lo to hi in a cell, its edges softened by w (a pixel's share of the cell): clean at any size
float aaBox(vec2 f, vec2 lo, vec2 hi, vec2 w) {
  vec2 a = smoothstep(lo - w, lo + w, f) * (1.0 - smoothstep(hi - w, hi + w, f));
  return a.x * a.y;
}
/* the same, each way drawn as its average where the cells are too small to see that way (farA: across,
   up). A face seen edge on has windows under a pixel across but floors still a few pixels tall: its
   floors stay lines, not a grey wash */
float aaBoxFar(vec2 f, vec2 lo, vec2 hi, vec2 w, vec2 farA) {
  vec2 a = smoothstep(lo - w, lo + w, f) * (1.0 - smoothstep(hi - w, hi + w, f));
  a = mix(a, hi - lo, farA);
  return a.x * a.y;
}
vec3 skyAt(vec3 d) {
  float h = clamp(d.y, -0.2, 1.0);
  return mix(uSkyHorizon, uSkyTop, smoothstep(0.0, 0.6, h)) * (h < 0.0 ? 0.35 : 1.0);
}
/* A room behind a lit window, seen through it (interior mapping): the ray from the eye carried on into
   a box the window's cell wide and tall and a room deep, and whichever of its faces it meets first
   shaded as a room lit from its ceiling: the ceiling brightest under the lamp, the walls less, the
   floor least, all of it dimmer further in. So a lit window has a room in it that moves as the camera
   does, not a flat square of colour. q: the point on the glass (world units from the cell's corner,
   across and up); v: the ray in the face's own frame (across, up, in) */
float roomAt(vec2 q, vec3 v, vec2 cell, float depth) {
  vec3 d = vec3(v.x >= 0.0 ? max(v.x, 1e-4) : min(v.x, -1e-4), v.y >= 0.0 ? max(v.y, 1e-4) : min(v.y, -1e-4), max(v.z, 1e-3));
  vec2 side = (vec2(d.x > 0.0 ? cell.x : 0.0, d.y > 0.0 ? cell.y : 0.0) - q) / d.xy;
  float back = depth / d.z;
  float t = min(min(side.x, side.y), back);
  vec3 h = vec3(q, 0.0) + d * t;
  float k = h.z / depth, s;
  if (t == back) s = 0.65 + 0.5 * h.y / cell.y;
  else if (t == side.y) s = d.y > 0.0 ? 1.3 - 0.6 * length(vec2(h.x / cell.x, k) - 0.5) : 0.35 + 0.15 * k;
  else s = 0.7 + 0.45 * h.y / cell.y;
  return s * (1.0 - 0.25 * k);
}
// mat: see MAT; tint varies each building's stone or brick; u: across the face, y: up it (world units)
vec3 facade(vec3 wp, vec3 n, vec3 view, float mat, vec3 tint, float seed, float u, float width, float y, float h, float groundY) {
  // storey heights and window spacing, fine enough that a tower has the hundreds of windows a real one does
  float fh = mat < 1.5 ? 0.3 : mat < 2.5 ? 0.24 : mat < 3.5 ? 0.22 : mat < 4.5 ? 0.3 : 0.24;
  float bay = mat < 1.5 ? 0.26 : mat < 2.5 ? 0.2 : mat < 3.5 ? 0.2 : mat < 4.5 ? 0.3 : 0.2;
  vec2 cell = vec2(u / bay, y / fh);
  vec2 id = floor(cell);
  vec2 f = fract(cell);
  /* How much of a window's cell one pixel covers, across and up (taken here, before anything branches).
     Every edge below is softened by it, so a window a few pixels across has clean edges, not stair-
     steps; and where a window is smaller than about a pixel it is drawn as its average (the share of
     the cell it covers, the share of rooms lit, their mean lamp) rather than as noise that crawls as the
     camera moves. The same for the bricks' courses and the curtain walls' mullions. Low resolutions
     (a weak computer's 1x or less) need it most; it costs a few sums a pixel */
  vec2 px = max(fwidth(cell), vec2(1e-4));
  vec2 w = min(px * 0.7, vec2(0.2));
  // (from under ~3px a window, each way: under it, the windows' grid crawled as dots)
  vec2 farA = smoothstep(vec2(0.35), vec2(0.8), px);
  float far = max(farA.x, farA.y);
  vec2 bk = vec2(u / 0.06 + mod(floor(y / 0.025), 2.0) * 0.5, y / 0.025);
  vec2 bpx = fwidth(bk);
  float brickFar = smoothstep(0.35, 0.9, max(bpx.x, bpx.y));
  // the wall
  vec3 wall;
  if (mat < 1.5) {
    // brick: courses and a little variation from brick to brick, mortar between
    float mortar = mix(clamp(step(0.88, fract(bk.y)) + step(0.94, fract(bk.x)), 0.0, 1.0), 0.17, brickFar);
    wall = mix(tint * (0.8 + 0.4 * mix(fhash(floor(bk), seed), 0.5, brickFar)), vec3(0.2, 0.18, 0.16), mortar * 0.6);
  } else if (mat < 2.5) {
    // limestone, with the Art Deco piers standing proud between the windows
    float pier = 1.0 - smoothstep(0.12, 0.16, abs(f.x - 0.5) > 0.36 ? 0.0 : 1.0);
    wall = tint * (0.9 + 0.1 * fhash(vec2(floor(y / 0.2), floor(u / 0.6)), seed)) * (1.0 + pier * 0.15);
  } else if (mat < 3.5) {
    wall = vec3(0.02, 0.025, 0.035); // the spandrels of a curtain wall
  } else if (mat < 4.5) {
    wall = vec3(0.5, 0.5, 0.48);
  } else if (mat < 5.5) {
    wall = tint * 0.35;
  } else {
    wall = vec3(0.55, 0.57, 0.6);
  }
  // the window in this cell
  vec2 lo = mat < 1.5 ? vec2(0.26, 0.28) : mat < 2.5 ? vec2(0.3, 0.26) : mat < 3.5 ? vec2(0.03, 0.08) : mat < 4.5 ? vec2(0.16, 0.16) : vec2(0.22, 0.26);
  vec2 hi = vec2(1.0) - (mat < 3.5 && mat > 2.5 ? vec2(0.03, 0.03) : lo * vec2(1.0, 0.7));
  float inWin = aaBoxFar(f, lo, hi, w, farA);
  float frame = aaBoxFar(f, lo - 0.05, hi + 0.05, w, farA) - inWin;
  // not at the corners, not on the shopfront floor, not above the roof line
  float usable = step(0.1, u) * step(u, width - 0.1) * step(fh * 1.05, y) * step(y, h - 0.08);
  inWin *= usable; frame *= usable;
  /* Who is in. An office (limestone, glass, concrete, granite) lights a whole floor at a time, with a
     dark stretch or two along it, and has a few late desks lit on the floors that have gone home; a home
     (brownstone, brick) a flat at a time, three windows, most of its rooms on, and now and then a single
     window in a dark one. So the lit windows fall into floors and flats, as a real city's at night do,
     not a scatter of squares. Too small to see one by one, each is drawn as the share of them lit */
  bool office = mat > 1.5;
  float home = floor(id.x / 3.0);
  float on, share;
  if (office) {
    float floorOn = step(1.0 - uLit * 0.8, fhash(vec2(id.y, 17.0), seed));
    float stretch = step(0.3, fhash(vec2(floor(id.x / 4.0), id.y + 31.0), seed));
    on = floorOn * stretch * step(0.1, fhash(id, seed)) + (1.0 - floorOn) * step(0.985, fhash(id + 3.0, seed));
    // (too small to see the windows along it: the floor's own share of them lit, so a lit floor is a line)
    on = mix(on, floorOn * 0.63 + (1.0 - floorOn) * 0.015, farA.x);
    share = uLit * 0.8 * 0.63 + (1.0 - uLit * 0.8) * 0.015;
  } else {
    float flatOn = step(1.0 - uLit * 0.75, fhash(vec2(home, id.y), seed));
    on = flatOn * step(0.3, fhash(id, seed)) + (1.0 - flatOn) * step(0.985, fhash(id + 3.0, seed));
    share = uLit * 0.75 * 0.7 + (1.0 - uLit * 0.75) * 0.015;
  }
  float roomOn = mix(on, share, office ? farA.y : far);
  /* the light in it: a home's warm, tungsten, a little different flat to flat; an office floor's a cool
     white, a neutral one or a warm one, the same along the floor; and now and then a television's blue,
     flickering. Each window a little brighter or dimmer than the next (how far its lamp is from the
     glass), so a lit floor is a row of rooms, not a bar */
  /* (and each office building its own light, as a real skyline's are: some lit by LEDs, a cool blue-white
     all the way up; some golden; the rest a floor of each) */
  float fl = fhash(vec2(id.y, 23.0), seed), look = fhash(vec2(3.0, 71.0), seed);
  vec3 lamp = office ? (look < 0.3 ? (fl < 0.5 ? vec3(0.6, 0.78, 1.0) : vec3(0.74, 0.87, 1.0))
                      : look < 0.5 ? (fl < 0.6 ? vec3(1.0, 0.8, 0.5) : vec3(1.0, 0.7, 0.38))
                      : (fl < 0.4 ? vec3(0.75, 0.86, 1.0) : fl < 0.75 ? vec3(1.0, 0.9, 0.72) : vec3(1.0, 0.64, 0.3)))
                     : mix(vec3(1.0, 0.42, 0.13), vec3(1.0, 0.6, 0.26), fhash(vec2(home, id.y + 5.0), seed));
  float tv = office ? 0.0 : step(0.93, fhash(id + 11.0, seed));
  lamp = mix(lamp, vec3(0.35, 0.5, 1.0) * (0.6 + 0.4 * sin(uTime * 9.0 + fhash(id, seed) * 40.0) * sin(uTime * 2.3 + seed)), tv);
  /* (bright enough to read as lit rooms, not so bright that each lit floor carries a halo of the glow:
     a window's light was up to 1.7 its base where a bright floor, a bright window and the lamp over it met) */
  lamp *= (office ? 0.48 : 0.46) * (0.8 + 0.4 * fhash(vec2(office ? id.y : home, id.y + 9.0), seed)) * mix(0.8 + 0.4 * fhash(id + 13.0, seed), 1.0, far);
  // an office's blinds, let down to a different height in each window: the room shows under them, the slats glow over it
  float blind = office ? step(0.6, fhash(id + 19.0, seed)) * step(0.25 + 0.6 * fhash(id + 21.0, seed), f.y) : 0.0;
  lamp *= mix(1.0 - 0.6 * blind, 0.88, far);
  // (too small to see: a home's the average; an office floor keeps its own until its floors are too small too)
  vec3 officeMean = look < 0.3 ? vec3(0.3, 0.37, 0.45) : look < 0.5 ? vec3(0.45, 0.34, 0.2) : vec3(0.41, 0.4, 0.36);
  lamp = mix(lamp, office ? officeMean : vec3(0.39, 0.2, 0.075), office ? farA.y : far) * (0.95 + 0.1 * uNight);
  /* (and brighter where the window is a smaller part of its cell than a curtain wall's: a stone or brick
     building's lit window was a smaller bright patch than a glass tower's, a home's warmer light reads
     dimmer still, and next to the towers they had none of the glow theirs have) */
  lamp *= mat > 2.5 && mat < 3.5 ? 1.0 : office ? 1.5 : 1.75;
  /* (and a window close by a little dimmer: it is a big bright patch on the screen, and the glow round
     it grows with it, a glare over the near towers. From a window 2-3px across to one 20px or more) */
  lamp *= mix(0.74, 1.0, smoothstep(0.05, 0.4, max(px.x, px.y)));
  // (a lean computer's picture is lifted brighter as a whole (engine.ts: lift): its windows less, to match)
  lamp *= ${lean ? '0.82' : '1.0'};
  /* the room behind the glass, where the window is big enough to see into (roomAt); some homes with the
     curtains drawn, glowing evenly, a little brighter at the top. A room seen too small: its average */
  float inside = 1.0;
  if (far < 0.99 && on > 0.5 && inWin > 0.001) {
    vec3 across = abs(n.z) > abs(n.x) ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
    vec3 v = -view;
    float seen = roomAt(f * vec2(bay, fh), vec3(dot(v, across), v.y, -dot(v, n)), vec2(bay, fh), fh * 1.4);
    seen = mix(seen, 0.85 + 0.3 * f.y, office ? 0.0 : step(0.55, fhash(id + 7.0, seed)));
    inside = mix(seen, 1.0, far);
  }
  /* the glass: the sky in it, more at a glancing look; through it a lit room, or the dark of an empty one.
     A lit room outshines the sky's reflection in its glass, as it does from the street */
  vec3 r = reflect(-view, n);
  float fres = pow(1.0 - max(dot(n, view), 0.0), 3.0);
  float refl = (0.05 + 0.35 * fres) * (1.0 - 0.7 * roomOn);
  vec3 room = lamp * inside * roomOn + vec3(0.004, 0.005, 0.008);
  vec3 glass = skyAt(r) * refl + room * (1.0 - refl);
  // light it: the sky from above, the sun or moon from its side, darker low down among the streets
  float up = n.y * 0.5 + 0.5;
  vec3 amb = mix(uSkyHorizon * 0.6, uSkyTop, up) * uAmbient * 2.2;
  float ao = 0.45 + 0.55 * smoothstep(0.0, 3.5, y + (wp.y - groundY - y));
  // and the street's lamps, from below: the lowest floors warm, fading up the face
  vec3 street = vec3(1.0, 0.55, 0.25) * (0.2 + 0.3 * uNight) * exp(-y / 0.5);
  vec3 lit = amb * ao + uSunCol * max(dot(n, uSunDir), 0.0) * 0.8 + street;
  vec3 col = wall * lit;
  // the frame catches a little more light than the wall
  col = mix(col, (mat < 2.5 ? vec3(0.45) : vec3(0.08)) * lit, frame * 0.8);
  col = mix(col, glass, inWin);
  fGlow = room * (1.0 - refl) * inWin;
  if (mat > 2.5 && mat < 3.5) {
    // the curtain wall is all glass: mullions between, reflection over everything
    float mull = mix(1.0 - smoothstep(0.035 - w.x, 0.035 + w.x, min(f.x, 1.0 - f.x)) * smoothstep(0.05 - w.y, 0.05 + w.y, min(f.y, 1.0 - f.y)), 0.16, far);
    // (an LED-lit tower's glass is blue: its reflections, and its spandrels lit faintly from within)
    vec3 tint = look < 0.3 ? vec3(0.55, 0.8, 1.35) : vec3(1.0);
    col = mix(skyAt(r) * refl * tint * (0.8 + 0.4 * mix(fhash(vec2(id.x, 1.0), seed), 0.5, far)) + room * (1.0 - refl), vec3(0.18, 0.19, 0.2) * lit, mull);
    fGlow = room * (1.0 - refl) * (1.0 - mull);
    if (look < 0.3) { vec3 blue = vec3(0.0, 0.012, 0.035) * (1.0 - mull) * (0.6 + 0.4 * uNight); col += blue; fGlow += blue; }
  }
  // fire escapes on the brick walk-ups: a landing at every floor on alternate bays, and the stair
  if (mat > 0.5 && mat < 1.5 && mod(id.x, 4.0) < 2.0 && usable > 0.5) {
    float landing = 1.0 - smoothstep(0.04 - w.y, 0.04 + w.y, abs(f.y - 0.12));
    float stair = 1.0 - smoothstep(0.03 - w.x, 0.03 + w.x, abs(fract(cell.x * 0.5 - f.y * 0.5) - 0.5));
    float k = mix(max(landing, stair * 0.8), 0.12, far) * 0.85;
    col = mix(col, vec3(0.015), k);
    fGlow *= 1.0 - k;
  }
  // shops along the street: lit glass fronts, signs over them
  if (y < fh * 1.05 && y > 0.02) {
    float shop = step(0.08, fract(u / 0.9)) * step(fract(u / 0.9), 0.92) * step(y, fh * 0.75);
    vec3 shopLight = mix(vec3(1.0, 0.75, 0.45), vec3(0.8, 0.9, 1.0), fhash(vec2(floor(u / 0.9), 7.0), seed));
    col = mix(col, shopLight * (0.12 + 0.18 * uNight), shop * 0.9);
    fGlow = mix(fGlow, shopLight * (0.12 + 0.18 * uNight), shop * 0.9);
    float sign = step(fh * 0.78, y) * step(y, fh * 0.95) * step(0.5, fhash(vec2(floor(u / 0.9), 11.0), seed));
    vec3 signCol = 0.6 + 0.4 * cos(6.2832 * (fhash(vec2(floor(u / 0.9), 13.0), seed) + vec3(0.0, 0.33, 0.67)));
    col = mix(col, signCol * (0.15 + 0.3 * uNight), sign);
    fGlow = mix(fGlow, signCol * (0.15 + 0.3 * uNight), sign);
  }
  // a cornice along the top of the older buildings
  if (mat < 2.5 && h - y < 0.1) { col = mix(col, vec3(0.5, 0.46, 0.4) * lit, 0.7); fGlow *= 0.3; }
  /* architectural lighting, on about a third of the taller buildings, in its own colour (blue, violet,
     magenta, cyan or white, as a real skyline's lit crowns are): the top of it washed in the colour,
     brightest at the top; a lit line along the roof's edge (kept a pixel or so across however far); and
     on some, the foot of it lit from below. Light from outside the rooms, but light: it shines as theirs
     does through the haze and the dimming (fGlow) */
  if (h > 2.5 && fhash(vec2(5.0, 73.0), seed) > 0.68) {
    float pick = fhash(vec2(7.0, 79.0), seed);
    vec3 acc = pick < 0.3 ? vec3(0.15, 0.45, 1.0) : pick < 0.55 ? vec3(0.55, 0.25, 1.0) : pick < 0.75 ? vec3(1.0, 0.2, 0.6) : pick < 0.9 ? vec3(0.2, 0.85, 1.0) : vec3(1.0, 0.95, 0.88);
    float crown = smoothstep(h * 0.86, h, y) * 0.2;
    float edge = 1.0 - smoothstep(0.0, max(0.03, fwidth(y) * 1.5), abs(y - (h - 0.06)));
    float foot = step(0.5, fhash(vec2(9.0, 83.0), seed)) * exp(-y / 0.7) * 0.16;
    vec3 add = acc * (crown + edge * 1.2 + foot) * (0.6 + 0.4 * uNight);
    col += add; fGlow += add;
  }
  /* the tall towers' warning lights: red, along the top, blinking together. Kept at least a pixel or so
     across, and dimmer as they are made bigger to be so, so a far one is a steady point, not a flicker */
  if (h > 4.0 && h - y < 0.4) {
    float r0 = max(0.035, 1.5 * max(fwidth(u), fwidth(y)));
    float d = length(vec2((fract(u / 2.2) - 0.5) * 2.2, y - (h - 0.12)));
    float dot0 = (1.0 - smoothstep(r0 * 0.5, r0, d)) * min(1.0, (0.035 * 0.035) / (r0 * r0));
    vec3 warn = vec3(1.0, 0.04, 0.02) * 6.0 * dot0 * step(0.45, fract(uTime * 0.5 + seed * 3.7)) * (0.4 + 0.6 * uNight);
    col += warn; fGlow += warn;
  }
  return col;
}
`;
