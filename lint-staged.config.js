// lint-staged.config.js — проверки только по staged-файлам (быстро, BH35).
// Biome — единственный линтер/форматтер. Lockfile и минифицированные
// бандлы НЕ трогаем (biome --write по package-lock.json/*.min.js портит
// артефакты и шумит в диффе). YAML/Markdown — проверка синтаксиса/линт
// лёгкими средствами без новых зависимостей.
module.exports = {
  '*.{js,cjs,mjs,ts,json,css,html}': (files) => {
    const own = files.filter((f) => !f.endsWith('package-lock.json') && !f.endsWith('.min.js'));
    return own.length ? [`biome check --write ${own.map((f) => JSON.stringify(f)).join(' ')}`] : [];
  },
  '*.{yml,yaml}': (files) =>
    files.map(
      (f) => `python3 -c "import yaml,sys; yaml.safe_load(open(sys.argv[1]))" ${JSON.stringify(f)}`,
    ),
};
