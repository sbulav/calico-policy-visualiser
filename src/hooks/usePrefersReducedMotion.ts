import { useSyncExternalStore } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function getSnapshot(): boolean {
  return window.matchMedia(QUERY).matches;
}

/** Whether the user asks for reduced motion. Follows changes to the OS setting while the page is open. */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot);
}

/** The duration to animate for: none at all when the user prefers reduced motion. */
export function motionDuration(duration: number, reducedMotion: boolean): number {
  return reducedMotion ? 0 : duration;
}
