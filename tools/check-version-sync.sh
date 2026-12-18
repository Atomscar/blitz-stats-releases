#!/bin/sh
# check-version-sync.sh — CI-тест единства версии в .exe-репозитории.
#
# Проверяет, что версия задана В ОДНОМ месте и везде совпадает
# (план QA §5.4; урок 2.1.10.21/22 с сайта — версия в коде и в HTML
# расходились, здесь тот же класс ошибки):
#   1) src/package.json "version"
#   2) src/main.js: APP_VERSION — либо литерал 'X.Y.Z' (должен совпадать),
#      либо app.getVersion() (тогда версия всегда из package.json — OK);
#   3) первая (самая свежая) запись CHANGELOG в src/changelog.json
#      (с 2.2.5, п.99 — ленивая загрузка; встроенный массив в main.js
#      остался только как fallback для старых деревьев);
#   4) src/package-lock.json: верхнеуровневая version и packages[""].version
#      (npm ci падает при рассинхроне с package.json, поэтому проверяем здесь,
#      а не в CI);
#   5) installer.nsi: версия ТОЛЬКО через makensis /DVERSION, без
#      захардкоженного номера (иначе установщик врёт о версии).
#
# Запуск: из корня репозитория  ./tools/check-version-sync.sh
# В CI вызывается из test.yml (job version-sync) на каждый push и PR.
# Код возврата 0 — всё совпадает, 1 — рассинхрон (с перечислением).
set -eu
cd "$(dirname "$0")/.."

FAIL=0
say_ok()  { printf 'OK: %s\n' "$1"; }
say_bad() { printf 'FAIL: %s\n' "$1"; FAIL=1; }

[ -f src/package.json ] || { echo "FAIL: нет src/package.json (запустите из корня репозитория)"; exit 2; }

PKG_V="$(node -p "require('./src/package.json').version")"
case "$PKG_V" in
  *.*.*) say_ok "src/package.json version=$PKG_V" ;;
  *) say_bad "src/package.json version='$PKG_V' — не semver X.Y.Z"; exit 1 ;;
esac

# 2) APP_VERSION в main.js
if grep -Fq "const APP_VERSION = app.getVersion()" src/main.js; then
  say_ok "src/main.js: APP_VERSION читается из package.json (app.getVersion())"
elif grep -Fq "const APP_VERSION = '$PKG_V'" src/main.js; then
  say_ok "src/main.js: APP_VERSION='$PKG_V' (литерал, совпадает)"
else
  ACTUAL="$(grep -o "const APP_VERSION = '[^']*'" src/main.js | head -1 || true)"
  say_bad "src/main.js: APP_VERSION не равен '$PKG_V' (найдено: ${ACTUAL:-не найдено}). Поправьте литерал или примените src/main.js.patch (app.getVersion())."
fi

# 3) Первая запись CHANGELOG — с 2.2.5 (п.99) в src/changelog.json
#    (ленивая загрузка из main.js); старый встроенный массив в main.js
#    — только fallback, если json ещё не создан.
if [ -f src/changelog.json ]; then
  CL_V="$(node -p "JSON.parse(require('node:fs').readFileSync('./src/changelog.json','utf8'))[0].version")"
  CL_WHERE="src/changelog.json"
else
  CL_V="$(awk '/^const CHANGELOG = \[/{f=1} f && /version: .[0-9]+\.[0-9]+\.[0-9]+./{print; exit}' src/main.js | grep -o "[0-9][0-9.]*" | head -1 || true)"
  CL_WHERE="src/main.js (встроенный, устарело — см. п.99)"
fi
if [ -z "$CL_V" ]; then
  say_bad "CHANGELOG: ни в src/changelog.json, ни в src/main.js нет ни одной записи version: 'X.Y.Z'"
elif [ "$CL_V" = "$PKG_V" ]; then
  say_ok "$CL_WHERE: первая запись CHANGELOG — $CL_V (совпадает)"
else
  say_bad "$CL_WHERE: первая запись CHANGELOG — $CL_V, а package.json — $PKG_V. «Что нового» покажет старую версию: добавьте запись через tools/bump-version.sh."
fi

# 3a) «Что нового» не должно быть TODO/пустым: иначе bump без пунктов
# проходил все гейты и пользователь видел заглушку.
if [ -f src/changelog.json ]; then
  if node -e "const c=JSON.parse(require('node:fs').readFileSync('./src/changelog.json','utf8'))[0]; process.exit(c && Array.isArray(c.items) && c.items.length && c.items.every((x)=>String(x).trim() && !/^TODO\b/i.test(String(x).trim())) ? 0 : 1)"; then
    say_ok "src/changelog.json: пункты «Что нового» заполнены"
  else
    say_bad "src/changelog.json: пункты «Что нового» пустые или содержат TODO"
  fi
fi

# 4) package-lock.json
if [ -f src/package-lock.json ]; then
  LOCK_V="$(node -p "require('./src/package-lock.json').version")"
  LOCK_ROOT_V="$(node -p "(require('./src/package-lock.json').packages||{})[''] ? require('./src/package-lock.json').packages[''].version : ''")"
  if [ "$LOCK_V" = "$PKG_V" ]; then say_ok "src/package-lock.json version=$LOCK_V"; else say_bad "src/package-lock.json version=$LOCK_V, а package.json — $PKG_V (обновите lock: npm install --package-lock-only в src/)"; fi
  if [ "$LOCK_ROOT_V" != "$PKG_V" ]; then say_bad "src/package-lock.json packages[''].version=$LOCK_ROOT_V, а package.json — $PKG_V"; fi
else
  say_bad "нет src/package-lock.json — npm ci в CI упадёт"
fi

# 5) installer.nsi — без захардкоженной версии
if grep -Fq '!ifndef VERSION' installer.nsi 2>/dev/null; then
  say_ok "installer.nsi принимает версию через makensis /DVERSION"
else
  say_bad "installer.nsi: нет блока !ifndef VERSION — версия не приходит из /DVERSION"
fi
if grep -Eq 'BlitzStats-Setup-[0-9]+\.[0-9]+\.[0-9]+' installer.nsi 2>/dev/null; then
  say_bad "installer.nsi содержит захардкоженный номер версии в имени файла"
else
  say_ok "installer.nsi: захардкоженного номера версии нет"
fi

if [ "$FAIL" = 1 ]; then
  echo "ИТОГО: версия НЕ в одном месте — поднимите её только через tools/bump-version.sh"
  exit 1
fi
echo "ИТОГО: версия $PKG_V — везде одна и та же."
