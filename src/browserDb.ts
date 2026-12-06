// The app's IndexedDB database, which holds what is too big for localStorage: the test print and the opened files
const DB_NAME = 'mesh-editor';
const DB_VERSION = 2;
export const PRINT_STORE = 'test-print';
export const FILE_STORE = 'files';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PRINT_STORE)) db.createObjectStore(PRINT_STORE);
      if (!db.objectStoreNames.contains(FILE_STORE)) db.createObjectStore(FILE_STORE, { autoIncrement: true });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('could not open browser storage'));
  });
}

/** Runs `action` in one transaction; the function it returns gives the result once the transaction completes */
export async function transact<T>(
  storeName: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => () => T,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const result = action(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(result());
      transaction.onerror = () => reject(transaction.error ?? new Error('browser storage failed'));
      transaction.onabort = () => reject(transaction.error ?? new Error('browser storage failed'));
    });
  } finally {
    db.close();
  }
}

/** A transaction of one request, resolving to its result */
export function run<T>(
  storeName: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return transact(storeName, mode, (store) => {
    const request = action(store);
    return () => request.result;
  });
}
