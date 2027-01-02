import { createBrowserDataCoordinator } from '../src/lib/browser-data-deletion';

type StorageListener = (event: Pick<StorageEvent, 'key' | 'storageArea'>) => void;

function tabs() {
  const values = new Map<string, string>();
  const listeners = new Set<StorageListener>();
  const localStorage = {
    get length() { return values.size; },
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
    key: (index: number) => [...values.keys()][index] ?? null,
  };
  const storageEvent = () => listeners.forEach((listener) => listener({
    key: 'bolo-browser-data-revision',
    storageArea: localStorage as Storage,
  }));
  const open = () => {
    const reload = jest.fn();
    const browser = {
      localStorage,
      location: { reload },
      navigator: {},
      crypto: { getRandomValues: (bytes: Uint32Array) => bytes.fill(1) },
      addEventListener: (name: string, listener: StorageListener) => {
        if (name === 'storage') listeners.add(listener);
      },
      removeEventListener: (name: string, listener: StorageListener) => {
        if (name === 'storage') listeners.delete(listener);
      },
    } as unknown as Parameters<typeof createBrowserDataCoordinator>[0];
    return { coordinator: createBrowserDataCoordinator(browser), reload };
  };
  return { open, localStorage, storageEvent };
}

describe('browser data deletion', () => {
  it('rejects stale writes before storage events arrive and keeps new tabs gated until the wipe finishes', async () => {
    const { open, localStorage, storageEvent } = tabs();
    const owner = open().coordinator;
    const old = open();
    const stop = jest.fn();
    const unsubscribe = old.coordinator.subscribe(stop);
    localStorage.setItem('bolo-chat', 'old');
    let finish!: () => void;
    const wiping = owner.erase(async () => {
      expect(owner.canUse()).toBe(false);
      expect(owner.canClear()).toBe(true);
      await new Promise<void>((resolve) => { finish = resolve; });
      await owner.withData(() => localStorage.removeItem('bolo-chat'), true);
    });

    const during = open();
    const stopDuring = during.coordinator.subscribe(jest.fn());
    const write = jest.fn();
    await expect(old.coordinator.withData(write, false)).rejects.toThrow('being deleted');
    await expect(old.coordinator.withData(write, true)).rejects.toThrow('being deleted');
    await expect(during.coordinator.withData(write, false)).rejects.toThrow('being deleted');
    expect(write).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();

    storageEvent();
    expect(stop).toHaveBeenCalled();
    expect(old.reload).not.toHaveBeenCalled();
    finish();
    await wiping;
    storageEvent();
    storageEvent();
    expect(old.reload).toHaveBeenCalledTimes(1);
    expect(during.reload).toHaveBeenCalledTimes(1);
    expect(owner.canUse()).toBe(true);
    expect(localStorage.getItem('bolo-chat')).toBeNull();
    await expect(old.coordinator.withData(write, false)).rejects.toThrow('being deleted');
    await open().coordinator.withData(write, false);
    expect(write).toHaveBeenCalledTimes(1);
    stopDuring();
    unsubscribe();
  });

  it('recovers an interrupted erase without touching data from another app', async () => {
    jest.useFakeTimers();
    const { open, localStorage } = tabs();
    localStorage.setItem('unrelated-session', 'keep');
    localStorage.setItem('bolo-chat', 'erase');
    const owner = open().coordinator;
    void owner.erase(() => new Promise<void>(() => {}));
    const recovering = open();
    const unsubscribe = recovering.coordinator.subscribe(jest.fn());
    try {
      await jest.advanceTimersByTimeAsync(119_999);
      expect(recovering.reload).not.toHaveBeenCalled();
      expect(localStorage.getItem('bolo-chat')).toBe('erase');
      await jest.advanceTimersByTimeAsync(1);
      expect(recovering.reload).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem('bolo-chat')).toBeNull();
      expect(localStorage.getItem('unrelated-session')).toBe('keep');
      expect(open().coordinator.canUse()).toBe(true);
    } finally {
      unsubscribe();
      jest.useRealTimers();
    }
  });
});
