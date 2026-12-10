// commitlint.config.js — Conventional Commits.
// Назначение: корень каждого репозитория.
// ЗАЧЕМ: от формата коммитов зависит авто-релиз. НО: release-please
// для проекта ОТКЛОНЁН (см. README §1 и process-accuracy/docs/03):
// коммиты в репозиториях — свободные на русском, версия ведётся через
// version.json + bump-version.sh. Поэтому commitlint здесь —
// ADVISORY (предупреждение, а не блокер): правило настроено мягко,
// scope не обязателен, а хуки можно обойти --no-verify.
// Если через 3+ месяца коммиты станут conventional стабильно —
// тогда и только тогда пересмотреть release-please (условия —
// в process-accuracy/docs/03-semantic-release-decision.md).
module.exports = {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'type-enum': [
      1,
      'always',
      ['feat', 'fix', 'docs', 'style', 'refactor', 'test', 'chore', 'revert'],
    ],
    'subject-case': [0],
    'header-max-length': [1, 'always', 120],
  },
};
