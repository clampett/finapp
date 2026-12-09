import { readDemoKey, persistDemoKey } from './demo-key-store';
export const DEMO_BUDGET_ENC_PREFIX = 'enc:v1:';

export const toB64 = (bytes: Uint8Array): string => {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
};

export const fromB64 = (b64: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(b64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

export class DemoBudgetStorageError extends Error {
  readonly reason: 'missing-key' | 'unreadable' | 'unavailable';
  constructor(reason: 'missing-key' | 'unreadable' | 'unavailable') {
    super(
      reason === 'missing-key'
        ? 'The saved demo budget could not be unlocked. Its recovery key is missing from this browser.'
        : reason === 'unavailable'
          ? 'Browser storage could not keep the demo budget recovery key. Your saved records have not been replaced.'
          : 'The saved demo budget could not be read. Your saved records have not been replaced.',
    );
    this.name = 'DemoBudgetStorageError';
    this.reason = reason;
  }
}

function parseBudget<T>(raw: string): T {
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
  for (const field of ['transactions', 'recurring']) {
    if (field in parsed && !Array.isArray(parsed[field])) throw new Error();
  }
  return parsed as T;
}

function readSecret(storageKey: string, session: boolean): string | null {
  try {
    return (session ? sessionStorage : localStorage).getItem(storageKey + ':k') || null;
  } catch {
    return null;
  }
}

function removeLegacySecrets(storageKey: string) {
  try {
    localStorage.removeItem(storageKey + ':k');
  } catch {}
  try {
    sessionStorage.removeItem(storageKey + ':k');
  } catch {}
}
async function storedKey(storageKey: string) {
  try {
    return await readDemoKey(storageKey);
  } catch {
    throw new DemoBudgetStorageError('unavailable');
  }
}
async function keepKey(storageKey: string, key: CryptoKey, replace = false) {
  try {
    return (await persistDemoKey(storageKey, key, replace))!;
  } catch {
    throw new DemoBudgetStorageError('unavailable');
  }
}

// Preserved an orphaned demo copy before reopening sample data; refused account data, newer writes and surviving keys.
export async function archiveKeylessDemoBudget(storageKey: string, raw: string): Promise<string> {
  if (
    !/^finapp-budget-v1:demo:[1-9]\d*$/.test(storageKey) ||
    !raw.startsWith(DEMO_BUDGET_ENC_PREFIX) ||
    (await storedKey(storageKey)) ||
    readSecret(storageKey, false) ||
    readSecret(storageKey, true) ||
    localStorage.getItem(storageKey) !== raw
  )
    throw new DemoBudgetStorageError('unreadable');
  const archive = `${storageKey}:recovery:${crypto.randomUUID()}`;
  localStorage.setItem(archive, raw);
  if (localStorage.getItem(archive) !== raw || localStorage.getItem(storageKey) !== raw)
    throw new DemoBudgetStorageError('unavailable');
  localStorage.removeItem(storageKey);
  return archive;
}

export const deriveDemoCryptoKey = async (
  storageKey: string,
  secret: string,
): Promise<CryptoKey> => {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: enc.encode(storageKey),
      iterations: 100000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
};

export const encryptForDemoStorage = async (
  storageKey: string,
  payload: unknown,
): Promise<string> => {
  const encrypt = async () => {
    let key = await storedKey(storageKey);
    if (!key) {
      const raw = localStorage.getItem(storageKey);
      // Migrated authenticated legacy records before any new write; never substituted a key for existing ciphertext.
      if (raw?.startsWith(DEMO_BUDGET_ENC_PREFIX)) {
        await decryptFromDemoStorage(storageKey, raw);
        key = await storedKey(storageKey);
      } else {
        key = await keepKey(
          storageKey,
          await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
            'encrypt',
            'decrypt',
          ]),
        );
      }
    }
    if (!key) throw new DemoBudgetStorageError('missing-key');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new TextEncoder().encode(JSON.stringify(payload));
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
    removeLegacySecrets(storageKey);
    return `${DEMO_BUDGET_ENC_PREFIX}${toB64(iv)}:${toB64(new Uint8Array(cipher))}`;
  };
  // Serialized first-key creation across tabs where Web Locks were supported.
  return typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request('finapp-demo-budget-key:' + storageKey, encrypt)
    : encrypt();
};

export const decryptFromDemoStorage = async <T>(
  storageKey: string,
  raw: string | null,
): Promise<T | null> => {
  if (!raw) return null;
  if (!raw.startsWith(DEMO_BUDGET_ENC_PREFIX)) {
    try {
      return parseBudget<T>(raw);
    } catch {
      throw new DemoBudgetStorageError('unreadable');
    }
  }
  const resident = await storedKey(storageKey);
  const candidates: CryptoKey[] = resident ? [resident] : [];
  // Read legacy strings only for migration; never wrote them back to either Web Storage store.
  for (const value of new Set([readSecret(storageKey, false), readSecret(storageKey, true)])) {
    if (value) candidates.push(await deriveDemoCryptoKey(storageKey, value));
  }
  if (!candidates.length) throw new DemoBudgetStorageError('missing-key');
  const [ivB64, dataB64, extra] = raw.slice(DEMO_BUDGET_ENC_PREFIX.length).split(':');
  if (!ivB64 || !dataB64 || extra !== undefined) throw new DemoBudgetStorageError('unreadable');
  for (const key of candidates) {
    let parsed: T;
    try {
      const iv = fromB64(ivB64);
      if (iv.length !== 12) throw new Error();
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, fromB64(dataB64));
      parsed = parseBudget<T>(new TextDecoder().decode(plain));
    } catch {
      continue;
    }
    // Removed legacy strings only after the proven non-extractable handle was committed successfully.
    if (key !== resident) await keepKey(storageKey, key, true);
    removeLegacySecrets(storageKey);
    return parsed;
  }
  throw new DemoBudgetStorageError('unreadable');
};
