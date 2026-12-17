// commitlint.config.js — Conventional Commits (ADVISORY, BH34).
// release-please для проекта ОТКЛОНЁН: коммиты свободные на русском,
// версия ведётся через version.json. Поэтому commitlint — предупреждение,
// а не блокер: ВСЕ правила уровня warning (1) или off (0), включая
// унаследованные от @commitlint/config-conventional type-empty и
// subject-empty (раньше они оставались ERROR вопреки "advisory").
// @commitlint/config-conventional — в devDependencies + package-lock,
// extends разрешается локально, без ad-hoc npx из реестра.
module.exports = {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'type-enum': [
      1,
      'always',
      [
        'feat',
        'fix',
        'docs',
        'style',
        'refactor',
        'perf',
        'test',
        'build',
        'ci',
        'chore',
        'revert',
      ],
    ],
    'type-empty': [0],
    'subject-empty': [0],
    'subject-case': [0],
    'header-max-length': [1, 'always', 120],
  },
};
