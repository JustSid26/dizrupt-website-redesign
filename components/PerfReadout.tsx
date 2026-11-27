"use client";

import { useEffect, useRef, useState } from "react";
import { gsap } from "@/lib/gsap";
import { signals } from "@/lib/signals";

/* A readout for tuning on a real device, shown only when the address ends in ?perf: the frame rate
   over the last second, the resolution the engine chose (device pixels per CSS pixel), whether it
   has dropped to the lighter picture (and thinned his points, below that), and the section; under it,
   for each section seen so far, its frame rate, the share of its frames dropped, its worst, and what
   the picture was there. "Copy report" puts all of it on the clipboard, with the browser, the screen
   and the graphics, to be pasted where it can be read: what a weak laptop really does, section by
   section, rather than what a fast one guesses. Nothing of it runs otherwise. */
type Q = { frames?: number; cost?: { logic: number; boards: number; ai: number; draw: number; frame: number; gpu: number; calls?: number; tris?: number; points?: number }; low: boolean; base: number; thin: number; pr?: number; bench?: Record<string, number>; tier?: string; why?: string; gpu?: string; gpuMs?: number; glow?: boolean | null; fps30?: boolean; cap?: string | null; trying?: boolean };
type Eng = { renderer?: { getPixelRatio(): number; domElement?: HTMLCanvasElement }; quality?: () => Q; breakdown?: () => { all: number; parts: [string, number][] }; hold?: (on: boolean) => void };
type Section = { n: number; late: number; worst: number; time: number; at: string; drawn: number; cost: number[]; costN: number; main: number; mainN: number; mainOver: number };

// what the picture is, in a few words
const look = (q: Q | undefined, dpr: number) =>
  `${dpr.toFixed(2)}x${q?.glow === false ? ", no glow" : ""}${q?.fps30 ? ", held to 30" : ""}${q && q.thin < 1 ? `, points ${Math.round(q.thin * 100)}%` : ""}`;

