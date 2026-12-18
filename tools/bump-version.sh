#!/bin/sh
# bump-version.sh — ЕДИНСТВЕННЫЙ способ поднять версию .exe.
#
# Одна команда обновляет версию ВО ВСЕХ местах сразу (план QA §5.4):
#   1) version.json + корневой package.json + src/package.json "version"
#   2) src/package-lock.json (version и packages[""].version — иначе
#      npm ci в CI падает с рассинхроном)
#   3) const APP_VERSION в src/main.js — ТОЛЬКО если это литерал
#      'X.Y.Z'; если применён патч app.getVersion(), версия уже берётся
#      из package.json и этот шаг пропускается
#   4) новая запись в начале CHANGELOG в src/changelog.json
#      (с 2.2.5, п.99 — main.js грузит его лениво через loadChangelog())
#   5) в конце — check-version-sync.sh и check-version-source.sh (те же тесты, что в CI).
#
# installer.nsi НЕ трогается: версия туда приходит только через
# makensis /DVERSION из тега (см. build-release.yml).
#
# Использование (из корня репозитория):
#   ./tools/bump-version.sh 2.2.5 "Исправлено: ..." "Новое: ..."
#   ./tools/bump-version.sh 2.2.5 --date 2026-12-11 "Исправлено: ..."
#
# НЕ поднимайте версию правками руками в 4 местах — рассинхрон ловится
# CI-тестом и гейтом релиза, но чинить его потом дольше, чем запустить
# этот скрипт. Скрипт отказывается работать при грязном git-дереве
# (см. --force).
set -eu
cd "$(dirname "$0")/.."

usage() {
  echo "usage: tools/bump-version.sh <новая-версия> [--date YYYY-MM-DD] [--force] [\"пункт Что нового\" ...]"
  echo "пример: tools/bump-version.sh 2.2.5 \"Исправлено: знак классности у E 75\""
  exit 2
}

NEW="${1:-}"; shift || true
[ -n "$NEW" ] || usage
case "$NEW" in
  [0-9]*.[0-9]*.[0-9]*) ;;
  *) echo "ERROR: версия '$NEW' — не semver X.Y.Z (например 2.2.5)"; exit 1 ;;
esac

DATE="$(date +%F)"
FORCE=0
ITEMS=""
while [ $# -gt 0 ]; do
  case "$1" in
    --date) DATE="$2"; shift 2 ;;
    --force) FORCE=1; shift ;;
    --) shift; break ;;
    *) ITEMS="$ITEMS
$1"; shift ;;
  esac
done
while [ $# -gt 0 ]; do ITEMS="$ITEMS
$1"; shift; done
case "$DATE" in
  ????-??-??) ;;
  *) echo "ERROR: дата '$DATE' — не YYYY-MM-DD"; exit 1 ;;
esac

if [ -z "$ITEMS" ]; then
  echo "ВНИМАНИЕ: пункты «Что нового» не заданы — будет вставлен TODO. Заполните его до коммита!"
  ITEMS="
TODO: заполнить список изменений до коммита"
fi

if [ "$FORCE" = 0 ] && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  if ! git diff --quiet || ! git diff --cached --quiet; then
    echo "ERROR: в репозитории есть незакоммиченные изменения. Сначала закоммитьте их,"
    echo "       либо запустите с --force (тогда bump смешается с вашими правками)."
    exit 1
  fi
fi

CUR="$(node -p "require('./src/package.json').version")"
[ -n "$CUR" ] || { echo "ERROR: нет src/package.json"; exit 1; }
[ "$NEW" != "$CUR" ] || { echo "ERROR: версия уже $NEW — нечего поднимать"; exit 1; }

node -e '
  const [a, b] = process.argv.slice(1).map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) { if (a[i] > b[i]) process.exit(0); console.error("ERROR: новая версия " + process.argv[1] + " не больше текущей " + process.argv[2]); process.exit(1); }
  }
  console.error("ERROR: версии равны"); process.exit(1);
' "$NEW" "$CUR"

# installer.nsi не должен содержать захардкоженный номер версии.
if grep -Eq 'BlitzStats-Setup-[0-9]+\.[0-9]+\.[0-9]+' installer.nsi 2>/dev/null; then
  echo "ERROR: installer.nsi содержит захардкоженный номер версии — уберите его, версия приходит только через /DVERSION"
  exit 1
fi

ITEMS_FILE="$(mktemp)"
printf '%s\n' "$ITEMS" | sed '/^$/d' > "$ITEMS_FILE"

