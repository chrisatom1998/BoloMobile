/**
 * Encrypts Asha chat history and the session log before they are written to
 * AsyncStorage. The AES-256-GCM key lives in the platform keystore
 * (expo-secure-store) on Android and iOS. Web and unit tests have no keystore,
 * so the key falls back to the same key-value store as the ciphertext.
 *
 * Legacy plaintext is rewritten on read. A failed rewrite still returns the
 * old value, so a full disk cannot drop history that is already on the device.
 */
import type { AESEncryptionKey, AESSealedData } from 'expo-crypto';
import { Platform } from 'react-native';

import { runWithBrowserData } from '@/lib/browser-data-deletion';

export const SENSITIVE_VALUE_PREFIX = 'bolo-enc-v1:';
export const HISTORY_SEAL_ACCOUNT = 'bolo-history-seal-v1';

const IV_BYTES = 12;
const KEY_BYTES = 32;

export type SensitiveStore = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem?(key: string): Promise<void>;
  getAllKeys?(): Promise<readonly string[]>;
  multiGet?(keys: readonly string[]): Promise<readonly [string, string | null][]>;
  multiRemove?(keys: readonly string[]): Promise<void>;
};

type KeyMaterial = {
  hex: string;
};

type SecureApi = {
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
};

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

let secureApi: SecureApi | null | undefined;
let secureKeyPromise: Promise<KeyMaterial> | null = null;
let fallbackKeyPromise: Promise<KeyMaterial> | null = null;
/**
 * Serializes migration rewrites with deletion for each storage key. Hydration
 * encrypts leftover plaintext inside the read, outside the session log's own
 * write queue. Delete Bolo data must wait for that rewrite and then remove its
 * result, and a rewrite must not start until an in-flight delete has finished.
 */
const keyQueues = new Map<string, Promise<void>>();

function withKeys<T>(keys: readonly string[], task: () => Promise<T>): Promise<T> {
  const ordered = [...new Set(keys)].sort();
  const releases: (() => void)[] = [];
  let pending = Promise.resolve();
  for (const key of ordered) {
    const previous = keyQueues.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((done) => {
      release = done;
    });
    const settled = previous.then(() => gate).then(() => undefined, () => undefined);
    keyQueues.set(key, settled);
    settled.then(() => {
      if (keyQueues.get(key) === settled) keyQueues.delete(key);
    }, () => undefined);
    releases.push(release);
    pending = pending.then(() => previous);
  }
  return pending.then(task).finally(() => {
    for (const release of releases) release();
  });
}

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(KEY_BYTES);
  for (let index = 0; index < KEY_BYTES; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let result = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index] ?? 0;
    const second = index + 1 < bytes.length ? bytes[index + 1] ?? 0 : 0;
    const third = index + 2 < bytes.length ? bytes[index + 2] ?? 0 : 0;
    const triple = (first << 16) | (second << 8) | third;
    result += BASE64[(triple >>> 18) & 63];
    result += BASE64[(triple >>> 12) & 63];
    result += index + 1 < bytes.length ? BASE64[(triple >>> 6) & 63] : '=';
    result += index + 2 < bytes.length ? BASE64[triple & 63] : '=';
  }
  return result;
}

function base64Value(char: string | undefined): number {
  if (!char) return -1;
  return BASE64.indexOf(char);
}

function base64ToBytes(value: string): Uint8Array {
  const cleaned = value.replace(/[^A-Za-z0-9+/]/gu, '');
  const bytes: number[] = [];
  for (let index = 0; index < cleaned.length; index += 4) {
    const first = base64Value(cleaned[index]);
    const second = base64Value(cleaned[index + 1]);
    const third = base64Value(cleaned[index + 2]);
    const fourth = base64Value(cleaned[index + 3]);
    if (first < 0 || second < 0) break;
    bytes.push(((first << 2) | (second >> 4)) & 255);
    if (third >= 0) bytes.push((((second & 15) << 4) | (third >> 2)) & 255);
    if (fourth >= 0) bytes.push((((third & 3) << 6) | fourth) & 255);
  }
  return Uint8Array.from(bytes);
}

function asBufferSource(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

function subtleCrypto(): SubtleCrypto | null {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.encrypt !== 'function' || typeof subtle.decrypt !== 'function' || typeof subtle.importKey !== 'function') return null;
  return subtle;
}

async function randomBytes(size: number): Promise<Uint8Array> {
  const bytes = new Uint8Array(size);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
    return bytes;
  }
  const { getRandomBytesAsync } = await import('expo-crypto');
  return new Uint8Array(await getRandomBytesAsync(size));
}

