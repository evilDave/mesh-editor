#!/usr/bin/env node
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { loadConfigFiles, handleFilesRequest } from '../server/files.js';

const DEFAULT_PORT = 5317;
const PORT_ATTEMPTS = 10;
const distDir = fileURLToPath(new URL('../dist/', import.meta.url));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

const usage = `Usage: mesh-editor [options] <printer.cfg | folder> [more.cfg | folder ...]

Visualise Klipper bed meshes stored in printer.cfg files.
A folder loads every .cfg file directly inside it, re-read on each browser reload.

Options:
  -p, --port <port>  Port to listen on (default ${DEFAULT_PORT}, increments if busy)
      --no-open      Do not open a browser
  -h, --help         Show this help`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: 'string', short: 'p' },
    'no-open': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (values.help) {
  console.log(usage);
  process.exit(0);
}

if (!existsSync(path.join(distDir, 'index.html'))) {
  console.error(`mesh-editor: built app not found in ${distDir}\nRun "npm run build" in the mesh-editor directory first.`);
  process.exit(1);
}

const cfgPaths = positionals.map((p) => path.resolve(p));
let initialFiles = [];
try {
  initialFiles = await loadConfigFiles(cfgPaths);
} catch (error) {
  console.error(`mesh-editor: ${error.message}`);
  process.exit(1);
}

async function serveStatic(urlPath, res) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }
  const relative = path.normalize(decoded).replace(/^([/\\])+/, '');
  let filePath = path.join(distDir, relative);
  if (!filePath.startsWith(distDir) || !existsSync(filePath) || relative === '') {
    filePath = path.join(distDir, 'index.html');
  }
  try {
    const body = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(filePath)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
}

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  if (pathname === '/api/files') {
    handleFilesRequest(cfgPaths, res);
    return;
  }
  serveStatic(pathname, res).catch((error) => {
    console.error(`mesh-editor: ${error.message}`);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});

function openBrowser(url) {
  const [command, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

function listen(port, attemptsLeft) {
  server.once('error', (error) => {
    if (error.code === 'EADDRINUSE' && attemptsLeft > 1 && !values.port) {
      listen(port + 1, attemptsLeft - 1);
      return;
    }
    console.error(`mesh-editor: ${error.message}`);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    const url = `http://localhost:${port}/`;
    console.log(`mesh-editor running at ${url}`);
    initialFiles.forEach((file) => console.log(`  loaded ${file.path}`));
    console.log('Press Ctrl+C to stop.');
    if (!values['no-open']) openBrowser(url);
  });
}

listen(values.port ? Number(values.port) : DEFAULT_PORT, PORT_ATTEMPTS);
