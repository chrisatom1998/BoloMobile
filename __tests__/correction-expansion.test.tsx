import { act, renderHook } from '@testing-library/react-native';
import type { GestureResponderEvent } from 'react-native';

import { useCorrectionExpansion } from '../src/hooks/use-correction-expansion';

const touch = (pageX: number, pageY: number) => ({ nativeEvent: { pageX, pageY } }) as GestureResponderEvent;

describe('useCorrectionExpansion', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('opens and closes each correction on its own', async () => {
    const { result } = await renderHook(() => useCorrectionExpansion());
    await act(async () => result.current.toggle('a'));
    await act(async () => result.current.toggle('b'));
    expect([...result.current.expanded].sort()).toEqual(['a', 'b']);
    await act(async () => result.current.toggle('a'));
    expect([...result.current.expanded]).toEqual(['b']);
  });

  it('closes every open card on a tap elsewhere', async () => {
    const { result } = await renderHook(() => useCorrectionExpansion());
    await act(async () => result.current.toggle('a'));
    await act(async () => {
      result.current.touchHandlers.onTouchStart(touch(10, 10));
      result.current.touchHandlers.onTouchEnd(touch(11, 12));
      jest.runAllTimers();
    });
    expect(result.current.expanded.size).toBe(0);
  });

  it('keeps the card when the tap was on a corrected word', async () => {
    const { result } = await renderHook(() => useCorrectionExpansion());
    await act(async () => {
      result.current.touchHandlers.onTouchStart(touch(10, 10));
      result.current.toggle('a');
      result.current.touchHandlers.onTouchEnd(touch(10, 10));
      jest.runAllTimers();
    });
    expect([...result.current.expanded]).toEqual(['a']);
  });

  it('keeps cards open while the learner scrolls', async () => {
    const { result } = await renderHook(() => useCorrectionExpansion());
    await act(async () => result.current.toggle('a'));
    await act(async () => {
      result.current.touchHandlers.onTouchStart(touch(10, 10));
      result.current.touchHandlers.onTouchEnd(touch(10, 140));
      jest.runAllTimers();
    });
    expect([...result.current.expanded]).toEqual(['a']);
  });

  it('does not collapse a newly opened card when a second touch starts before the 0ms timer fires', async () => {
    const { result } = await renderHook(() => useCorrectionExpansion());
    await act(async () => {
      result.current.touchHandlers.onTouchStart(touch(10, 10));
      result.current.toggle('a');
      result.current.touchHandlers.onTouchEnd(touch(10, 10));
      // A rapid second touch begins before the pending 0ms dismiss timer fires.
      result.current.touchHandlers.onTouchStart(touch(40, 40));
      jest.runAllTimers();
    });
    expect([...result.current.expanded]).toEqual(['a']);
  });

  it('clears a pending touch on onTouchCancel so a later onTouchEnd does not collapse open cards', async () => {
    const { result } = await renderHook(() => useCorrectionExpansion());
    await act(async () => result.current.toggle('a'));
    await act(async () => {
      result.current.touchHandlers.onTouchStart(touch(10, 10));
      result.current.touchHandlers.onTouchCancel();
      result.current.touchHandlers.onTouchEnd(touch(10, 10));
      jest.runAllTimers();
    });
    expect([...result.current.expanded]).toEqual(['a']);
  });
});
