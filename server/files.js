import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

export async function loadConfigFiles(paths) {
  return Promise.all(
    paths.map(async (filePath) => {
      const fullPath = path.resolve(filePath);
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
