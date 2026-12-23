import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = (pkg: string) => fileURLToPath(new URL(`./packages/${pkg}/src/index.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@ofp/kit': src('kit'),
      '@ofp/sandbox': src('sandbox'),
      '@ofp/shared': src('shared'),
    },
  },
  test: {
    include: ['packages/**/*.test.ts', 'plugins/**/*.test.ts'],
    environment: 'node',
    // Some tests write whole files. A busy machine may take a while over them.
    testTimeout: 40000,
  },
});