export function PerfReadout() {
  const [on, setOn] = useState(false);
  const [text, setText] = useState("");
  const [copied, setCopied] = useState("");
  const report = useRef<() => string>(() => "");
  const root = useRef<HTMLDivElement>(null);
  // what "Time parts" found, a line for each time it was pressed (engine.ts: breakdown)
  const timed = useRef<string[]>([]);
  const [timing, setTiming] = useState(false);
  const [lastTimed, setLastTimed] = useState(""); // (the last one's top parts, on screen: it did something)
  useEffect(() => {
    if (!new URLSearchParams(location.search).has("perf")) return;
    setOn(true);
    let frames = 0, worst = 0, last = performance.now(), prev = last;
    // and since the page opened, per section: frames, dropped (a refresh missed), the worst, time spent, and the picture there
    const by: Record<string, Section> = {};
    const order: string[] = [];
    let drawnBefore = -1; // the 3D's own frames so far (it draws every other one, held to 30)
    const tick = () => {
      const now = performance.now();
      frames++;
      const dt = now - prev;
      worst = Math.max(worst, dt);
      prev = now;
      const eng = (window as unknown as { engine?: Eng }).engine;
      if (dt < 250) {
        const k = signals.scroll.section;
        if (!by[k]) { by[k] = { n: 0, late: 0, worst: 0, time: 0, at: "", drawn: 0, cost: [0, 0, 0, 0, 0, 0, 0, 0, 0], costN: 0, main: 0, mainN: 0, mainOver: 0 }; order.push(k); }
        const b = by[k];
        b.n++;
        const drawn = eng?.quality?.().frames ?? -1;
        if (drawn >= 0 && drawnBefore >= 0) b.drawn += drawn - drawnBefore;
        drawnBefore = drawn;
        b.time += dt;
        if (dt > 24) b.late++;
        b.worst = Math.max(b.worst, dt);
        if (b.n % 30 === 0) {
          const qq = eng?.quality?.();
          b.at = look(qq, eng?.renderer?.getPixelRatio() ?? 0);
          // (the engine's own split of a frame, as it stands: averaged over the section)
          if (qq?.cost && qq.cost.frame > 0) { const c = qq.cost; [c.logic, c.boards, c.ai, c.draw, c.frame, c.gpu, c.calls ?? 0, c.tris ?? 0, c.points ?? 0].forEach((v, i) => (b.cost[i] += v)); b.costN++; }
        }
      }
      if (now - last < 1000) return;
      const q = eng?.quality?.();
      const dpr = eng?.renderer?.getPixelRatio() ?? 0;
      const lines = (fps: boolean) => order.map((k) => {
        const b = by[k];
        const c = b.costN ? b.cost.map((v) => (v / b.costN).toFixed(1)) : null;
        // (and what a frame asked the graphics to draw: its draw calls, its triangles and points in thousands)
        const drew = b.costN && b.cost[6] > 0 ? ` · per frame: ${Math.round(b.cost[6] / b.costN)} draw calls, ${Math.round(b.cost[7] / b.costN / 1000)}k triangles, ${Math.round(b.cost[8] / b.costN / 1000)}k points` : "";
        // (and the main thread's part of a frame, the page's script, styles, layout and painting: mainFrame, below)
        const main = b.mainN ? ` · main thread ${(b.main / b.mainN).toFixed(1)}ms a frame, ${Math.round((b.mainOver / b.mainN) * 100)}% of frames over 14ms` : "";
        return `${k} ${fps ? `${Math.round((b.n * 1000) / Math.max(1, b.time))}fps (3D drawn ${Math.round((b.drawn * 1000) / Math.max(1, b.time))}/s) · ` : ""}${Math.round((b.late / b.n) * 100)}% dropped, worst ${b.worst.toFixed(0)}ms${fps && b.at ? ` · at ${b.at}` : ""}${fps && c ? ` · ms/frame: logic ${c[0]}, boards ${c[1]}, AI ${c[2]}, draw ${c[3]}, whole ${c[4]}, GPU ${+c[5] < 0 ? "n/a" : c[5]}${drew}` : ""}${main}`;
      });
      setText(`${frames} fps · worst ${worst.toFixed(0)}ms · ${dpr.toFixed(2)}x of ${devicePixelRatio}x${q?.low ? " · LIGHT" : ""}${q?.glow === false ? " · no glow" : ""}${q?.fps30 ? " · held to 30fps" : ""}${q?.trying ? " · trying for 60" : q?.cap === "browser" ? " · the browser holds 30" : ""}${q && q.thin < 1 ? ` · points ${Math.round(q.thin * 100)}%` : ""} · ${signals.scroll.section}\n`
        // which scene this device was given (lib/engine/config.ts: lean), why, and the graphics it reported
        + (q?.tier ? `${q.tier} (${q.why}) · ${(q.gpu || "graphics unnamed").replace(/^ANGLE \((.*)\)$/, "$1").slice(0, 70)}${q.gpuMs && q.gpuMs > 0 ? ` · timed ${q.gpuMs.toFixed(1)}ms` : ""}\n` : "")
        // what the benchmark timed at startup: ms a frame at each resolution it tried
        + (q?.bench && Object.keys(q.bench).length ? `test ${Object.entries(q.bench).map(([pr, ms]) => `${pr}x ${ms}ms`).join(" · ")}\n` : "")
        + lines(false).join("\n"));
      // the whole of it, for the clipboard
      report.current = () => {
        const nav = navigator as Navigator & { deviceMemory?: number };
        return [
          `dizrupt perf report · ${new Date().toISOString()}`,
          `page ${location.pathname}${location.search}`,
          `browser ${navigator.userAgent}`,
          `screen ${innerWidth}×${innerHeight} css at ${devicePixelRatio}x · ${nav.hardwareConcurrency ?? "?"} cores · ${nav.deviceMemory ?? "?"}GB`,
          `graphics ${q?.gpu || "unnamed"}${q?.gpuMs && q.gpuMs > 0 ? ` · timed ${q.gpuMs.toFixed(1)}ms` : ""}`,
          `tier ${q?.tier ?? "no 3D"} (${q?.why ?? ""}) · started at ${q?.base ?? "?"}x · now ${look(q, dpr)}${q?.cap ? ` · 30fps cap: ${q.cap}` : ""}`,
          q?.bench && Object.keys(q.bench).length ? `startup test ${Object.entries(q.bench).map(([pr, ms]) => `${pr}x ${ms}ms`).join(" · ")}` : "startup test none",
          "sections, in the order seen:",
          ...lines(true).map((l) => "  " + l),
          ...(timed.current.length ? ["parts, timed (ms a frame each costs here, the whole frame first):", ...timed.current.map((l) => "  " + l)] : ["parts, timed: none (Time parts not pressed)"]),
        ].join("\n");
      };
      frames = 0;
      worst = 0;
      last = now;
    };
    gsap.ticker.add(tick);
    /* The main thread's part of each frame: from the frame's start (its timestamp) to the end of its
       rendering, all the page's script in it, its styles, layout and painting. A message posted in the
       frame is only taken once all of that is done. Over 14ms, the frame can't be on time whatever the
       graphics do; under it with frames still late, the time is the graphics' or the compositor's */
    const mc = new MessageChannel();
    let frameAt = 0, mainRaf = 0;
    mc.port1.onmessage = () => {
      const ms = performance.now() - frameAt;
      const b = by[signals.scroll.section];
      if (!b || ms > 250) return; // (a frame held up by something else altogether: a hitch, the tab hidden)
      b.main += ms; b.mainN++;
      if (ms > 14) b.mainOver++;
    };
    const mainFrame = (t: number) => { frameAt = t; mc.port2.postMessage(0); mainRaf = requestAnimationFrame(mainFrame); };
    mainRaf = requestAnimationFrame(mainFrame);
    return () => { gsap.ticker.remove(tick); cancelAnimationFrame(mainRaf); mc.port1.close(); };
  }, []);

  const copy = async () => {
    const t = report.current();
    try {
      await navigator.clipboard.writeText(t);
    } catch {
      // (no clipboard API, or not allowed: the old way)
      const a = document.createElement("textarea");
      a.value = t;
      document.body.appendChild(a);
      a.select();
      document.execCommand("copy");
      a.remove();
    }
    setCopied("copied: paste it to whoever asked");
    setTimeout(() => setCopied(""), 3000);
  };

  /* each part of the picture timed, in the view on screen now (engine.ts: breakdown): pressed in each
     section that runs slow. The page holds still a few seconds while it measures.
     Then what the page's own layers over the 3D cost (its type, the landing's black, a project's picture
     in its window): what Safari paints and puts together on every frame, which no timing of the 3D
     sees. Real frames are counted for a moment as the page is, then with all of it hidden but the 3D
     (and this readout): the difference is theirs */
  const frameMs = (n: number) => new Promise<number>((done) => {
    const ts: number[] = [];
    const f = (t: number) => {
      ts.push(t);
      if (ts.length <= n) requestAnimationFrame(f);
      else done((ts[ts.length - 1] - ts[0]) / n);
    };
    requestAnimationFrame(f);
  });
  const timeParts = () => {
    const eng = (window as unknown as { engine?: Eng }).engine;
    if (!eng?.breakdown || timing) return;
    setTiming(true);
    setTimeout(async () => { // (a moment for the button to say so first)
      const section = signals.scroll.section;
      const at = `${section} (at ${look(eng.quality?.(), eng.renderer?.getPixelRatio() ?? 0)})`;
      let line = "", shown = "";
      try {
        const r = eng.breakdown!();
        line = `${at}: whole frame ${r.all.toFixed(1)} · ${r.parts.map(([n, ms]) => `${n} ${ms.toFixed(1)}`).join(" · ") || "no part over 0.3"}`;
        shown = `${section}: whole ${r.all.toFixed(1)}ms · ${r.parts.slice(0, 3).map(([n, ms]) => `${n} ${ms.toFixed(1)}`).join(" · ")}`;
        // the page's layers: as it is, then hidden (after a few frames to settle from the timing's hold-up)
        const canvas = eng.renderer?.domElement, body = document.body.style, mine = root.current?.style;
        await frameMs(10);
        const withThem = await frameMs(40);
        const before = [body.visibility, canvas?.style.visibility ?? "", mine?.visibility ?? ""];
        body.visibility = "hidden";
        if (canvas) canvas.style.visibility = "visible";
        if (mine) mine.visibility = "visible";
        try {
          await frameMs(10);
          const without = await frameMs(40);
          line += ` · page layers over the 3D: frames ${withThem.toFixed(1)}ms with them, ${without.toFixed(1)}ms without`;
          shown += ` · page layers ${(withThem - without).toFixed(1)}`;
        } finally {
          [body.visibility] = before;
          if (canvas) canvas.style.visibility = before[1];
          if (mine) mine.visibility = before[2];
        }
        /* and the 3D, on real frames: everything it costs as it is shown (its draw, the pictures and
           films sent up, the hand to the compositor), which the timing above, drawing it over and over
           on its own, doesn't see all of. A moment with nothing drawn (the picture holds still) */
        if (eng.hold) {
          await frameMs(10);
          eng.hold(true);
          try {
            await frameMs(10);
            const no3D = await frameMs(40);
            line += ` · real frames with the 3D not drawn: ${no3D.toFixed(1)}ms`;
            shown += ` · no 3D ${no3D.toFixed(1)}`;
          } finally {
            eng.hold(false);
          }
        }
      } catch (err) {
        // (said in the report, not lost: what failed, and where)
        line = `${line || at}: Time parts failed: ${String((err as Error)?.stack ?? err).split("\n").slice(0, 3).join(" / ").slice(0, 300)}`;
        shown = `${section}: Time parts failed (it's in the report)`;
      } finally {
        timed.current.push(line);
        setLastTimed(shown);
        setTiming(false);
      }
    }, 120);
  };

  if (!on) return null;
  return (
    <div
      ref={root}
      style={{
        position: "fixed", left: 8, bottom: 8, zIndex: 999, padding: "6px 9px", borderRadius: 6,
        background: "rgba(0,0,0,0.75)", color: "#7cf2ff", font: "500 11px/1.3 ui-monospace, Menlo, monospace", pointerEvents: "none",
      }}
    >
      <p aria-hidden style={{ margin: 0, whiteSpace: "pre" }}>{text || "measuring…"}</p>
      {lastTimed && <p aria-hidden style={{ margin: "4px 0 0", maxWidth: 560, color: "#ffd27c" }}>{lastTimed}</p>}
      <button
        type="button"
        onClick={copy}
        style={{ pointerEvents: "auto", marginTop: 6, padding: "4px 8px", border: "1px solid #7cf2ff", borderRadius: 4, background: "transparent", color: "#7cf2ff", font: "inherit", cursor: "pointer" }}
      >
        {copied || "Copy report"}
      </button>
      <button
        type="button"
        onClick={timeParts}
        style={{ pointerEvents: "auto", marginTop: 6, marginLeft: 6, padding: "4px 8px", border: "1px solid #7cf2ff", borderRadius: 4, background: "transparent", color: "#7cf2ff", font: "inherit", cursor: "pointer" }}
      >
        {timing ? "timing… (hold still)" : `Time parts${timed.current.length ? ` (${timed.current.length} timed)` : ""}`}
      </button>
    </div>
  );
}
