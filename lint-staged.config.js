// lint-staged.config.js — проверки только по staged-файлам (быстро).
// Назначение: корень каждого репозитория.
// Biome — единственный линтер/форматтер (решение bug-tools:
// ESLint рядом с Biome не ставится — двойные правила и конфликты).
// Knip в хук НЕ ставится (медленный, только CI).
module.exports = {
  '*.{js,cjs,mjs,ts,json,html}': ['biome check --write'],
};
