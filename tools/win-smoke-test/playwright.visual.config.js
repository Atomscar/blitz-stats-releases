// Отдельный конфиг визуальной регрессии (п.20): baseline по платформам,
// обновление снимков — только явным --update-snapshots на Windows.
'use strict';
const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({
  testDir: '.',
  testMatch: 'visual.spec.js',
  timeout: 120000,
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  snapshotPathTemplate: '{testDir}/visual-snapshots/{arg}-{platform}{ext}',
  expect: { toHaveScreenshot: { animations: 'disabled', maxDiffPixelRatio: 0.01 } },
});
