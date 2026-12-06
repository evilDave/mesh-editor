import { FILE_STORE, run, transact } from './browserDb';

/** A config file the user opened, kept so it is opened again after a reload */
export interface StoredFile {
  name: string;
  lastModified: number;
  content: string;
}

export interface KeptFile {
  key: number;
  /** False when an identical file (same name and content) was already kept, whose key this is */
  added: boolean;
}

/** Keeps the file unless an identical one is already kept. Null when storage is full or unavailable. */
export async function keepFile(file: StoredFile): Promise<KeptFile | null> {
  try {
    return await transact(FILE_STORE, 'readwrite', (store) => {
      let kept: KeptFile | null = null;
      const cursorRequest = store.openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) {
          const addRequest = store.add(file);
          addRequest.onsuccess = () => (kept = { key: addRequest.result as number, added: true });
          return;
        }
        const stored = cursor.value as StoredFile;
        if (stored.name === file.name && stored.content === file.content) {
          kept = { key: cursor.primaryKey as number, added: false };
          return;
        }
        cursor.continue();
      };
      return () => kept;
    });
  } catch {
    return null;
  }
}

/** The kept files in the order they were first opened */
export async function loadFiles(): Promise<{ key: number; file: StoredFile }[]> {
  try {
    return await transact(FILE_STORE, 'readonly', (store) => {
      const files: { key: number; file: StoredFile }[] = [];
      const cursorRequest = store.openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return;
        const stored = cursor.value as Partial<StoredFile>;
        if (typeof stored.name === 'string' && typeof stored.content === 'string') {
          files.push({
            key: cursor.primaryKey as number,
            file: { name: stored.name, lastModified: stored.lastModified ?? 0, content: stored.content },
          });
        }
        cursor.continue();
      };
      return () => files;
    });
  } catch {
    return [];
  }
}

export async function forgetFile(key: number): Promise<void> {
  try {
    await run(FILE_STORE, 'readwrite', (store) => store.delete(key));
  } catch {
    // Nothing to do: it comes back on the next reload, where the user can remove it again
  }
}
