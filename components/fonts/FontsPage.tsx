"use client";

import { useEffect, useState } from "react";
import { routeReady } from "@/lib/viewTransition";
import { signals } from "@/lib/signals";
import s from "./fonts.module.css";

/* The type: the site as it is set now, and the sets it could be set in instead, each one on the same
   pieces of the site (a Work title, a solution's card, the city's glass and signs, the nav, the
   counts, a paragraph), so they compare like for like. The sets' own fonts are loaded by the route
   (app/fonts/page.tsx), as --fx-* */
type Css = React.CSSProperties & Record<`--${string}`, string | number>;
type TypeSet = {
  id: string;
  name: string;
  isNew?: boolean;
  fonts: [string, string, string]; // titles and signs, text, labels and figures
  why: string;
  display: string; // the font-family stacks
  text: string;
  mono: string;
  // each piece's own setting in this set's display or mono face
  st: { name: Css; title: Css; glass: Css; sign: Css; nav: Css };
};

const TYPEWRITER = '"American Typewriter", var(--fx-cutive), "Courier New", serif';

const SETS: TypeSet[] = [
  {
    id: "now", name: "Now",
    fonts: ["Bricolage Grotesque", "Inter Tight", "JetBrains Mono"],
    why: "What the site is set in today: a narrow, bold display face over the most familiar body face there is.",
    display: "var(--display)", text: "var(--sans)", mono: "var(--mono)",
    st: {
      name: { fontWeight: 600, fontStretch: "85%" },
      title: { fontWeight: 700, fontStretch: "78%", textTransform: "uppercase" },
      glass: { fontWeight: 600, letterSpacing: "0.1em" },
      sign: { fontWeight: 800 },
      nav: { letterSpacing: "0.12em" },
    },
  },
  {
    id: "typewriter", name: "Typewriter", isNew: true,
    fonts: ["American Typewriter", "IBM Plex Sans", "IBM Plex Mono"],
    why: "A typewriter's letters, set as type: soft slab serifs and round ends, like a script, a press release or a dispatch typed out. IBM Plex, from the makers of the Selectric, keeps the text and the figures plain beside it.",
    display: TYPEWRITER, text: "var(--fx-plex-sans), system-ui, sans-serif", mono: "var(--fx-plex-mono), ui-monospace, monospace",
    st: {
      name: { fontWeight: 600 },
      title: { fontWeight: 700, letterSpacing: "-0.015em", "--k": 0.82 }, // (its bold is wide: Social Media Management on one line)
      glass: { fontWeight: 400, letterSpacing: "0.14em" },
      sign: { fontWeight: 700 },
      nav: { letterSpacing: "0.08em" },
    },
  },
  {
    id: "signage", name: "City signage",
    fonts: ["Big Shoulders", "Hanken Grotesk", "Martian Mono"],
    why: "Big Shoulders was drawn from Chicago’s street and building signs: tall, tight capitals that belong on a tower at night. Hanken Grotesk reads warmly under it; Martian Mono is an instrument’s readout.",
    display: "var(--fx-big-shoulders), system-ui, sans-serif", text: "var(--fx-hanken), system-ui, sans-serif", mono: "var(--fx-martian), ui-monospace, monospace",
    st: {
      name: { fontWeight: 700 },
      title: { fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.005em" },
      glass: { fontWeight: 700, letterSpacing: "0.14em" },
      sign: { fontWeight: 900, letterSpacing: "0.02em" },
      nav: { fontStretch: "87.5%", letterSpacing: "0.06em" },
    },
  },
  {
    id: "cinematic", name: "Cinematic",
    fonts: ["Fraunces", "Geist", "DM Mono"],
    why: "A film-title serif for the big lines, set large where its contrast shows, the way a production house’s titles are. Geist keeps the text plain and modern beside it; DM Mono is the quiet one.",
    display: "var(--fx-fraunces), Georgia, serif", text: "var(--fx-geist), system-ui, sans-serif", mono: "var(--fx-dm-mono), ui-monospace, monospace",
    st: {
      name: { fontWeight: 500, fontVariationSettings: '"opsz" 72' },
      title: { fontWeight: 600, letterSpacing: "-0.02em", fontVariationSettings: '"opsz" 144' },
      glass: { fontWeight: 500, letterSpacing: "0.16em", fontVariationSettings: '"opsz" 72' },
      sign: { fontWeight: 700, fontVariationSettings: '"opsz" 144' },
      nav: { letterSpacing: "0.08em" },
    },
  },
  {
    id: "wide", name: "Wide future",
    fonts: ["Unbounded", "Manrope", "Azeret Mono"],
    why: "Wide, geometric capitals that read as what’s next, with Manrope’s open text and Azeret Mono’s technical figures. The width means long names (Social Media Management) go smaller or onto two lines.",
    display: "var(--fx-unbounded), system-ui, sans-serif", text: "var(--fx-manrope), system-ui, sans-serif", mono: "var(--fx-azeret), ui-monospace, monospace",
    st: {
      name: { fontWeight: 600, "--k": 0.8 },
      title: { fontWeight: 700, textTransform: "uppercase", letterSpacing: "-0.01em", "--k": 0.62 },
      glass: { fontWeight: 500, letterSpacing: "0.08em", "--k": 0.8 },
      sign: { fontWeight: 800, "--k": 0.85 },
      nav: { letterSpacing: "0.06em" },
    },
  },
  {
    id: "archivo", name: "One family",
    fonts: ["Archivo", "Archivo", "Fragment Mono"],
    why: "One grotesk from its narrowest to its normal width: at 62% and black for the signs and titles, at 100% for the text, so everything is visibly one voice. Fragment Mono is its plain partner.",
    display: "var(--fx-archivo), system-ui, sans-serif", text: "var(--fx-archivo), system-ui, sans-serif", mono: "var(--fx-fragment), ui-monospace, monospace",
    st: {
      name: { fontWeight: 700, fontStretch: "75%" },
      title: { fontWeight: 800, fontStretch: "62%", textTransform: "uppercase" },
      glass: { fontWeight: 600, fontStretch: "87.5%", letterSpacing: "0.12em" },
      sign: { fontWeight: 900, fontStretch: "75%" },
      nav: { letterSpacing: "0.08em" },
    },
  },
];

const TITLE = "Social Media Management";
const LINE = "Solutions designed for what’s next";
const BODY = "A solutions-led full stack digital marketing agency, headquartered in Mumbai. We build brands, websites and campaigns for the companies shaping what comes next.";

// a word with one letter of it in violet, as the city's glass and signs have it
const Lit = ({ word, at }: { word: string; at: number }) => (
  <>
    {word.slice(0, at)}
    <span className={s.violet}>{word[at]}</span>
    {word.slice(at + 1)}
  </>
);

/* Whether this computer has American Typewriter (a Mac or an iPhone does): the same line measured in
   it, falling back to a monospace, and in the monospace alone. Only a font that is there changes it */
function hasTypewriter() {
  const c = document.createElement("canvas").getContext("2d");
  if (!c) return null;
  const probe = "mmmmmmmmmmlli 0123456789 WMwm";
  c.font = "72px monospace";
  const base = c.measureText(probe).width;
  c.font = '72px "American Typewriter", monospace';
  return Math.abs(c.measureText(probe).width - base) > 0.5;
}

function Board({ set, title }: { set: TypeSet; title: string }) {
  const { display, text, mono, st } = set;
  return (
    <div className={s.board}>
      <p className={s.boardTitle} style={{ fontFamily: display, ...st.title }}>{title}</p>
      <div className={s.boardRow}>
        <div className={s.card}>
          <span className={s.cardName} style={{ fontFamily: display, ...st.name }}>Branding</span>
          <span className={s.cardLine} style={{ fontFamily: text }}>Names, identities and logos built on research into the sector they have to stand out in.</span>
          <span className={s.cardMeta} style={{ fontFamily: mono }}>Alwrite, KP Packaging</span>
        </div>
        <div className={s.city}>
          <span className={s.boardCaption} style={{ fontFamily: text }}>In the city</span>
          <span className={s.glass} style={{ fontFamily: display, ...st.glass }}><Lit word="BRANDING" at={4} /></span>
          <span className={s.sign} style={{ fontFamily: display, ...st.sign }}><Lit word="WORK" at={1} /></span>
        </div>
      </div>
      <div className={s.boardRow}>
        <div className={s.boardStack}>
          <span className={s.nav} style={{ fontFamily: mono, ...st.nav }}>
            <span>Solutions</span><span>AI</span>
            <span className={s.wordmarkSmall}><Lit word="DIZRUPT" at={2} /></span>
            <span>Work</span><span>Contact</span>
          </span>
          <span className={s.label} style={{ fontFamily: mono }}>Scroll to enter</span>
        </div>
        <span className={s.stats} style={{ fontFamily: mono }}><span>2023</span><span>07</span><span>08+</span><span>100+</span></span>
      </div>
      <p className={s.body} style={{ fontFamily: text }}>{BODY}</p>
    </div>
  );
}

// American Typewriter's own sheet, as a type foundry shows a face: its name, its alphabet, its figures
function Specimen() {
  const [has, setHas] = useState<boolean | null>(null);
  useEffect(() => setHas(hasTypewriter()), []);
  return (
    // (Cutive, in its place, is wider: its alphabet a little smaller, to keep to one line)
    <div className={s.specimen} style={{ fontFamily: TYPEWRITER, ...(has === false ? { "--fit": 0.76 } : {}) } as Css}>
      <p className={s.specimenName}>American Typewriter</p>
      <hr className={s.specimenRule} />
      <p className={s.specimenLine}>ABCDEFGHIJKLMNOPQRSTUVWXYZ</p>
      <p className={s.specimenLine}>abcdefghijklmnopqrstuvwxyz</p>
      <p className={s.specimenLine}>0123456789</p>
      <ul className={s.weights} style={{ textAlign: "left", marginTop: "clamp(36px, 5vw, 56px)" }}>
        {[["300", "Light"], ["400", "Regular"], ["600", "Semibold"], ["700", "Bold"]].map(([w, n]) => (
          <li key={w} className={s.weight}>
            <span className={s.weightLabel}>{w} {n}</span>
            <span className={s.weightLine} style={{ fontWeight: Number(w) }}>{LINE}</span>
          </li>
        ))}
        <li className={s.weight}>
          <span className={s.weightLabel}>Condensed</span>
          <span className={s.weightLine} style={{ fontStretch: "condensed" }}>{LINE}</span>
        </li>
      </ul>
      <p className={s.specimenNote} aria-live="polite">
        {has === null ? " " : has
          ? <>Shown in <strong>American Typewriter</strong>, from this computer</>
          : <>This computer hasn’t got American Typewriter: shown in <strong>Cutive</strong>, a free stand-in</>}
      </p>
    </div>
  );
}

export function FontsPage() {
  const [mine, setMine] = useState("");
  const title = mine.trim() || TITLE;

  useEffect(() => {
    routeReady(); // (a transition into this page can take its "after" picture now)
    // the page is opaque: the 3D behind it isn't drawn while it is up (engine.ts)
    signals.covered = true;
    return () => { signals.covered = false; };
  }, []);

  return (
    <div className={s.page}>
      <header className={s.head}>
        <h1 className={s.title}>The type</h1>
        <p className={s.lede}>
          Six sets, each on the same pieces of the site: the one in use now, and five others to choose from. The
          DIZRUPT wordmark stays in Inter Tight in all of them, since the logo is drawn in its letters. Every font
          here is free on Google Fonts but American Typewriter, which is licensed: see Typewriter.
        </p>
        <div className={s.controls}>
          <nav className={s.jump} aria-label="Sets">
            {SETS.map((t) => (
              <a key={t.id} href={`#${t.id}`} className={`${s.jumpLink} ${t.isNew ? s.jumpNew : ""}`}>{t.name}</a>
            ))}
            <a href="#in-use" className={s.jumpLink}>In detail</a>
          </nav>
          <label className={s.try}>
            <span className={s.tryLabel}>Try a title of your own</span>
            <input className={s.tryInput} placeholder={TITLE} spellCheck={false} value={mine} onChange={(e) => setMine(e.target.value)} />
          </label>
        </div>
      </header>

      {SETS.map((t) => (
        <section key={t.id} id={t.id} className={s.set} aria-labelledby={`${t.id}-name`}>
          <div className={s.setHead}>
            <h2 id={`${t.id}-name`} className={s.setName} style={{ fontFamily: t.display, ...t.st.name }}>
              {t.name}
              {t.isNew && <span className={s.setNew}>New</span>}
            </h2>
            <p className={s.setFonts} style={{ fontFamily: t.mono }}>
              {t.fonts[0]} <span>for titles and signs</span>, {t.fonts[1]} <span>for text</span>, {t.fonts[2]} <span>for labels and figures</span>
            </p>
          </div>
          <p className={s.setWhy} style={{ fontFamily: t.text }}>{t.why}</p>
          <Board set={t} title={title} />
          {t.id === "typewriter" && <Specimen />}
        </section>
      ))}

      <section id="in-use" className={s.inUse} aria-labelledby="in-use-title">
        <h2 id="in-use-title" className={s.compareTitle}>In use now, in detail</h2>
        <div className={`${s.family} ${s.faceSans}`}>
          <div><h3>Inter Tight</h3><code>var(--sans)</code></div>
          <p>The site’s main face: every paragraph, every heading that isn’t a display line, and the DIZRUPT wordmark.</p>
          <ul className={s.uses}>
            <li className={s.use}><div className={s.sample}><span className={s.wordmark}><Lit word="DIZRUPT" at={2} /></span></div><p className={s.caption}>The wordmark, as the intro sets it: 500, tracked −0.06em, the Z in violet</p></li>
            <li className={s.use}><div className={s.sample}><span className={s.navLogo}>DIZRUPT</span></div><p className={s.caption}>The logo in the nav: 700, tracked 0.16em</p></li>
            <li className={s.use}><div className={s.sample}><span className={s.body}>A solutions-led full stack digital marketing agency, headquartered in Mumbai.</span></div><p className={s.caption}>Body text: 400</p></li>
          </ul>
          <ul className={s.weights}>
            {[300, 400, 500, 700].map((w) => (
              <li key={w} className={s.weight}><span className={s.weightLabel}>{w}</span><span className={s.weightLine} style={{ fontWeight: w }}>{LINE}</span></li>
            ))}
          </ul>
        </div>
        <div className={`${s.family} ${s.faceDisplay}`}>
          <div><h3>Bricolage Grotesque</h3><code>var(--display)</code></div>
          <p>The display face, for the big lines. Set bold and narrow, mostly in capitals.</p>
          <ul className={s.uses}>
            <li className={s.use}><div className={s.sample}><span className={s.displayTitle}>Social Media Management</span></div><p className={s.caption}>Section and menu titles, the Work captions: 700, 78% wide, capitals</p></li>
            <li className={s.use}><div className={s.sample}><span className={s.displayName}>Website Development</span></div><p className={s.caption}>Solution names: 600, 85% wide</p></li>
            <li className={s.use}><div className={s.sample}><span className={s.displayContact}>Have a project?</span></div><p className={s.caption}>The contact heading: 500, 82% wide</p></li>
          </ul>
          <ul className={s.weights}>
            {([[200], [400], [600], [800], [700, "75%"], [700, "85%"], [700, "100%"]] as [number, string?][]).map(([w, wide]) => (
              <li key={`${w}${wide ?? ""}`} className={s.weight}>
                <span className={s.weightLabel}>{wide ? `${w}, ${wide} wide` : w}</span>
                <span className={s.weightLine} style={{ fontWeight: w, fontStretch: wide }}>{LINE}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className={`${s.family} ${s.faceMono}`}>
          <div><h3>JetBrains Mono</h3><code>var(--mono)</code></div>
          <p>The readout face: the nav, the small labels, and every number the site counts.</p>
          <ul className={s.uses}>
            <li className={s.use}><div className={s.sample}><span className={s.nav}><span>Solutions</span><span>AI</span><span>Work</span><span>Contact</span></span></div><p className={s.caption}>The nav: 13px, tracked 0.12em</p></li>
            <li className={s.use}><div className={s.sample}><span className={s.label}>Scroll to enter</span></div><p className={s.caption}>Small labels: 10–11px, tracked 0.14em, capitals</p></li>
            <li className={s.use}><div className={s.sample}><span className={s.stats}><span>2023</span><span>07</span><span>08+</span><span>100+</span></span></div><p className={s.caption}>The counts: 500, every figure the same width</p></li>
          </ul>
          <ul className={s.weights}>
            {[400, 500].map((w) => (
              <li key={w} className={s.weight}><span className={s.weightLabel}>{w}</span><span className={s.weightLine} style={{ fontWeight: w }}>{LINE}</span></li>
            ))}
          </ul>
        </div>
      </section>

      <footer className={s.foot}>
        <p>Either way, a few small labels drawn inside the 3D city (the train station’s boards, the number badges) use the computer’s own system font.</p>
        <p>
          American Typewriter is ITC’s, sold by Monotype, and isn’t free to put on a website. This page borrows the
          copy every Mac and iPhone already has; anywhere else it shows Cutive, a free typewriter face, in its place.
          Using it on the site for everyone would mean buying its web licence.
        </p>
      </footer>
    </div>
  );
}
