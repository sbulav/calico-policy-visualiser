import { useCallback, useState } from 'react';

type UseResizeHandleOptions = {
  /** Which pointer axis drives the resize. */
  axis: 'x' | 'y';
  /** Minimum panel size in px. */
  min: number;
  /** Maximum panel size in px; a function is re-evaluated on every change (e.g. viewport-relative). */
  max: number | (() => number);
  /** When true, moving the divider toward the start position grows the panel (right/bottom-anchored panels). */
  inverted?: boolean;
};

const KEY_STEP = 10;
const KEY_STEP_LARGE = 50;

export function clampSize(size: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, size));
}

/**
 * Size after a key press on a separator, or null when the key does not resize.
 * Arrow keys move the divider in the arrow's direction; Home/End jump to min/max.
 */
export function resizeForKey(
  key: string,
  size: number,
  { axis, min, max, inverted = false, large = false }: { axis: 'x' | 'y'; min: number; max: number; inverted?: boolean; large?: boolean },
): number | null {
  if (key === 'Home') return min;
  if (key === 'End') return max;

  const backKey = axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
  const forwardKey = axis === 'x' ? 'ArrowRight' : 'ArrowDown';
  if (key !== backKey && key !== forwardKey) return null;

  const step = large ? KEY_STEP_LARGE : KEY_STEP;
  const dividerMove = key === forwardKey ? step : -step;
  return clampSize(size + (inverted ? -dividerMove : dividerMove), min, max);
}

/**
 * Drag- and keyboard-resize behavior for panel dividers.
 *
 * Spread `separatorProps` on the divider element and give it an `aria-label`.
 * Pointer drags are captured on the divider so they keep tracking outside it
 * and work with touch and pen input.
 */
export function useResizeHandle(
  initialSize: number,
  { axis, min, max, inverted = false }: UseResizeHandleOptions,
) {
  const [size, setSize] = useState(initialSize);
  const [isResizing, setIsResizing] = useState(false);

  const resolveMax = useCallback(() => (typeof max === 'function' ? max() : max), [max]);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const pointerId = e.pointerId;
    handle.setPointerCapture(pointerId);
    setIsResizing(true);

    const startPos = axis === 'x' ? e.clientX : e.clientY;
    const startSize = size;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const pos = axis === 'x' ? moveEvent.clientX : moveEvent.clientY;
      const diff = inverted ? startPos - pos : pos - startPos;
      setSize(clampSize(startSize + diff, min, resolveMax()));
    };

    const handlePointerEnd = () => {
      setIsResizing(false);
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
      handle.removeEventListener('pointermove', handlePointerMove);
      handle.removeEventListener('pointerup', handlePointerEnd);
      handle.removeEventListener('pointercancel', handlePointerEnd);
    };

    handle.addEventListener('pointermove', handlePointerMove);
    handle.addEventListener('pointerup', handlePointerEnd);
    handle.addEventListener('pointercancel', handlePointerEnd);
  }, [axis, min, inverted, size, resolveMax]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLElement>) => {
    const next = resizeForKey(e.key, size, { axis, min, max: resolveMax(), inverted, large: e.shiftKey });
    if (next === null) return;
    e.preventDefault();
    setSize(next);
  }, [axis, min, inverted, size, resolveMax]);

  const separatorProps = {
    role: 'separator',
    tabIndex: 0,
    // A vertical divider (x axis) separates panels laid out side by side.
    'aria-orientation': axis === 'x' ? 'vertical' : 'horizontal',
    'aria-valuenow': size,
    'aria-valuemin': min,
    'aria-valuemax': resolveMax(),
    onPointerDown: handlePointerDown,
    onKeyDown: handleKeyDown,
  } as const;

  return { size, isResizing, separatorProps };
}
