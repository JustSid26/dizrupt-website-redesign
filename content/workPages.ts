/* The work section's pages: one to a service, each with the clients it was done for. Every client is a
   window of its page in the work's tower (lib/engine/workTower.ts), a placeholder with its name on it
   until its work is in.
   note: what its window is to show, where that is already decided
   caseOf: its case study (a title in content/projects.ts), so the way back from that case lands on
   the page it is on
   colors: the page's accent and its lighter colour (the caption, and the placeholders' tint) */
export type WorkClient = { name: string; note?: string; caseOf?: string };
export type WorkPage = { title: string; clients: WorkClient[]; colors: [string, string] };

export const WORK_PAGES: WorkPage[] = [
  {
    title: 'Branding',
    colors: ['#3d6bff', '#b8c8ff'],
    clients: [
      { name: 'Alwrite', caseOf: 'Alwrite' },
      { name: 'Honest Man Liq' },
      { name: 'KP', note: 'Before / after', caseOf: 'KP Packaging' },
      { name: 'FurnFetch', caseOf: 'Furnfetch' },
      { name: 'Mahavir' },
    ],
  },
  {
    title: 'Website',
    colors: ['#1fd6b8', '#a6f2e4'],
    clients: [
      { name: 'Runaya' },
      { name: 'Samir Gems FZCO', caseOf: 'Samir Gems' },
      { name: 'Mahavir Group' },
      { name: 'Mae Mae', caseOf: 'Mae Mae Industrial' },
      { name: 'MOI' },
      { name: 'Buoyant Cap' },
      { name: 'Sothis' },
    ],
  },
  {
    title: 'Social Media Management',
    colors: ['#ff3d8b', '#ffc2da'],
    clients: [
      { name: 'Rookies Jeans' },
      { name: 'Trawtwo' },
      { name: 'Mahavir' },
      { name: 'Reliance Brands (RBL)' },
      { name: 'Change Wealth' },
    ],
  },
  {
    title: 'Performance Marketing',
    colors: ['#ff9f2e', '#ffdcae'],
    clients: [
      { name: 'SlickFix', caseOf: 'SlickFix' },
      { name: 'Migu' },
      { name: 'Vengara Carpets' },
      { name: 'Kukreja' },
    ],
  },
  {
    title: 'Production',
    colors: ['#ff5b5b', '#ffc9b8'],
    clients: [
      { name: 'AOT' },
      { name: 'Diamour' },
      { name: 'Studio PK' },
      { name: 'Magnanomous' },
    ],
  },
  {
    title: 'SEO',
    colors: ['#2ad4ff', '#dff6ff'],
    clients: [
      { name: 'AVG Windscreens', caseOf: 'AVG Windscreens' },
      { name: 'KP', caseOf: 'KP Packaging' },
      { name: 'Kin' },
      { name: 'Alwrite', caseOf: 'Alwrite' },
    ],
  },
];

// the page a case study's way back lands on: the first with its client on it; the first page if none has
export const workPageOf = (title: string) => Math.max(0, WORK_PAGES.findIndex((p) => p.clients.some((c) => c.caseOf === title)));
