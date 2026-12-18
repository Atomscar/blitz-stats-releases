// playwright.electron230.config.cjs — ПE2E230 (2.3.0): конфиг smoke
// упакованного .exe через spawn + CDP connectOverCDP (фаза 46:
// fuse EnableNodeCliInspectArguments=false ломает инспекторный
// запуск Playwright), свежий профиль.
// Playwright НЕ в devDependencies (платное/лишнее не тащим без решения
// владельца): конфиг — обычный объект без require('@playwright/test'),
// раннер tools/pe2e230-electron-smoke.cjs честно skip'ается, если
// Playwright/.exe/Windows нет. Seed фиксирован: падение воспроизводимо.
'use strict';
const path = require('node:path');

module.exports = {
  seed: Number(process.env.BLITZ_E2E_SEED || 20261212),
  // Упакованный артефакт: BLITZ_EXE перекрывает поиск в ../dist.
  executablePath: process.env.BLITZ_EXE || null,
  distDir: path.join(__dirname, '..', '..', 'dist'),
  exeName: 'Blitz Stats.exe',
  timeoutMs: 60000,
  // Свежий профиль на каждый запуск; пробелы+кириллица в пути — намеренно
  // (класс ППАК230: Program Files / «C:\Пользователи\...» не должны ломать).
  freshProfile: true,
  profileDirName: 'Blitz Stats профиль e2e',
  // Фаза 45 фронт A (#32): Windows CI без реального GPU — Chromium
  // GPU/software-rasterizer путь мог вешать первый запуск до
  // launch/firstWindow timeout 60с; --no-first-run убирает
  // first-run ветки Chromium. Аргументы только для аудита/smoke,
  // покупательский запуск приложения не меняется.
  launchArgs: ['--disable-gpu', '--disable-software-rasterizer', '--no-first-run'],
  env: { BLITZ_E2E: '1' },
  // Что smoke обязан увидеть в главном окне упакованного приложения.
  expect: {
    preloadGlobal: 'blitz',
    minPreloadKeys: 100,
    forbiddenConsole: ['Cannot find module', 'ERR_FILE_NOT_FOUND'],
  },
  screenshotPath: process.env.BLITZ_E2E_SCREENSHOT || null,
  keepProfile: process.env.BLITZ_E2E_KEEP_PROFILE === '1',
  // BLITZ_E2E_STRICT=1 в Windows-CI: skip превращается в FAIL (exit 2),
  // чтобы зелёный CI не маскировал отсутствующий smoke.
  strict: process.env.BLITZ_E2E_STRICT === '1',
};
