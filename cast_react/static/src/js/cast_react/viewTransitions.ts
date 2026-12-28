// Crossfade between pages where the browser supports the View Transitions API.
// Readers who prefer reduced motion, and browsers without the API, get the
// change immediately.

type StartViewTransition = (update: () => void) => { ready: Promise<void>; finished: Promise<void> };

export function withViewTransition(update: () => void): void {
  const start = (document as unknown as { startViewTransition?: StartViewTransition }).startViewTransition;
  const reducedMotion =
    typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (typeof start !== "function" || reducedMotion) {
    update();
    return;
  }
  const transition = start.call(document, update);
  // A window that changes its size ends the crossfade early; the page is there all the same.
  transition.ready.catch(() => undefined);
  transition.finished.catch(() => undefined);
}
