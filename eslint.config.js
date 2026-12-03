import js from '@eslint/js';
import eslintReact from '@eslint-react/eslint-plugin';
import vitest from '@vitest/eslint-plugin';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// typescript-eslint needs the TypeScript 6 API, so "typescript" in package.json is an alias for
// @typescript/typescript6. The tsc binary used by `npm run typecheck` comes from @typescript/native (TypeScript 7).

export default defineConfig([
  globalIgnores(['dist', 'node_modules']),

  js.configs.recommended,
  tseslint.configs.recommended,

  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    extends: [eslintReact.configs['recommended-typescript'], reactHooks.configs.flat['recommended-latest']],
    rules: {
      // eslint-plugin-react-hooks (the React team's plugin) owns these; @eslint-react has its own copies.
      '@eslint-react/error-boundaries': 'off',
      '@eslint-react/exhaustive-deps': 'off',
      '@eslint-react/purity': 'off',
      '@eslint-react/rules-of-hooks': 'off',
      '@eslint-react/set-state-in-effect': 'off',
      '@eslint-react/set-state-in-render': 'off',
      '@eslint-react/static-components': 'off',
      '@eslint-react/unsupported-syntax': 'off',
      '@eslint-react/use-memo': 'off',
      // useDisposable takes a dependency list like useMemo, so check its callers' lists too
      'react-hooks/exhaustive-deps': ['warn', { additionalHooks: '^useDisposable$' }],
      // Browser dialogs block the page and can't be styled: use useDialogs from components/Dialog.tsx
      'no-alert': 'error',
    },
  },

  {
    files: ['src/**/*.test.{ts,tsx}'],
    extends: [vitest.configs.recommended],
  },

  {
    files: ['bin/**/*.js', 'server/**/*.js', 'vite.config.ts', 'eslint.config.js'],
    languageOptions: { globals: globals.node },
  },

  // Last, so it switches off every rule that would fight Prettier's formatting.
  prettier,
]);