node - "$NEW" "$DATE" "$ITEMS_FILE" <<'EOF'
const fs = require('node:fs');
const [,, ver, date, itemsFile] = process.argv;
const items = fs.readFileSync(itemsFile, 'utf8').split('\n').filter((s) => s.length > 0);
// Предпроверка до любых записей: bump не должен оставлять полуподнятую версию.
const clPathEarly = 'src/changelog.json';
if (!fs.existsSync(clPathEarly)) { console.error('ERROR: нет src/changelog.json — сначала примените вынос CHANGELOG (п.99)'); process.exit(1); }
const changelogEarly = JSON.parse(fs.readFileSync(clPathEarly, 'utf8'));
if (changelogEarly.some((v) => v.version === ver)) { console.error('ERROR: запись CHANGELOG ' + ver + ' уже есть в src/changelog.json'); process.exit(1); }
const mainEarly = fs.readFileSync('src/main.js', 'utf8');
if (!mainEarly.includes('const APP_VERSION = app.getVersion()') && !/const APP_VERSION = '[^']*'/.test(mainEarly)) {
  console.error('ERROR: в src/main.js не найден const APP_VERSION (ни литерал, ни app.getVersion())');
  process.exit(1);
}

// 1) Единый источник и копии версии в корне репозитория.
for (const rootPath of ['version.json', 'package.json']) {
  const rootJson = JSON.parse(fs.readFileSync(rootPath, 'utf8'));
  rootJson.version = ver;
  fs.writeFileSync(rootPath, JSON.stringify(rootJson, null, 2) + '\n');
  console.log(`OK: ${rootPath} version=${ver}`);
}

// 2) src/package.json
const pkgPath = 'src/package.json';
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.version = ver;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
console.log(`OK: src/package.json version=${ver}`);

// 3) src/package-lock.json (иначе npm ci упадёт с рассинхроном)
const lockPath = 'src/package-lock.json';
if (fs.existsSync(lockPath)) {
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  lock.version = ver;
  if (lock.packages && lock.packages['']) lock.packages[''].version = ver;
  fs.writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n');
  console.log(`OK: src/package-lock.json version=${ver}`);
} else {
  console.log('ВНИМАНИЕ: нет src/package-lock.json — npm ci в CI упадёт, восстановите lock');
}

// 4) APP_VERSION в main.js (только литерал; app.getVersion() не трогаем).
//    main.js пишется СРАЗУ здесь — раньше его сохранял шаг 4, но с 2.2.5
//    (п.99) шаг 4 пишет уже не main.js, а src/changelog.json.
let main = fs.readFileSync('src/main.js', 'utf8');
if (main.includes('const APP_VERSION = app.getVersion()')) {
  console.log('OK: src/main.js — APP_VERSION уже читается из package.json (app.getVersion()), литерал не трогаем');
} else if (/const APP_VERSION = '[^']*'/.test(main)) {
  main = main.replace(/const APP_VERSION = '[^']*'/, `const APP_VERSION = '${ver}'`);
  console.log(`OK: src/main.js — APP_VERSION='${ver}'`);
} else {
  console.error('ERROR: в src/main.js не найден const APP_VERSION (ни литерал, ни app.getVersion())');
  process.exit(1);
}
fs.writeFileSync('src/main.js', main);

// 5) CHANGELOG в src/changelog.json (с 2.2.5, п.99): новая запись первой.
//    main.js её подхватит лениво через loadChangelog().
const clPath = 'src/changelog.json';
if (!fs.existsSync(clPath)) { console.error('ERROR: нет src/changelog.json — сначала примените вынос CHANGELOG (п.99)'); process.exit(1); }
const changelog = JSON.parse(fs.readFileSync(clPath, 'utf8'));
if (changelog.some((v) => v.version === ver)) { console.error('ERROR: запись CHANGELOG ' + ver + ' уже есть в src/changelog.json'); process.exit(1); }
changelog.unshift({ version: ver, date, items });
fs.writeFileSync(clPath, JSON.stringify(changelog, null, 2) + '\n');
console.log(`OK: src/changelog.json — запись ${ver} добавлена (${items.length} п.)`);
EOF
rm -f "$ITEMS_FILE"

# 6) Те же тесты единства версии, что в CI.
./tools/check-version-sync.sh
./tools/check-version-source.sh

echo ""
echo "Готово: версия $CUR -> $NEW"
echo "Дальше:"
echo "  git add -A && git commit -m \"exe $NEW: <кратко>\" && git push"
echo "  git tag v$NEW && git push origin v$NEW   # запустит build-release.yml"
echo "  (релиз выйдет ТОЛЬКО после зелёного test.yml на этом коммите — см. gate в build-release.yml)"
