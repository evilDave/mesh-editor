import { useCallback, useEffect, useRef, useState } from 'react';
import { createLoadedFile, type LoadedFile } from '../lib/library';

interface ServedFile {
  name: string;
  path: string;
  lastModified: number;
  content: string;
}

async function readBrowserFiles(list: File[]): Promise<LoadedFile[]> {
  return Promise.all(
    list.map(async (file) =>
      createLoadedFile({ name: file.name, lastModified: file.lastModified, content: await file.text() }),
    ),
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
 * `onAdded` hears about each batch of new files, and `onError` about files that could not be read.
 */
export function useMeshFiles(onAdded: (loaded: LoadedFile[]) => void, onError: (message: string) => void) {
  const [files, setFiles] = useState<LoadedFile[]>([]);
  const listenersRef = useRef({ onAdded, onError });
  useEffect(() => {
    listenersRef.current = { onAdded, onError };
  });

  const addFiles = useCallback((loaded: LoadedFile[]) => {
    setFiles((previous) => [...previous, ...loaded]);
    listenersRef.current.onAdded(loaded);
  }, []);

  const openFiles = useCallback(
    (list: File[]) => {
      if (!list.length) return;
      readBrowserFiles(list)
        .then(addFiles)
        .catch((e: Error) => listenersRef.current.onError(`Could not read file: ${e.message}`));
    },
    [addFiles],
  );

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

  /** Removes the files and returns the ones left */
  const removeFiles = (fileIds: string[]) => {
    const remaining = files.filter((f) => !fileIds.includes(f.id));
    setFiles(remaining);
    return remaining;
  };

  return { files, openFiles, removeFiles };
}
