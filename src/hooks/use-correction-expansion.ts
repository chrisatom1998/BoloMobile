import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GestureResponderEvent } from 'react-native';

const NOTHING_OPEN: ReadonlySet<string> = new Set<string>();
/** Finger travel, in points, past which a touch is a scroll and not a tap. */
const TAP_SLOP = 10;

/**
 * Which inline correction cards are open in the transcript. Each card opens and
 * closes on its own; a tap anywhere else in the transcript closes them all. A
 * scroll is not a tap, so the learner can read on with a card still open.
 */
export function useCorrectionExpansion() {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(NOTHING_OPEN);
  const togglePressedRef = useRef(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const toggle = useCallback((key: string) => {
    togglePressedRef.current = true;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next.size ? next : NOTHING_OPEN;
    });
  }, []);

  const collapseAll = useCallback(() => {
    setExpanded((current) => current.size ? NOTHING_OPEN : current);
  }, []);

  const onTouchStart = useCallback((event: GestureResponderEvent) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
      if (!togglePressedRef.current) collapseAll();
    }
    togglePressedRef.current = false;
    touchStartRef.current = { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY };
  }, [collapseAll]);

  const onTouchCancel = useCallback(() => {
    touchStartRef.current = null;
  }, []);

  const onTouchEnd = useCallback((event: GestureResponderEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;
    const moved = Math.hypot(event.nativeEvent.pageX - start.x, event.nativeEvent.pageY - start.y);
    if (moved > TAP_SLOP) return;
    // The underlined word's own press handler runs in this same touch; wait for it before deciding.
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (!togglePressedRef.current) collapseAll();
    }, 0);
  }, [collapseAll]);

  const touchHandlers = useMemo(() => ({ onTouchCancel, onTouchEnd, onTouchStart }), [onTouchCancel, onTouchEnd, onTouchStart]);

  return { collapseAll, expanded, toggle, touchHandlers };
}
