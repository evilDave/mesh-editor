import { useCallback, useEffect, useRef, useState } from 'react';
import { forgetFile, keepFile, loadFiles, type StoredFile } from '../fileStore';
import { createLoadedFile, type LoadedFile } from '../lib/library';

interface ServedFile {
  name: string;
  path: string;
  lastModified: number;
  content: string;
}

async function readBrowserFiles(list: File[]): Promise<StoredFile[]> {
  return Promise.all(
    list.map(async (file) => ({ name: file.name, lastModified: file.lastModified, content: await file.text() })),
  );
}

// Files dropped outside the meshes panel would otherwise be opened by the browser, losing the session
function useStrayDropGuard() {
  useEffect(() => {
    const refuse = (event: DragEvent) => {
      if (event.defaultPrevented || !Array.from(event.dataTransfer?.types ?? []).includes('Files')) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', refuse);
    window.addEventListener('drop', refuse);
    return () => {
      window.removeEventListener('dragover', refuse);
      window.removeEventListener('drop', refuse);
    };
  }, []);
}

/**
 * The printer config files whose meshes are listed: those the server offers, and those the user opens or drops.
 * Opened files are kept in browser storage, once each, and opened again on the next visit until they are removed.
 * `onAdded` hears about each batch of new files, and `onError` about files that could not be read.
 */
export function useMeshFiles(onAdded: (loaded: LoadedFile[]) => void, onError: (message: string) => void) {
  const [files, setFiles] = useState<LoadedFile[]>([]);
  // The storage key of each open file that is kept, by file id
  const keptRef = useRef(new Map<string, number>());
  const listenersRef = useRef({ onAdded, onError });
  useEffect(() => {
    listenersRef.current = { onAdded, onError };
  });

  const addFiles = useCallback((loaded: LoadedFile[]) => {
    setFiles((previous) => [...previous, ...loaded]);
    listenersRef.current.onAdded(loaded);
  }, []);

  const isOpen = (key: number) => [...keptRef.current.values()].includes(key);

  // A file already kept and open, opened again unchanged, is left as it is rather than listed twice
  const openFiles = useCallback(
    (list: File[]) => {
      if (!list.length) return;
      readBrowserFiles(list)
        .then(async (read) => {
          const kept = await Promise.all(read.map(keepFile));
          const added: LoadedFile[] = [];
          read.forEach((input, i) => {
            const key = kept[i]?.key;
            if (key !== undefined && isOpen(key)) return;
            const loaded = createLoadedFile(input);
            if (key !== undefined) keptRef.current.set(loaded.id, key);
            added.push(loaded);
          });
          if (added.length) addFiles(added);
          const notKept = read.filter((_, i) => !kept[i]).map((input) => input.name);
          if (notKept.length) {
            listenersRef.current.onError(
              `Could not keep ${notKept.join(', ')} in browser storage, so it will not be open after a reload.`,
            );
          }
        })
        .catch((e: Error) => listenersRef.current.onError(`Could not read file: ${e.message}`));
    },
    [addFiles],
  );

  // Files opened before storage answers stay, and are not listed again
  useEffect(() => {
    let current = true;
    void loadFiles().then((stored) => {
      if (!current) return;
      const restored = stored
        .filter(({ key }) => !isOpen(key))
        .map(({ key, file }) => {
          const loaded = createLoadedFile(file);
          keptRef.current.set(loaded.id, key);
          return loaded;
        });
      if (restored.length) addFiles(restored);
    });
    return () => {
      current = false;
    };
  }, [addFiles]);

  useStrayDropGuard();

  useEffect(() => {
    const controller = new AbortController();
    // Relative, so it resolves under a sub-path such as GitHub Pages; there it 404s and nothing is preloaded
    fetch('api/files', { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : { files: [] }))
      .then((body: { files?: ServedFile[] }) => {
        if (controller.signal.aborted || !body.files?.length) return;
        addFiles(body.files.map((file) => createLoadedFile(file)));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [addFiles]);

  /** Removes the files, and from browser storage, and returns the ones left */
  const removeFiles = (fileIds: string[]) => {
    for (const id of fileIds) {
      const key = keptRef.current.get(id);
      if (key === undefined) continue;
      keptRef.current.delete(id);
      void forgetFile(key);
    }
    const remaining = files.filter((f) => !fileIds.includes(f.id));
    setFiles(remaining);
    return remaining;
  };

  return { files, openFiles, removeFiles };
}
