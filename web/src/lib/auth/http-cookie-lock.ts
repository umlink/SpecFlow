export class CookieLockUnavailableError extends Error {}

const databaseName = 'krflow-auth-cookie-lock-v1';
const storeName = 'cookie';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let failed = false;
    const fail = () => {
      failed = true;
      reject(new CookieLockUnavailableError('Browser cookie coordination is unavailable.'));
    };
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(databaseName, 1);
    } catch {
      fail();
      return;
    }
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = fail;
    request.onblocked = fail;
    request.onsuccess = () => {
      if (failed) request.result.close();
      else resolve(request.result);
    };
  });
}

/** HTTP has no Web Locks. Overlapping IndexedDB write transactions serialize across tabs. */
export async function withHttpCookieLock<T>(action: () => Promise<T>): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      let transaction: IDBTransaction;
      try {
        transaction = database.transaction(storeName, 'readwrite');
      } catch {
        reject(new CookieLockUnavailableError('Browser cookie coordination is unavailable.'));
        return;
      }
      const store = transaction.objectStore(storeName);
      let outcome: { ok: true; value: T } | { ok: false; error: unknown } | null = null;
      const unavailable = () =>
        reject(new CookieLockUnavailableError('Browser cookie coordination was interrupted.'));
      transaction.onabort = unavailable;
      transaction.onerror = unavailable;
      transaction.oncomplete = () => {
        if (!outcome) unavailable();
        else if (outcome.ok) resolve(outcome.value);
        else
          reject(
            outcome.error instanceof Error
              ? outcome.error
              : new Error('Authentication operation failed.', { cause: outcome.error }),
          );
      };
      // Queue a read from every success event until the HTTP operation settles. This keeps
      // the exclusive transaction active across fetch awaits without storing credentials.
      const keepAlive = () => {
        if (outcome) return;
        const request = store.get(0);
        request.onsuccess = keepAlive;
      };
      const acquired = store.get(0);
      acquired.onsuccess = () => {
        void Promise.resolve()
          .then(action)
          .then(
            (value) => {
              outcome = { ok: true, value };
            },
            (error: unknown) => {
              outcome = { ok: false, error };
            },
          );
        keepAlive();
      };
    });
  } finally {
    database.close();
  }
}
