import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const CONFIG_EXTENSION = '.cfg';

// Folders expand to the config files directly inside them, so new files show up on the next reload
export async function expandConfigPaths(paths) {
  const lists = await Promise.all(
    paths.map(async (entryPath) => {
      const fullPath = path.resolve(entryPath);
      if (!(await stat(fullPath)).isDirectory()) return [fullPath];
      const entries = await readdir(fullPath, { withFileTypes: true });
      return entries
        .filter(
          (entry) =>
            entry.isFile() &&
            !entry.name.startsWith('.') &&
            path.extname(entry.name).toLowerCase() === CONFIG_EXTENSION,
        )
        .map((entry) => path.join(fullPath, entry.name))
        .sort();
    }),
  );
  return [...new Set(lists.flat())];
}

export async function loadConfigFiles(paths) {
  const filePaths = await expandConfigPaths(paths);
  return Promise.all(
    filePaths.map(async (fullPath) => {
      const [content, info] = await Promise.all([readFile(fullPath, 'utf8'), stat(fullPath)]);
      return { name: path.basename(fullPath), path: fullPath, lastModified: info.mtimeMs, content };
    }),
  );
}

// Re-reads on every request so a browser reload picks up changes made on disk
export async function handleFilesRequest(paths, res) {
  try {
    const files = await loadConfigFiles(paths);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ files }));
  } catch (error) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: String(error?.message ?? error) }));
  }
}
