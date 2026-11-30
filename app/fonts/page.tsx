import type { Metadata } from "next";
import {
  Archivo, Azeret_Mono, Big_Shoulders, Cutive, DM_Mono, Fragment_Mono, Fraunces, Geist, Hanken_Grotesk,
  IBM_Plex_Mono, IBM_Plex_Sans, Manrope, Martian_Mono, Unbounded,
} from "next/font/google";
import { FontsPage } from "@/components/fonts/FontsPage";

/* The type: the site's fonts as they are now, and the sets it could be set in instead, each on the
   same pieces of the site (components/fonts/FontsPage.tsx). The sets' fonts are loaded on this page
   only, none of them on the rest of the site. American Typewriter isn't among them: it isn't free to
   serve, so it is the computer's own (every Mac and iPhone has it), with Cutive in its place elsewhere */
/* (each one's options written out in full: the font loader reads them as written, it doesn't run them) */
const bigShoulders = Big_Shoulders({ subsets: ["latin"], display: "swap", preload: false, variable: "--fx-big-shoulders" });
const hanken = Hanken_Grotesk({ subsets: ["latin"], display: "swap", preload: false, variable: "--fx-hanken" });
const martian = Martian_Mono({ subsets: ["latin"], display: "swap", preload: false, axes: ["wdth"], variable: "--fx-martian" });
const fraunces = Fraunces({ subsets: ["latin"], display: "swap", preload: false, axes: ["opsz"], variable: "--fx-fraunces" });
const geist = Geist({ subsets: ["latin"], display: "swap", preload: false, variable: "--fx-geist" });
const dmMono = DM_Mono({ subsets: ["latin"], display: "swap", preload: false, weight: ["400", "500"], variable: "--fx-dm-mono" });
const unbounded = Unbounded({ subsets: ["latin"], display: "swap", preload: false, variable: "--fx-unbounded" });
const manrope = Manrope({ subsets: ["latin"], display: "swap", preload: false, variable: "--fx-manrope" });
const azeret = Azeret_Mono({ subsets: ["latin"], display: "swap", preload: false, variable: "--fx-azeret" });
const archivo = Archivo({ subsets: ["latin"], display: "swap", preload: false, axes: ["wdth"], variable: "--fx-archivo" });
const fragment = Fragment_Mono({ subsets: ["latin"], display: "swap", preload: false, weight: "400", variable: "--fx-fragment" });
const cutive = Cutive({ subsets: ["latin"], display: "swap", preload: false, weight: "400", variable: "--fx-cutive" });
const plexSans = IBM_Plex_Sans({ subsets: ["latin"], display: "swap", preload: false, variable: "--fx-plex-sans" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin"], display: "swap", preload: false, weight: ["400", "500"], variable: "--fx-plex-mono" });

const families = [bigShoulders, hanken, martian, fraunces, geist, dmMono, unbounded, manrope, azeret, archivo, fragment, cutive, plexSans, plexMono];

export const metadata: Metadata = {
  title: "Type | Dizrupt",
  description: "The fonts Dizrupt's site is set in, and the sets it could be set in instead.",
  robots: { index: false },
};

export default function Fonts() {
  return (
    <div className={families.map((f) => f.variable).join(" ")}>
      <FontsPage />
    </div>
  );
}
