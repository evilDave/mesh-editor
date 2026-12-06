import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { handleFilesRequest } from './server/files.js';

// Dev-server equivalent of the CLI loader; files and folders, e.g. MESH_EDITOR_CFG=samples (npm run dev leaves it unset)
function cliFilesPlugin(): Plugin {
  const paths = (process.env.MESH_EDITOR_CFG ?? '').split(path.delimiter).filter(Boolean);
  return {
    name: 'mesh-editor-cli-files',
    configureServer(server) {
      server.middlewares.use('/api/files', (_req, res) => {
        handleFilesRequest(paths, res);
      });
    },
  };
}

export default defineConfig({
  // Relative asset URLs, so the same build works at the CLI server's root and under GitHub Pages' /mesh-editor/
  base: './',
  plugins: [react(), cliFilesPlugin()],
  build: {
    // three.js dominates the bundle; served locally so size is not a concern
    chunkSizeWarningLimit: 1600,
  },
});
