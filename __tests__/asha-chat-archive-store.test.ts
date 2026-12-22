jest.mock('@/lib/sensitive-storage', () => ({
  wrapSensitiveStorage: (storage: unknown) => storage,
}));
jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      __store: store,
      getAllKeys: jest.fn(async () => [...store.keys()]),
      getItem: jest.fn(async (key: string) => store.get(key) ?? null),
      multiGet: jest.fn(async (keys: string[]) => keys.map((key) => [key, store.get(key) ?? null])),
      multiRemove: jest.fn(async (keys: string[]) => {
        keys.forEach((key) => store.delete(key));
      }),
      removeItem: jest.fn(async (key: string) => {
        store.delete(key);
      }),
      setItem: jest.fn(async (key: string, value: string) => {
        store.set(key, value);
      }),
    },
  };
});
jest.mock('@/lib/observability', () => ({ observe: jest.fn() }));

import { Platform } from 'react-native';

import { MAX_ASHA_CHATS, ashaChatKey, createAshaChatRecord, type AshaChatRecord } from '../src/lib/asha-chat-archive';
import { storageKeys } from '../src/lib/storage';
import type { ChatMessage } from '../src/state/app-state-types';

type Store = typeof import('../src/lib/asha-chat-archive-store');

const asyncStorage = jest.requireMock('@react-native-async-storage/async-storage').default as {
  __store: Map<string, string>;
  getAllKeys: jest.Mock;
  multiRemove: jest.Mock;
  setItem: jest.Mock;
};

const base = Date.parse('2026-11-20T18:00:00.000Z');
function chat(index: number): ChatMessage[] {
  return [
    { id: `you-${base + index * 60_000}`, role: 'you', text: `Question ${index}` },
    { id: `asha-${base + index * 60_000}`, role: 'asha', text: `Answer ${index}`, language: 'en' },
  ];
}
function stored(index: number): AshaChatRecord {
  return createAshaChatRecord(chat(index)) as AshaChatRecord;
}

/** A fresh copy of the store, as after an app restart. Storage contents carry over. */
function loadStore(): Store {
  let store!: Store;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    store = require('../src/lib/asha-chat-archive-store') as Store;
  });
  return store;
}

