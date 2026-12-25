import {DestroyRef, inject, Signal, signal} from '@angular/core';

/**
 * Reactive media-query signal backed directly by `window.matchMedia`, avoiding
 * pulling `@angular/cdk/layout` into the initial bundle for single breakpoints.
 */
export function observeMediaQuery(query: string, fallback = false): Signal<boolean> {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return signal(fallback).asReadonly();
  }

  const mql = window.matchMedia(query);
  const matches = signal(Boolean(mql?.matches ?? fallback));
  const onChange = (event: MediaQueryListEvent) => matches.set(event.matches);

  if (typeof mql?.addEventListener === 'function') {
    mql.addEventListener('change', onChange);
    inject(DestroyRef).onDestroy(() => mql.removeEventListener('change', onChange));
  } else if (typeof mql?.addListener === 'function') {
    mql.addListener(onChange);
    inject(DestroyRef).onDestroy(() => mql.removeListener(onChange));
  }

  return matches.asReadonly();
}