async function secureStoreApi(): Promise<SecureApi | null> {
  if (secureApi !== undefined) return secureApi;
  try {
    const SecureStore = await import('expo-secure-store');
    if (await SecureStore.isAvailableAsync()) {
      secureApi = {
        get: () => SecureStore.getItemAsync(HISTORY_SEAL_ACCOUNT),
        set: (value) => SecureStore.setItemAsync(HISTORY_SEAL_ACCOUNT, value),
      };
      return secureApi;
    }
  } catch {
    // Expo SecureStore has no web or Jest native module. The key falls back below.
  }
  secureApi = null;
  return null;
}

function reusableKey(existing: string | null): string | null {
  return existing && /^[0-9a-f]{64}$/iu.test(existing) ? existing.toLowerCase() : null;
}

async function materialize(existing: string | null, persist: (hex: string) => Promise<void>, create: boolean): Promise<KeyMaterial> {
  const reusable = reusableKey(existing);
  // A locked keychain may be temporarily unreadable. A read must never mint a
  // replacement key and make already-sealed conversations unrecoverable.
  if (!reusable && !create) throw new Error('The key for saved conversations is unavailable.');
  const hex = reusable ?? bytesToHex(await randomBytes(KEY_BYTES));
  if (hex !== existing?.toLowerCase()) await persist(hex);
  return { hex };
}

async function importedSubtleKey(hex: string): Promise<CryptoKey | null> {
  const subtle = subtleCrypto();
  if (!subtle) return null;
  // Import on each use. Jest replaces the Web Crypto mocks between tests, which
  // invalidates a CryptoKey captured earlier in the process.
  return subtle.importKey('raw', asBufferSource(hexToBytes(hex)), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

function rememberKey(slot: 'secure' | 'fallback', create: () => Promise<KeyMaterial>): Promise<KeyMaterial> {
  const current = slot === 'secure' ? secureKeyPromise : fallbackKeyPromise;
  if (current) return current;
  const pending = create().catch((error: unknown) => {
    if (slot === 'secure') secureKeyPromise = null;
    else fallbackKeyPromise = null;
    throw error;
  });
  if (slot === 'secure') secureKeyPromise = pending;
  else fallbackKeyPromise = pending;
  return pending;
}

async function loadBrowserKey(store: SensitiveStore, create: boolean): Promise<KeyMaterial> {
  const existing = reusableKey(await store.getItem(HISTORY_SEAL_ACCOUNT));
  if (existing) return { hex: existing };
  if (!create) throw new Error('The key for saved conversations is unavailable.');

  const locks = globalThis.navigator?.locks;
  // An existing key works without locks. Creating a new one needs to be
  // exclusive across tabs or two successful saves could use different keys.
  if (!locks) throw new Error('This browser cannot safely create a key for saved conversations.');
  // Take the data lock first so deletion and key creation cannot overlap.
  return runWithBrowserData(() => locks.request(HISTORY_SEAL_ACCOUNT, async () => materialize(
    await store.getItem(HISTORY_SEAL_ACCOUNT),
    (hex) => store.setItem(HISTORY_SEAL_ACCOUNT, hex),
    true,
  )));
}

async function loadKey(store: SensitiveStore, create: boolean): Promise<KeyMaterial> {
  if (Platform.OS === 'web') return loadBrowserKey(store, create);

  const secure = await secureStoreApi();
  if (secure) {
    return rememberKey('secure', async () => materialize(await secure.get(), (hex) => secure.set(hex), create));
  }
  const material = await rememberKey('fallback', async () => materialize(
    await store.getItem(HISTORY_SEAL_ACCOUNT),
    (hex) => store.setItem(HISTORY_SEAL_ACCOUNT, hex),
    create,
  ));
  if (create && (await store.getItem(HISTORY_SEAL_ACCOUNT)) !== material.hex) {
    await store.setItem(HISTORY_SEAL_ACCOUNT, material.hex);
  }
  return material;
}

async function sealWithExpo(plaintext: Uint8Array, iv: Uint8Array, keyHex: string): Promise<Uint8Array> {
  const { AESEncryptionKey, aesEncryptAsync } = await import('expo-crypto');
  const key = await AESEncryptionKey.import(keyHex, 'hex');
  const sealed = await aesEncryptAsync(plaintext, key, { nonce: { bytes: iv } });
  const ciphertext = await sealed.ciphertext({ encoding: 'bytes', includeTag: true });
  return typeof ciphertext === 'string' ? base64ToBytes(ciphertext) : new Uint8Array(ciphertext);
}

async function openWithExpo(iv: Uint8Array, ciphertext: Uint8Array, keyHex: string): Promise<Uint8Array> {
  const { AESEncryptionKey, AESSealedData, aesDecryptAsync } = await import('expo-crypto');
  const key: AESEncryptionKey = await AESEncryptionKey.import(keyHex, 'hex');
  const sealed: AESSealedData = AESSealedData.fromParts(iv, ciphertext, 16);
  const plain = await aesDecryptAsync(sealed, key);
  return typeof plain === 'string' ? base64ToBytes(plain) : new Uint8Array(plain);
}

async function seal(plaintext: string, key: KeyMaterial): Promise<string> {
  const iv = await randomBytes(IV_BYTES);
  const encoded = new TextEncoder().encode(plaintext);
  const cryptoKey = await importedSubtleKey(key.hex);
  const subtle = subtleCrypto();
  const cipher = cryptoKey && subtle
    ? new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: asBufferSource(iv) }, cryptoKey, asBufferSource(encoded)))
    : await sealWithExpo(encoded, iv, key.hex);
  const packed = new Uint8Array(iv.length + cipher.length);
  packed.set(iv, 0);
  packed.set(cipher, iv.length);
  return bytesToBase64(packed);
}

