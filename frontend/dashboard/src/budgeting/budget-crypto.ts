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

function keepSecret(storageKey: string, secret: string): boolean {
  let persisted = false;
  try {
    localStorage.setItem(storageKey + ':k', secret);
    persisted = localStorage.getItem(storageKey + ':k') === secret;
  } catch {}
  try {
    sessionStorage.setItem(storageKey + ':k', secret);
  } catch {}
  return persisted;
}

// Preserved an orphaned demo copy before reopening sample data; refused account data, newer writes and surviving keys.
export function archiveKeylessDemoBudget(storageKey: string, raw: string): string {
  if (
    !/^finapp-budget-v1:demo:[1-9]\d*$/.test(storageKey) ||
    !raw.startsWith(DEMO_BUDGET_ENC_PREFIX) ||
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

export const getDemoStorageSecret = (storageKey: string): string => {
  const existing = readSecret(storageKey, false) || readSecret(storageKey, true);
  if (existing) {
    if (!keepSecret(storageKey, existing)) throw new DemoBudgetStorageError('unavailable');
    return existing;
  }
  // Refused to generate a replacement key for records whose original key had been lost.
  const raw = localStorage.getItem(storageKey);
  if (raw?.startsWith('enc:')) throw new DemoBudgetStorageError('missing-key');
  const generated = `${storageKey}:${crypto.randomUUID()}`;
  if (!keepSecret(storageKey, generated)) throw new DemoBudgetStorageError('unavailable');
  return generated;
};

export const deriveDemoCryptoKey = async (
  storageKey: string,
  secret = getDemoStorageSecret(storageKey),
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
    const key = await deriveDemoCryptoKey(storageKey);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new TextEncoder().encode(JSON.stringify(payload));
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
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
  // Tried independent stores before changing either: a stale local key must not erase a valid tab key.
  const candidates = [
    ...new Set([readSecret(storageKey, false), readSecret(storageKey, true)]),
  ].filter((secret): secret is string => Boolean(secret));
  if (!candidates.length) throw new DemoBudgetStorageError('missing-key');
  const body = raw.slice(DEMO_BUDGET_ENC_PREFIX.length);
  const [ivB64, dataB64, extra] = body.split(':');
  if (!ivB64 || !dataB64 || extra !== undefined) throw new DemoBudgetStorageError('unreadable');
  for (const secret of candidates) {
    try {
      const key = await deriveDemoCryptoKey(storageKey, secret);
      const iv = fromB64(ivB64);
      if (iv.length !== 12) throw new Error();
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, fromB64(dataB64));
      const parsed = parseBudget<T>(new TextDecoder().decode(plain));
      // Restored the proven key for future tabs only after authenticated decryption succeeded.
      keepSecret(storageKey, secret);
      return parsed;
    } catch {}
  }
  throw new DemoBudgetStorageError('unreadable');
};
