type Load = (signal: AbortSignal) => Promise<void>;
type Job = { near: boolean; started: boolean; load: Load; controller: AbortController };
const jobs = new Map<HTMLImageElement, Job>();
const ahead = new Set<Job>();
let observer: IntersectionObserver | undefined;
let active = 0;
let preparingAhead = false;

function distance(image: HTMLImageElement) {
  const rect = image.getBoundingClientRect();
  return Math.max(0, -rect.bottom, rect.top - window.innerHeight);
}

function run() {
  while (active < 2) {
    let nearest: Job | undefined;
    let nearestDistance = Infinity;
    for (const [image, job] of jobs) {
      if (!job.near || job.started) continue;
      const gap = distance(image);
      if (gap < nearestDistance) { nearest = job; nearestDistance = gap; }
    }
    // Reserve a slot for visible pictures if an upcoming page has a native-only source.
    const job = nearest || (!preparingAhead ? ahead.values().next().value : undefined);
    if (!job) return;
    const speculative = ahead.delete(job);
    if (speculative) preparingAhead = true;
    job.started = true;
    active++;
    const timer = window.setTimeout(() => job.controller.abort(), 8000);
    void job.load(job.controller.signal).catch(() => {}).finally(() => {
      window.clearTimeout(timer);
      active--;
      if (speculative) preparingAhead = false;
      run();
    });
  }
}

// A supplier connection can outlive its card. Cancellation releases both the network request
// and the scheduler slot even on browsers where decode() stays pending after removing src.
export function decodeCatalogPhoto(src: string, signal: AbortSignal, srcSet?: string, sizes?: string) {
  return new Promise<string>((resolve, reject) => {
    if (signal.aborted) { reject(); return; }
    const image = new Image();
    const abort = () => { image.removeAttribute("srcset"); image.removeAttribute("src"); reject(); };
    signal.addEventListener("abort", abort, { once: true });
    if (srcSet && sizes) image.sizes = sizes;
    if (srcSet) image.srcset = srcSet;
    image.src = src;
    image.decode().then(() => resolve(image.currentSrc || src), reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}

export function upgradeNearViewport(image: HTMLImageElement, load: Load) {
  if (!observer) observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const job = jobs.get(entry.target as HTMLImageElement);
      if (job) job.near = entry.isIntersecting;
    }
    run();
  }, { rootMargin: "450px 0px" });
  const job = { near: false, started: false, load, controller: new AbortController() };
  jobs.set(image, job);
  observer.observe(image);
  return () => { observer?.unobserve(image); jobs.delete(image); job.controller.abort(); };
}

export function prepareNativeCatalogPhoto(src: string) {
  const controller = new AbortController();
  const job = { near: false, started: false, controller, load: async (signal: AbortSignal) => {
    await decodeCatalogPhoto(src, signal);
  } };
  ahead.add(job);
  run();
  return () => {
    // A click may already be rendering this URL. Let an active transfer fill the
    // browser cache; drop work that never started for the old selection.
    if (ahead.delete(job)) controller.abort();
  };
}
