const database = 'finapp-demo-crypto-v1';
// Persisted non-extractable Web Crypto handles through structured clone, never serialized key bytes.
async function operate(
  id: string,
  candidate?: CryptoKey,
  replace = false,
): Promise<CryptoKey | null> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(database, 1);
    let settled = false;
    const fail = () => {
      if (!settled) {
        settled = true;
        reject(Error('Demo key storage unavailable.'));
      }
    };
    opening.onupgradeneeded = () => opening.result.createObjectStore('keys');
    opening.onerror = fail;
    opening.onblocked = fail;
    opening.onsuccess = () => {
      const db = opening.result;
      if (settled) {
        db.close();
        return;
      }
      db.onversionchange = () => db.close();
      const tx = db.transaction('keys', candidate ? 'readwrite' : 'readonly');
      const store = tx.objectStore('keys');
      let result: CryptoKey | null = null;
      const read = store.get(id);
      read.onsuccess = () => {
        result = read.result ?? null;
        if (candidate && (!result || replace)) {
          store.put(candidate, id);
          result = candidate;
        }
      };
      tx.oncomplete = () => {
        db.close();
        if (!settled) {
          settled = true;
          resolve(result);
        }
      };
      tx.onabort = tx.onerror = () => {
        db.close();
        fail();
      };
    };
  });
}
export const readDemoKey = (id: string) => operate(id);
export const persistDemoKey = (id: string, key: CryptoKey, replace = false) =>
  operate(id, key, replace);