async function open(payload: string, key: KeyMaterial): Promise<string> {
  const packed = base64ToBytes(payload);
  if (packed.length < IV_BYTES + 16) throw new Error('sealed value is too short');
  const iv = packed.slice(0, IV_BYTES);
  const cipher = packed.slice(IV_BYTES);
  const cryptoKey = await importedSubtleKey(key.hex);
  const subtle = subtleCrypto();
  const plain = cryptoKey && subtle
    ? new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: asBufferSource(iv) }, cryptoKey, asBufferSource(cipher)))
    : await openWithExpo(iv, cipher, key.hex);
  return new TextDecoder().decode(plain);
}

export function isSensitiveEnvelope(value: string): boolean {
  return value.startsWith(SENSITIVE_VALUE_PREFIX);
}

export async function sealSensitiveValue(store: SensitiveStore, plaintext: string): Promise<string> {
  return SENSITIVE_VALUE_PREFIX + await seal(plaintext, await loadKey(store, true));
}

function defaultStore(): SensitiveStore {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('@react-native-async-storage/async-storage') as { default: SensitiveStore }).default;
}

export async function revealSensitiveValue(stored: string, store?: SensitiveStore): Promise<string> {
  if (!isSensitiveEnvelope(stored)) return stored;
  return open(stored.slice(SENSITIVE_VALUE_PREFIX.length), await loadKey(store ?? defaultStore(), false));
}

export async function writeSensitiveItem(store: SensitiveStore, key: string, value: string): Promise<void> {
  const sealed = await sealSensitiveValue(store, value);
  await runWithBrowserData(() => store.setItem(key, sealed));
}

type UnavailableHandler = (key: string, sealedValue: string) => void;

async function decodeItem(store: SensitiveStore, key: string, raw: string | null, onUnavailable?: UnavailableHandler): Promise<string | null> {
  if (raw == null) return null;
  if (!isSensitiveEnvelope(raw)) {
    try {
      await writeSensitiveItem(store, key, raw);
    } catch (error) {
      console.warn('Bolo could not encrypt saved history.', error);
    }
    return raw;
  }
  try {
    return await revealSensitiveValue(raw, store);
  } catch (error) {
    onUnavailable?.(key, raw);
    console.warn('Bolo could not read encrypted history.', error);
    return null;
  }
}

export async function readSensitiveItem(store: SensitiveStore, key: string): Promise<string | null> {
  return decodeItem(store, key, await store.getItem(key));
}

async function readManySensitive(store: SensitiveStore, keys: readonly string[], onUnavailable?: UnavailableHandler): Promise<[string, string | null][]> {
  const pairs = store.multiGet
    ? await store.multiGet(keys)
    : await Promise.all(keys.map(async (key) => [key, await store.getItem(key)] as [string, string | null]));
  const decoded: [string, string | null][] = [];
  for (const [key, value] of pairs) {
    decoded.push([key, await decodeItem(store, key, value, onUnavailable)]);
  }
  return decoded;
}

/** Retain the storage interface, but tell readers which nulls need a retry. */
export function wrapSensitiveStorage<T extends SensitiveStore>(
  store: T,
  onUnavailable?: UnavailableHandler,
  allowDuringDeletion = false,
): T {
  return {
    ...store,
    async getItem(key: string) {
      return withKeys([key], async () => decodeItem(store, key, await store.getItem(key), onUnavailable));
    },
    async setItem(key: string, value: string) {
      await withKeys([key], () => writeSensitiveItem(store, key, value));
    },
    async removeItem(key: string) {
      await withKeys([key], () => runWithBrowserData(() => store.removeItem?.(key), allowDuringDeletion));
    },
    async multiRemove(keys: readonly string[]) {
      await withKeys(keys, () => runWithBrowserData(async () => {
        if (store.multiRemove) {
          await store.multiRemove(keys);
          return;
        }
        for (const key of keys) await store.removeItem?.(key);
      }, allowDuringDeletion));
    },
    async multiGet(keys: readonly string[]) {
      return withKeys(keys, () => readManySensitive(store, keys, onUnavailable));
    },
  } as T;
}
