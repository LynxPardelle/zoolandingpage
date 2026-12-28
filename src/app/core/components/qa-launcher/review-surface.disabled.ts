import type { Type } from '@angular/core';

// Production file replacement. No reference to the catalog, selector, or lazy component.
export function isReviewSession(): boolean { return false; }

export function reviewSurface(_store: unknown, _ready: () => boolean) {
  return (): { type: Type<unknown>; inputs: Record<string, unknown> } | null => null;
}
