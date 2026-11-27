/* The 3D's own files (the city, the train, its station, the landmarks, the mascot), asked for the
   moment the page knows it will draw the 3D (Stage.tsx), alongside the engine's code rather than
   after it. Asked for by the engine once its code had arrived and started, they began two seconds
   into a slow connection's load, and the visitor waited for the two one after the other. Each file
   is fetched once; the engine reads the same download (engine.ts, mascot.ts). */
export const ENGINE_FILES = [
  "/models/nyc-city.glb",
  "/models/train.glb",
  "/models/station.glb",
  "/models/nyc.glb",
  "/mascot-neutral-claude.bin",
  "/mascot-transition-claude.json",
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const backoff = (n: number) => 500 * 3 ** n; // (half a second, a second and a half, four and a half)

/* A download that doesn't give up at its first failure. Safari now and then drops a request part
   way ("Load failed", a body cut off, an error from the edge), and a file lost once was lost for the
   whole visit: the scene was built without it (the train, the station, the city) and nothing said
   so. Tried again three times, a little longer apart each time; a 4xx isn't (it won't mend). The
   body is read inside the try: one cut off is a failure like any other */
export async function fetchRetry<T>(url: string, read: (r: Response) => Promise<T>, tries = 4): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw Object.assign(new Error(`${url}: ${r.status}`), { final: r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429 });
      return await read(r);
    } catch (err) {
      if (i >= tries - 1 || (err as { final?: boolean }).final) throw err;
      await sleep(backoff(i));
    }
  }
}

/* A picture the same way: tried again on an error, three times, each under a fresh address (the same
   one set again isn't sure to be asked for again in every browser) */
export function loadImage(im: HTMLImageElement, url: string, tries = 4) {
  let n = 0;
  im.onerror = () => {
    if (++n < tries) setTimeout(() => (im.src = `${url}${url.includes("?") ? "&" : "?"}retry=${n}`), backoff(n - 1));
  };
  im.src = url;
}

const files = new Map<string, Promise<ArrayBuffer>>();

export function engineFile(url: string): Promise<ArrayBuffer> {
  let p = files.get(url);
  if (!p) {
    p = fetchRetry(url, (r) => r.arrayBuffer());
    // (asked for ahead of time: whoever reads it hears of a failure, not the console; and a file that
    // failed every try is forgotten, so whoever asks for it next starts again)
    p.catch(() => files.delete(url));
    files.set(url, p);
  }
  return p;
}

export const fetchEngineFiles = () => ENGINE_FILES.forEach(engineFile);

/* The 3D's own files all in (or given up on): what every other download waits for before it starts
   (the banners, the photographs, the films), so none of them takes a slow connection from the files
   the visitor is waiting on behind the count */
let filesIn: Promise<unknown> | null = null;
export const engineFilesIn = () => (filesIn ??= Promise.allSettled(ENGINE_FILES.map(engineFile)));
