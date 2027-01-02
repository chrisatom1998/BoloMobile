import { Platform } from 'react-native';

const REVISION_KEY = 'bolo-browser-data-revision';
const LOCK = 'bolo-browser-data';
const PENDING = 'pending:';
const FALLBACK_RECOVERY_MS = 120_000;
const RECOVERY_CHECK_MS = 1_000;

export class BrowserDataUnavailableError extends Error {
  constructor() {
    super('Bolo data is being deleted in this browser.');
  }
}

type Browser = Pick<Window, 'addEventListener' | 'removeEventListener' | 'localStorage' | 'location' | 'navigator' | 'crypto'>;

export function createBrowserDataCoordinator(browser: Browser) {
  const browserStorage = browser.localStorage;
  let revision = browserStorage.getItem(REVISION_KEY);
  let owned: string | null = null;
  let reloadRequested = false;
  let recoveryTimer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const current = () => browserStorage.getItem(REVISION_KEY);

  function canUse() {
    const latest = current();
    return !latest?.startsWith(PENDING) && revision === latest && owned === null;
  }

  function canClear() {
    return canUse() || (owned !== null && current() === owned);
  }

  function notifyDeletion() {
    listeners.forEach((listener) => {
      try { listener(); } catch (error) { console.warn('Bolo could not stop a task before deleting browser data.', error); }
    });
  }

  async function withData<T>(operation: () => T | Promise<T>, allowDuringDeletion: boolean): Promise<T> {
    const assertCurrent = () => {
      if (!(allowDuringDeletion ? canClear() : canUse())) throw new BrowserDataUnavailableError();
    };
    const check = () => {
      assertCurrent();
      return operation();
    };
    // The deletion owner already holds the exclusive lock. It may only perform
    // explicit cleanup, so it must not queue a shared lock behind itself.
    if (!browser.navigator.locks || (allowDuringDeletion && owned !== null)) return check();
    assertCurrent();
    // A cleanup can be waiting for a previous write to settle. Never queue a
    // stale write behind the exclusive lock that owns that cleanup.
    return browser.navigator.locks.request(LOCK, { mode: 'shared', ifAvailable: true }, (lock) => {
      if (!lock) throw new BrowserDataUnavailableError();
      return check();
    });
  }

  function abandon(pending: string) {
    if (current() !== pending) return;
    // The original tab closed during a confirmed wipe. Complete local removal
    // before any browser tab is allowed to hydrate the new installation.
    for (let index = browserStorage.length - 1; index >= 0; index -= 1) {
      const key = browserStorage.key(index);
      if (key?.startsWith('bolo-') && key !== REVISION_KEY) browserStorage.removeItem(key);
    }
    browserStorage.setItem(REVISION_KEY, pending.replace(PENDING, 'ready:'));
  }

  function checkRecovery(pending: string) {
    if (recoveryTimer !== undefined || !listeners.size) return;
    recoveryTimer = setTimeout(() => {
      recoveryTimer = undefined;
      if (current() !== pending || owned !== null) return;
      void (async () => {
        if (browser.navigator.locks) {
          // A live deletion holds this lock. A crashed or closed owner can't.
          await browser.navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => {
            if (lock) abandon(pending);
          });
        } else {
          // Browsers without Web Locks have no reliable way to detect owner
          // exit. Give the active tab time to finish before recovering.
          const started = Number(pending.split(':')[1]);
          if (Date.now() - started >= FALLBACK_RECOVERY_MS) abandon(pending);
        }
      })().catch((error: unknown) => console.warn('Bolo could not finish browser data deletion.', error))
        .finally(checkForChange);
    }, RECOVERY_CHECK_MS);
  }

  function checkForChange() {
    const latest = current();
    if (latest === owned && owned !== null) return;
    if (canUse()) return;
    notifyDeletion();
    if (latest?.startsWith(PENDING)) checkRecovery(latest);
    else if (!reloadRequested) {
      reloadRequested = true;
      browser.location.reload();
    }
  }

  function onStorage(event: StorageEvent) {
    if (event.storageArea === browserStorage && (event.key === REVISION_KEY || event.key === null)) checkForChange();
  }

  function subscribe(listener: () => void) {
    if (!listeners.size) {
      browser.addEventListener('storage', onStorage);
      browser.addEventListener('pageshow', checkForChange);
      browser.addEventListener('focus', checkForChange);
    }
    listeners.add(listener);
    checkForChange();
    return () => {
      listeners.delete(listener);
      if (listeners.size) return;
      browser.removeEventListener('storage', onStorage);
      browser.removeEventListener('pageshow', checkForChange);
      browser.removeEventListener('focus', checkForChange);
      clearTimeout(recoveryTimer);
      recoveryTimer = undefined;
    };
  }

  async function erase(operation: () => Promise<void>) {
    const eraseCurrent = async () => {
      if (!canUse()) return;
      const random = browser.crypto.getRandomValues(new Uint32Array(4)).join('-');
      const token = `${Date.now()}:${random}`;
      const pending = PENDING + token;
      browserStorage.setItem(REVISION_KEY, pending);
      owned = pending;
      try {
        // The originating page also has in-flight work to cancel.
        notifyDeletion();
        await operation();
      } finally {
        try {
          if (current() === pending) {
            const nextRevision = 'ready:' + token;
            browserStorage.setItem(REVISION_KEY, nextRevision);
            revision = nextRevision;
          }
        } finally {
          owned = null;
        }
      }
    };
    if (browser.navigator.locks) await browser.navigator.locks.request(LOCK, eraseCurrent);
    else await eraseCurrent();
  }

  return { canUse, canClear, withData, subscribe, erase };
}

// Establish the revision before the first hydration, retaining it for this
// document's lifetime. An old page never adopts another page's newer revision.
let coordinator: ReturnType<typeof createBrowserDataCoordinator> | undefined;
function browserCoordinator() {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof document === 'undefined') return undefined;
  coordinator ??= createBrowserDataCoordinator(window);
  return coordinator;
}

export function canUseBrowserData() {
  return browserCoordinator()?.canUse() ?? true;
}

export function canClearBrowserData() {
  return browserCoordinator()?.canClear() ?? true;
}

export async function runWithBrowserData<T>(operation: () => T | Promise<T>, allowDuringDeletion = false): Promise<T> {
  const state = browserCoordinator();
  return state ? state.withData(operation, allowDuringDeletion) : operation();
}

export function subscribeToBrowserDataDeletion(listener: () => void) {
  return browserCoordinator()?.subscribe(listener) ?? (() => undefined);
}

export async function runBrowserDataDeletion(operation: () => Promise<void>): Promise<void> {
  const state = browserCoordinator();
  if (state) await state.erase(operation);
  else await operation();
}