describe('Asha chat history store', () => {
  beforeEach(() => {
    asyncStorage.__store.clear();
    jest.clearAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('saves a chat under its own key and lists it again after a restart', async () => {
    const store = loadStore();
    expect(await store.archiveAshaChat(chat(1))).toBe(true);
    expect(store.getAshaChats().map((record) => record.id)).toEqual([stored(1).id]);
    expect(JSON.parse(asyncStorage.__store.get(ashaChatKey(stored(1).id)) ?? 'null')).toEqual(stored(1));

    const restarted = loadStore();
    await restarted.ensureAshaChatsLoaded();
    expect(restarted.getAshaChats()).toEqual([stored(1)]);
  });

  it('saves nothing for an empty chat', async () => {
    const store = loadStore();
    expect(await store.archiveAshaChat([])).toBe(false);
    expect(asyncStorage.setItem).not.toHaveBeenCalled();
    expect(store.getAshaChats()).toEqual([]);
  });

  it('lists newest first and replaces a chat that is saved again after it grew', async () => {
    const store = loadStore();
    await store.archiveAshaChat(chat(1));
    await store.archiveAshaChat(chat(2));
    expect(store.getAshaChats().map((record) => record.messages[0]?.text)).toEqual(['Question 2', 'Question 1']);

    const grown: ChatMessage[] = [...chat(1), { id: `you-${base + 10 * 60_000}`, role: 'you', text: 'One more thing' }];
    await store.archiveAshaChat(grown);
    const chats = store.getAshaChats();
    expect(chats).toHaveLength(2);
    expect(chats[0]?.messages).toHaveLength(3);
    expect([...asyncStorage.__store.keys()]).toHaveLength(2);
  });

  it('drops the oldest chat from memory and disk once the cap is passed', async () => {
    for (let index = 0; index < MAX_ASHA_CHATS; index += 1) {
      asyncStorage.__store.set(ashaChatKey(stored(index).id), JSON.stringify(stored(index)));
    }
    const store = loadStore();
    await store.archiveAshaChat(chat(MAX_ASHA_CHATS));
    expect(store.getAshaChats()).toHaveLength(MAX_ASHA_CHATS);
    expect(asyncStorage.__store.has(ashaChatKey(stored(0).id))).toBe(false);
    expect(asyncStorage.__store.has(ashaChatKey(stored(MAX_ASHA_CHATS).id))).toBe(true);
    expect([...asyncStorage.__store.keys()]).toHaveLength(MAX_ASHA_CHATS);
  });

  it('keeps the archive out of History while New chat waits, then rejects a stale reopen of the same chat', async () => {
    const store = loadStore();
    await store.archiveAshaChat(chat(1));
    const existing = store.getAshaChats()[0]!;
    const newer = [...chat(1), ...chat(2)];
    let clearCurrent!: (saved: boolean) => void;
    let clearStarted!: () => void;
    const started = new Promise<void>((resolve) => { clearStarted = resolve; });
    const reset = store.archiveAshaChat(newer, () => {
      clearStarted();
      return new Promise<boolean>((resolve) => { clearCurrent = resolve; });
    });
    await started;
    expect(store.getAshaChats()).toEqual([existing]);
    expect(asyncStorage.__store.has(ashaChatKey(existing.id))).toBe(true);

    const switchCurrent = jest.fn(async () => true);
    const staleReopen = store.swapAshaChat(existing, [], switchCurrent);
    clearCurrent(true);
    expect(await reset).toBe(true);
    expect(await staleReopen).toBe(false);
    expect(switchCurrent).not.toHaveBeenCalled();
    expect(store.getAshaChats()).toEqual([createAshaChatRecord(newer)]);
  });

  it.each([false, true])('keeps every previous chat after a failed New chat at capacity (rollback cleanup failed: %s)', async (cleanupFailed) => {
    const store = loadStore();
    for (let index = 0; index < MAX_ASHA_CHATS; index += 1) {
      asyncStorage.__store.set(ashaChatKey(stored(index).id), JSON.stringify(stored(index)));
    }
    const open = stored(MAX_ASHA_CHATS);
    asyncStorage.__store.set(storageKeys.chatHistory, JSON.stringify(open.messages));
    await store.ensureAshaChatsLoaded();
    const before = store.getAshaChats();
    if (cleanupFailed) asyncStorage.multiRemove.mockRejectedValueOnce(new Error('cleanup failed'));

    const reset = await store.archiveAshaChat(open.messages, async () => {
      expect(store.getAshaChats()).toEqual(before);
      expect(asyncStorage.__store.has(ashaChatKey(open.id))).toBe(true);
      expect(asyncStorage.__store.has(ashaChatKey(stored(0).id))).toBe(true);
      return false;
    });
    expect(reset).toBe(false);
    expect(store.getAshaChats()).toEqual(before);
    expect(asyncStorage.__store.has(ashaChatKey(stored(0).id))).toBe(true);

    const restarted = loadStore();
    await restarted.ensureAshaChatsLoaded();
    expect(restarted.getAshaChats()).toEqual(before);
    expect(asyncStorage.__store.get(storageKeys.chatHistory)).toBe(JSON.stringify(open.messages));
    expect(asyncStorage.__store.has(ashaChatKey(open.id))).toBe(false);
  });

  it('removes a recovered duplicate of the open chat even when History is below capacity', async () => {
    const open = stored(3);
    asyncStorage.__store.set(ashaChatKey(stored(1).id), JSON.stringify(stored(1)));
    asyncStorage.__store.set(ashaChatKey(open.id), JSON.stringify(open));
    asyncStorage.__store.set(storageKeys.chatHistory, JSON.stringify(open.messages));
    const store = loadStore();
    await store.ensureAshaChatsLoaded();
    expect(store.getAshaChats()).toEqual([stored(1)]);
    expect(asyncStorage.__store.has(ashaChatKey(open.id))).toBe(false);
  });

  it('keeps the durable backup when clearing current rejects after changing storage', async () => {
    const store = loadStore();
    const open = stored(3);
    asyncStorage.__store.set(storageKeys.chatHistory, JSON.stringify(open.messages));
    const reset = await store.archiveAshaChat(open.messages, async () => {
      asyncStorage.__store.delete(storageKeys.chatHistory);
      return false;
    });

    expect(reset).toBe(false);
    const restarted = loadStore();
    await restarted.ensureAshaChatsLoaded();
    expect(restarted.getAshaChats()).toEqual([open]);
  });

  it('does not remove the other browser tab’s staged backup when it loads History mid-reset', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    const store = loadStore();
    const open = stored(3);
    asyncStorage.__store.set(storageKeys.chatHistory, JSON.stringify(open.messages));
    let finishClear!: () => void;
    let clearStarted!: () => void;
    const started = new Promise<void>((resolve) => { clearStarted = resolve; });
    const waitingToClear = new Promise<void>((resolve) => { finishClear = resolve; });
    const reset = store.archiveAshaChat(open.messages, async () => {
      clearStarted();
      await waitingToClear;
      asyncStorage.__store.set(storageKeys.chatHistory, '[]');
      return true;
    });

    await started;
    const otherTab = loadStore();
    await otherTab.ensureAshaChatsLoaded();
    expect(otherTab.getAshaChats()).toEqual([]);
    expect(asyncStorage.__store.has(ashaChatKey(open.id))).toBe(true);

    finishClear();
    expect(await reset).toBe(true);
    const restarted = loadStore();
    await restarted.ensureAshaChatsLoaded();
    expect(restarted.getAshaChats()).toEqual([open]);
  });

  it.each([true, false])('holds the oldest chat at capacity until a reopen finishes (stored: %s)', async (accepted) => {
    const store = loadStore();
    for (let index = 0; index < MAX_ASHA_CHATS; index += 1) {
      asyncStorage.__store.set(ashaChatKey(stored(index).id), JSON.stringify(stored(index)));
    }
    await store.ensureAshaChatsLoaded();
    const before = store.getAshaChats();
    const oldest = before.at(-1)!;
    const added = stored(MAX_ASHA_CHATS);
    asyncStorage.__store.set(storageKeys.chatHistory, JSON.stringify(added.messages));
    const swap = jest.fn(async () => {
      expect(store.getAshaChats()).toEqual(before);
      expect(asyncStorage.__store.has(ashaChatKey(oldest.id))).toBe(true);
      expect(asyncStorage.__store.has(ashaChatKey(added.id))).toBe(true);
      if (accepted) asyncStorage.__store.set(storageKeys.chatHistory, JSON.stringify(oldest.messages));
      return accepted;
    });
    expect(await store.swapAshaChat(oldest, added.messages, swap)).toBe(accepted);
    expect(swap).toHaveBeenCalledTimes(1);
    expect(asyncStorage.__store.size).toBe(MAX_ASHA_CHATS + 1);
    const expected = accepted ? [added, ...before.slice(0, -1)] : before;
    expect(store.getAshaChats()).toEqual(expected);
    const restarted = loadStore();
    await restarted.ensureAshaChatsLoaded();
    expect(restarted.getAshaChats()).toEqual(expected);
  });

  it.each([MAX_ASHA_CHATS, 11])('keeps the oldest archive on restart after an interrupted switch with current chat %i', async (open) => {
    // One extra record is present if the app stopped between writes or cleanup failed.
    for (let index = 0; index <= MAX_ASHA_CHATS; index += 1) {
      asyncStorage.__store.set(ashaChatKey(stored(index).id), JSON.stringify(stored(index)));
    }
    asyncStorage.__store.set(storageKeys.chatHistory, JSON.stringify([...chat(open), ...chat(100)]));
    const restarted = loadStore();
    await restarted.ensureAshaChatsLoaded();
    expect(restarted.getAshaChats()).toHaveLength(MAX_ASHA_CHATS);
    expect(restarted.getAshaChats()).toContainEqual(stored(0));
    expect(restarted.getAshaChats()).not.toContainEqual(stored(open));
    expect(asyncStorage.__store.has(ashaChatKey(stored(0).id))).toBe(true);
    expect(asyncStorage.__store.has(ashaChatKey(stored(open).id))).toBe(false);
    expect(asyncStorage.__store.has(storageKeys.chatHistory)).toBe(true);
  });

  it('leaves both conversations alone when archiving fails, or the selected chat is stale', async () => {
    const store = loadStore();
    await store.archiveAshaChat(chat(1));
    const selected = store.getAshaChats()[0]!;
    const swap = jest.fn(async () => true);
    asyncStorage.setItem.mockRejectedValueOnce(new Error('disk full'));
    expect(await store.swapAshaChat(selected, chat(2), swap)).toBe(false);
    expect(store.getAshaChats()).toEqual([selected]);
    await store.archiveAshaChat([...chat(1), ...chat(3)]);
    expect(await store.swapAshaChat(selected, chat(2), swap)).toBe(false);
    expect(swap).not.toHaveBeenCalled();
    expect(store.getAshaChats()[0]?.messages).toEqual([...chat(1), ...chat(3)]);
    expect(asyncStorage.__store.size).toBe(1);
  });

  it('a bulk deletion during a pending backup prevents the switch and removes temporary copies', async () => {
    const store = loadStore();
    await store.archiveAshaChat(chat(1));
    const selected = store.getAshaChats()[0]!;
    const swap = jest.fn(async () => true);
    let deletion!: Promise<void>;
    asyncStorage.setItem.mockImplementationOnce(async (key: string, value: string) => {
      deletion = store.deleteAllAshaChats();
      asyncStorage.__store.set(key, value);
    });
    expect(await store.swapAshaChat(selected, chat(2), swap)).toBe(false);
    await deletion;
    expect(swap).not.toHaveBeenCalled();
    expect(store.getAshaChats()).toEqual([]);
    expect(asyncStorage.__store.size).toBe(0);
  });

  it.each([true, false])('reconciles an existing backup without losing a newer copy (stored: %s)', async (accepted) => {
    const store = loadStore();
    await store.archiveAshaChat(chat(1));
    await store.archiveAshaChat(chat(2));
    const selected = store.getAshaChats()[0]!;
    const newer = [...chat(1), ...chat(3)];
    asyncStorage.__store.set(storageKeys.chatHistory, JSON.stringify(newer));
    expect(await store.swapAshaChat(selected, newer, async () => {
      if (accepted) asyncStorage.__store.set(storageKeys.chatHistory, JSON.stringify(selected.messages));
      return accepted;
    })).toBe(accepted);
    const expected = accepted ? [createAshaChatRecord(newer)] : [stored(2), stored(1)];
    expect(store.getAshaChats()).toEqual(expected);
    if (!accepted) expect(JSON.parse(asyncStorage.__store.get(ashaChatKey(stored(1).id))!)).toEqual(stored(1));
    const restarted = loadStore();
    await restarted.ensureAshaChatsLoaded();
    expect(restarted.getAshaChats()).toEqual(accepted ? expected : [stored(2)]);
  });

  it('removes damaged values on load and keeps the good ones', async () => {
    asyncStorage.__store.set(ashaChatKey(stored(1).id), JSON.stringify(stored(1)));
    asyncStorage.__store.set(ashaChatKey('broken'), '{not json');
    // A record stored under another chat's key is not trusted either.
    asyncStorage.__store.set(ashaChatKey('wrong-key'), JSON.stringify(stored(2)));
    asyncStorage.__store.set('bolo-chat-history', 'untouched');
    const store = loadStore();
    await store.ensureAshaChatsLoaded();
    await store.removeAshaChat('nothing');
    expect(store.getAshaChats()).toEqual([stored(1)]);
    expect([...asyncStorage.__store.keys()].sort()).toEqual([ashaChatKey(stored(1).id), 'bolo-chat-history'].sort());
  });

  it('removes one chat and tells subscribers', async () => {
    const store = loadStore();
    await store.archiveAshaChat(chat(1));
    await store.archiveAshaChat(chat(2));
    const listener = jest.fn();
    const unsubscribe = store.subscribeAshaChats(listener);
    await store.removeAshaChat(stored(1).id);
    expect(listener).toHaveBeenCalled();
    expect(store.getAshaChats().map((record) => record.id)).toEqual([stored(2).id]);
    expect(asyncStorage.__store.has(ashaChatKey(stored(1).id))).toBe(false);
    unsubscribe();
  });

  it('keeps the chat in history if removal fails and lets the learner retry', async () => {
    const store = loadStore();
    await store.archiveAshaChat(chat(1));
    asyncStorage.multiRemove.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(store.removeAshaChat(stored(1).id)).rejects.toThrow('storage unavailable');
    expect(store.getAshaChats()).toEqual([stored(1)]);
    expect(asyncStorage.__store.has(ashaChatKey(stored(1).id))).toBe(true);
    await store.removeAshaChat(stored(1).id);
    expect(store.getAshaChats()).toEqual([]);
    expect(asyncStorage.__store.has(ashaChatKey(stored(1).id))).toBe(false);
  });

  it('shows remaining chats on the next visit if Clear fails, then retries cleanly', async () => {
    const store = loadStore();
    await store.archiveAshaChat(chat(1));
    asyncStorage.multiRemove.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(store.deleteAllAshaChats('clearChat')).rejects.toThrow('storage unavailable');
    await store.ensureAshaChatsLoaded();
    expect(store.getAshaChats()).toEqual([stored(1)]);
    await store.deleteAllAshaChats('clearChat');
    await store.ensureAshaChatsLoaded();
    expect(store.getAshaChats()).toEqual([]);
    expect(asyncStorage.__store.has(ashaChatKey(stored(1).id))).toBe(false);
  });

  it('does not report a single deletion as successful when a failed bulk clear interrupted it', async () => {
    const store = loadStore();
    await store.archiveAshaChat(chat(1));
    asyncStorage.multiRemove.mockRejectedValueOnce(new Error('storage unavailable'));
    const removal = store.removeAshaChat(stored(1).id);
    const clear = store.deleteAllAshaChats('clearChat');
    const outcomes = await Promise.allSettled([removal, clear]);
    expect(outcomes.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
    await store.ensureAshaChatsLoaded();
    expect(store.getAshaChats()).toEqual([stored(1)]);
  });

  it('keeps old chats hidden after a failed device reset', async () => {
    const store = loadStore();
    await store.archiveAshaChat(chat(1));
    asyncStorage.multiRemove.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(store.deleteAllAshaChats()).rejects.toThrow('storage unavailable');
    await store.ensureAshaChatsLoaded();
    expect(store.getAshaChats()).toEqual([]);
  });

  it('deletes everything, including a save still waiting, and does not read old chats back', async () => {
    asyncStorage.__store.set(ashaChatKey(stored(1).id), JSON.stringify(stored(1)));
    const store = loadStore();
    // Not awaited: this save is still waiting on the first load when deletion happens.
    const pending = store.archiveAshaChat(chat(2));
    const deleted = store.deleteAllAshaChats();
    expect(store.getAshaChats()).toEqual([]);
    await deleted;
    expect(await pending).toBe(false);
    await store.ensureAshaChatsLoaded();
    expect(store.getAshaChats()).toEqual([]);
    expect([...asyncStorage.__store.keys()]).toEqual([]);

    // The store still works afterwards.
    expect(await store.archiveAshaChat(chat(3))).toBe(true);
    expect(store.getAshaChats()).toHaveLength(1);
  });

  it('leaves the archive unchanged and reports false when the write fails', async () => {
    const store = loadStore();
    asyncStorage.setItem.mockRejectedValueOnce(new Error('disk full'));
    expect(await store.archiveAshaChat(chat(1))).toBe(false);
    expect(store.getAshaChats()).toEqual([]);
    // The next save goes through: one failure does not jam the queue.
    expect(await store.archiveAshaChat(chat(2))).toBe(true);
  });
});
