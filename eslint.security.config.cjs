// eslint-plugin-security отдельным прогоном (п.70): проект на Biome,
// это не гейт до разбора находок. Запуск: npx eslint@9 -c eslint.security.config.cjs src/*.js
'use strict';
let security;
try {
  security = require('eslint-plugin-security');
} catch (_e) {
  security = null;
}
module.exports = security
  ? [
      {
        files: ['src/*.js'],
        plugins: { security: security },
        rules: Object.fromEntries(
          Object.keys(security.rules || {}).map((r) => ['security/' + r, 'warn']),
        ),
      },
    ]
  : [];
