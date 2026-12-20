import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        'src/ui/**',
        'src/main.tsx',
        'src/**/worker.ts',
        'src/storage/fsAccess.ts',
        'src/storage/idb.ts',
        'src/layout/elkClient.ts',
        'src/compiler/client.ts',
      ],
    },
  },
});
