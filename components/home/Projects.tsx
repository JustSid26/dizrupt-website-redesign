"use client";

import { useEffect, useRef } from "react";
import { ScrollTrigger } from "@/lib/gsap";
import { exactProgress } from "@/lib/scroll";
import { signals } from "@/lib/signals";
import { useStore } from "@/lib/store";
import { WORK_PAGES } from "@/content/workPages";
import { useSection } from "@/components/home/useSection";
import { WORK_LEAD, workP } from "@/lib/stops";

/* The work: a tower at the back of the city (lib/engine/workTower.ts), and the work is in its windows.
   It comes in pages, a service to each (content/workPages.ts), and each page is a cluster of windows
   on the tower, one to each client it was done for.

   The scroll is the camera (the engine flies it): from the whole tower in to the first page until its
   windows hold the screen, then back out to the facade and across into the next, up the building;
   scrolling back plays it all backwards.

   The service's name and its clients stand beside its windows, placed every frame on the rectangle
   the engine reports for them. The camera holds back from the glass, so the facade and the city stay
   round them. */
const N = WORK_PAGES.length;
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, t: number) => { const x = clamp01((t - a) / (b - a)); return x * x * (3 - 2 * x); };
const two = (k: number) => String(k).padStart(2, "0");

const LEAD = WORK_LEAD;
const pOf = workP;

export function Projects() {
  const section = useRef<HTMLElement>(null);
  const caps = useRef<(HTMLDivElement | null)[]>([]);
  const reduce = useStore((s) => s.reducedMotion);
  useSection(section, "projects");

  useEffect(() => {
    let p = -LEAD, enter = 0, exit = 0;
    const sts = [
      ScrollTrigger.create({
        trigger: section.current, start: "top top", end: "bottom bottom",
        onUpdate: (self) => {
          const e = exactProgress(self); // (the exact scroll: lib/scroll.ts)
          p = pOf(e);
          signals.scroll.projects = e;
          signals.scroll.projectIndex = Math.max(0, Math.min(N - 1, p));
        },
      }),
      ScrollTrigger.create({
        trigger: section.current, start: "top 60%", end: "top top",
        onUpdate: (self) => { enter = self.progress; signals.scroll.projectsIn = enter * (1 - exit); },
      }),
      ScrollTrigger.create({
        trigger: section.current, start: "bottom bottom", end: "bottom 40%",
        onUpdate: (self) => { exit = self.progress; signals.scroll.projectsIn = enter * (1 - exit); },
      }),
    ];

    /* the pin the captions live in is 100svh tall: on a phone that is less than the viewport once the
       browser's bars have slid away, and anything placed by innerHeight would be cut off at its foot.
       Its height is read when it changes, not every frame (a read in the frame forces a layout). */
    const pin = section.current?.firstElementChild as HTMLElement | null;
    let ph = pin?.clientHeight || innerHeight;
    const ro = pin ? new ResizeObserver(() => { ph = pin.clientHeight || innerHeight; }) : null;
    if (pin) ro?.observe(pin);
    // the captions' sizes, likewise: read when they change, not in the frame after its writes
    const capSize = caps.current.map((c) => ({ w: c?.offsetWidth ?? 0, h: c?.offsetHeight ?? 0 }));
    const capRo = new ResizeObserver((es) => es.forEach((e) => {
      const c = e.target as HTMLDivElement, k = caps.current.indexOf(c);
      if (k >= 0) capSize[k] = { w: c.offsetWidth, h: c.offsetHeight };
    }));
    caps.current.forEach((c) => c && capRo.observe(c));
    // landing: the frame before the engine has placed the windows for this scroll (coming back from a
    // case): nothing is laid over the tower until the next frame
    const apply = (landing = false) => {
      const vw = innerWidth;
      const gap = Math.max(20, vw * 0.025), edge = Math.max(16, vw * 0.03), foot = edge + 12;
      for (let k = 0; k < N; k++) {
        const cap = caps.current[k];
        if (!cap) continue;
        const d = Math.abs(p - k);
        const r = signals.workWindows[k];
        // only while the camera is square on to the page's windows
        if (landing || d > 1.2 || !r.on || r.bw < 1 || (r.face ?? 1) < 0.985) {
          cap.style.visibility = "hidden";
          cap.classList.remove("is-on");
          continue;
        }
        // arrived: its name comes up beside its windows if there's room, under them if not (a phone)
        // (and back up from the contact, once the camera is in to it: engine.ts)
        const settle = (1 - smooth(0.03, 0.22, d)) * smooth(0.75, 1, signals.workHand);
        const { w: cw, h: ch } = capSize[k];
        const side = r.bx + r.bw + gap + cw <= vw - edge;
        const cx = side ? r.bx + r.bw + gap : edge;
        const cy = side ? r.by + r.bh / 2 - ch / 2 : Math.min(ph - ch - foot, r.by + r.bh + gap);
        cap.style.visibility = settle > 0.01 ? "visible" : "hidden";
        cap.style.transform = `translate(${cx}px, ${cy + (1 - settle) * 24}px)`;
        cap.style.setProperty("--m", settle.toFixed(4));
        cap.classList.toggle("is-on", settle > 0.9);
      }
    };
    // drawn in the engine's frame, right after it has placed the windows, so the two never drift apart
    signals.onWorkFrame = () => apply();
    // coming back from a case, HomeEnter puts the scroll back and asks for the frame at once
    signals.workApply = () => { ScrollTrigger.update(); apply(true); };
    return () => { sts.forEach((s) => s.kill()); ro?.disconnect(); capRo.disconnect(); signals.onWorkFrame = null; signals.workApply = null; };
  }, [reduce]);

  return (
    <section ref={section} id="work" aria-labelledby="work-title" style={{ height: `${(N + 0.4) * 110}svh` }}>
      <div className="work-pin tower-pin">
        {WORK_PAGES.map((pg, k) => (
          <div
            key={pg.title}
            ref={(el) => { caps.current[k] = el; }}
            className="work-cap"
            style={{ "--pa": pg.colors[0], "--pb": pg.colors[1] } as React.CSSProperties}
          >
            <p className="work-shot-no">
              <span>{two(k + 1)} / {two(N)}</span>
            </p>
            <h3 className="work-cap-title">{pg.title}</h3>
            <p className="work-shot-services">{pg.clients.map((c) => c.name).join(" · ")}</p>
          </div>
        ))}

        <h2 id="work-title" className="eyebrow work-eyebrow">Selected work</h2>
        <p className="index-hint">Scroll to fly through the tower</p>
        <ul className="sr-only">
          {WORK_PAGES.map((pg) => (
            <li key={pg.title}>
              {pg.title}: {pg.clients.map((c) => c.name).join(", ")}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
