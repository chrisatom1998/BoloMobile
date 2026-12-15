import type { SensitiveStore } from '../src/lib/sensitive-storage';

let mockCanUseBrowserData = true;
let mockCanClearBrowserData = true;

jest.mock('react-native', () => {
  const actual = jest.requireActual<typeof import('react-native')>('react-native');
  return Object.create(actual, { Platform: { value: { ...actual.Platform, OS: 'web' } } });
});
jest.mock('@/lib/browser-data-deletion', () => ({
  async runWithBrowserData<T>(operation: () => T, allowDuringDeletion = false) {
    if (!(allowDuringDeletion ? mockCanClearBrowserData : mockCanUseBrowserData)) {
      throw new Error('Bolo data is being deleted in this browser.');
    }
    return operation();
  },
}));

const { webcrypto } = jest.requireActual<{ webcrypto: Crypto }>('node:crypto');

const keyName = 'bolo-history-seal-v1';
const existingKey = 'a'.repeat(64);

function openTab() {
  let storage!: typeof import('../src/lib/sensitive-storage');
  jest.isolateModules(() => {
    storage = jest.requireActual<typeof storage>('../src/lib/sensitive-storage');
  });
  return storage;
}

function sharedStorage(values = new Map<string, string>()) {
  return {
    values,
    getItem: jest.fn(async (key: string) => values.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => { values.set(key, value); }),
  } satisfies SensitiveStore & { values: Map<string, string> };
}

function browserWithSharedLockManager() {
  let queued = Promise.resolve();
  const request = jest.fn(<T,>(_name: string, callback: () => Promise<T>) => {
    const next = queued.then(callback);
    queued = next.then(() => undefined, () => undefined);
    return next;
  });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request } } });
  return request;
}

const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');

beforeEach(() => {
  mockCanUseBrowserData = true;
  mockCanClearBrowserData = true;
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
});

afterEach(() => {
  if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
  else Reflect.deleteProperty(globalThis, 'navigator');
  if (cryptoDescriptor) Object.defineProperty(globalThis, 'crypto', cryptoDescriptor);
  else Reflect.deleteProperty(globalThis, 'crypto');
});

it('uses one encryption key when two tabs first save at the same time', async () => {
  const request = browserWithSharedLockManager();
  const store = sharedStorage();
  let releaseFirstReads!: () => void;
  const firstReads = new Promise<void>((resolve) => { releaseFirstReads = resolve; });
  let initialReads = 0;
  store.getItem.mockImplementation(async (key) => {
    const value = store.values.get(key) ?? null;
    if (key === keyName && initialReads < 2) {
      initialReads++;
      if (initialReads === 2) releaseFirstReads();
      await firstReads;
    }
    return value;
  });

  const firstTab = openTab();
  const secondTab = openTab();
  await Promise.all([
    firstTab.writeSensitiveItem(store, 'chat-one', 'नमस्ते'),
    secondTab.writeSensitiveItem(store, 'chat-two', 'फिर मिलेंगे'),
  ]);

  expect(request).toHaveBeenCalledTimes(2);
  expect(store.setItem.mock.calls.filter(([key]) => key === keyName)).toHaveLength(1);
  const newTab = openTab();
  await expect(newTab.readSensitiveItem(store, 'chat-one')).resolves.toBe('नमस्ते');
  await expect(newTab.readSensitiveItem(store, 'chat-two')).resolves.toBe('फिर मिलेंगे');
});

it('keeps using an existing browser key without Web Locks', async () => {
  const store = sharedStorage(new Map([[keyName, existingKey]]));
  const tab = openTab();
  await tab.writeSensitiveItem(store, 'chat', 'existing-key conversation');

  expect(store.setItem.mock.calls.map(([key]) => key)).toEqual(['chat']);
  await expect(openTab().readSensitiveItem(store, 'chat')).resolves.toBe('existing-key conversation');
});

it('uses the current shared key instead of restoring an older cached key', async () => {
  const store = sharedStorage(new Map([[keyName, existingKey]]));
  const tab = openTab();
  await tab.writeSensitiveItem(store, 'before', 'before the key changed');
  const replacementKey = 'b'.repeat(64);
  store.values.set(keyName, replacementKey);
  await tab.writeSensitiveItem(store, 'after', 'after the key changed');

  expect(store.values.get(keyName)).toBe(replacementKey);
  await expect(openTab().readSensitiveItem(store, 'after')).resolves.toBe('after the key changed');
});

it('does not create a key for an encrypted read when the old key is unavailable', async () => {
  const request = browserWithSharedLockManager();
  const store = sharedStorage(new Map([[keyName, existingKey]]));
  const tab = openTab();
  const sealed = await tab.sealSensitiveValue(store, 'saved chat');
  store.values.delete(keyName);

  await expect(tab.revealSensitiveValue(sealed, store)).rejects.toThrow('key for saved conversations is unavailable');
  expect(store.setItem).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

it('leaves storage untouched if the browser cannot coordinate first key creation', async () => {
  const store = sharedStorage();
  const tab = openTab();

  await expect(tab.writeSensitiveItem(store, 'chat', 'new conversation')).rejects.toThrow('cannot safely create a key');
  expect(store.values.size).toBe(0);
});

it('does not write a sealed conversation from a stale tab', async () => {
  const store = sharedStorage(new Map([[keyName, existingKey]]));
  const pending = openTab().writeSensitiveItem(store, 'chat', 'old conversation');
  mockCanUseBrowserData = false;

  await expect(pending).rejects.toThrow('Bolo data is being deleted in this browser');
  expect(store.setItem).not.toHaveBeenCalled();
});

it('does not provision a key while chat writes are blocked, even for the deletion owner', async () => {
  browserWithSharedLockManager();
  const store = sharedStorage();
  const pending = openTab().writeSensitiveItem(store, 'chat', 'old conversation');
  mockCanUseBrowserData = false;

  await expect(pending).rejects.toThrow('Bolo data is being deleted in this browser');
  expect(store.setItem).not.toHaveBeenCalled();
});

it('lets only the deletion owner finish removing encrypted records during reset', async () => {
  const disk = sharedStorage();
  const store = {
    ...disk,
    removeItem: jest.fn(async (key: string) => { disk.values.delete(key); }),
    multiRemove: jest.fn(async (keys: readonly string[]) => { keys.forEach((key) => disk.values.delete(key)); }),
  };
  const tab = openTab();
  mockCanUseBrowserData = false;

  await expect(tab.wrapSensitiveStorage(store).removeItem('chat')).rejects.toThrow('Bolo data is being deleted');
  await expect(tab.wrapSensitiveStorage(store).multiRemove(['voice-log'])).rejects.toThrow('Bolo data is being deleted');
  expect(store.removeItem).not.toHaveBeenCalled();
  expect(store.multiRemove).not.toHaveBeenCalled();

  const deletionStorage = tab.wrapSensitiveStorage(store, undefined, true);
  await deletionStorage.removeItem('chat');
  await deletionStorage.multiRemove(['voice-log']);
  expect(store.removeItem).toHaveBeenCalledWith('chat');
  expect(store.multiRemove).toHaveBeenCalledWith(['voice-log']);

  mockCanClearBrowserData = false;
  await expect(deletionStorage.removeItem('chat')).rejects.toThrow('Bolo data is being deleted');
  expect(store.removeItem).toHaveBeenCalledTimes(1);
});
