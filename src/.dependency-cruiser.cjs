// .dependency-cruiser.cjs — ПСК1 (2.3.0): границы модулей exe.
// Правила severity=error только там, где нарушение = архитектурный
// дефект (цикл, renderer тянет main, поставляемый код тянет tools).
// Запуск в CI: npx dependency-cruiser@18.9.1 --config .dependency-cruiser.cjs
//   --output-type err-long --exclude 'node_modules|\.min\.js$|tools/.*\.test\.cjs$' .
// Локально тот же npx (бесплатно, в зависимости не добавляем —
// lockfile релизного дерева не трогаем ради гейта).
'use strict';
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Циклические require ломают порядок инициализации main-процесса.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'renderer-not-main',
      severity: 'error',
      comment: 'Renderer не импортирует main-модули напрямую — только IPC/preload.',
      from: { path: '^renderer/' },
      to: { path: '^(main|preload)\\.js$' },
    },
    {
      name: 'shipped-not-tools',
      severity: 'error',
      comment: 'Поставляемый код не зависит от tools/ (tools не в build.files).',
      from: { pathNot: '^tools/' },
      to: { path: '^tools/' },
    },
    {
      name: 'no-orphans-shipped',
      severity: 'warn',
      comment: 'Мёртвый поставляемый модуль — кандидат на удаление (warn: входные точки Electron).',
      from: { orphan: true, pathNot: '^(main|preload)\\.js$|^renderer/|^tools/' },
      to: {},
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: 'node_modules|\\.stryker-tmp/|\\.min\\.js$|assets/' },
    moduleSystems: ['cjs'],
    enhancedResolveOptions: { extensions: ['.js', '.cjs', '.json'] },
    reporterOptions: { text: { highlightFocused: true } },
  },
};
