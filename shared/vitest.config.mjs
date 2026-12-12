import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    // Порог по плану §1.1: минимум 80% покрытия shared/.
    // Критичные модули (mastery, periods, session) — 100%: проверяется
    // отдельно скриптом scripts/check-critical-coverage.mjs по
    // coverage/coverage-final.json (функции, а не файл целиком).
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['blitz-core.js'],
      exclude: ['shared/**/*.test.js'],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
});
