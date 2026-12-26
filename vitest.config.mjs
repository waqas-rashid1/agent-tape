import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { include: ['test/**/*.vitest.mjs'], testTimeout: 20000, maxWorkers: 1 },
});
