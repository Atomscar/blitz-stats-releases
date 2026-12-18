#!/bin/sh
# check-version-source.sh — проверка единого источника версии (.exe-репо).
#
# Истина: version.json в корне репозитория (п.5). Скрипт сверяет:
#   1) version.json — semver X.Y.Z;
#   2) src/package.json "version" == version.json;
#   3) src/package-lock.json (version, packages[""].version) == version.json;
#   4) const APP_VERSION в src/main.js — литерал == version.json
#      либо app.getVersion() (тогда версия всегда из package.json — OK);
#   5) installer.nsi — версия ТОЛЬКО через makensis /DVERSION.
#
# Вынос CHANGELOG применён в 2.2.5 (п.99): список живёт в отдельном
# src/changelog.json, main.js грузит его лениво через loadChangelog().
# Поэтому СЕЙЧАС:
#   • version.json — истина для package.json/lock/APP_VERSION/nsi;
#   • CHANGELOG проверяется tools/check-version-sync.sh (он же — CI-гейт
#     в test.yml) уже по src/changelog.json, а не по main.js;
#   • этот скрипт сверяет первую запись src/changelog.json с version.json
#     (FAIL при рассинхроне; WARN — только если файла вдруг нет).
# Подъём версии — только через tools/bump-version.sh (он обновляет
# version.json + все места + вызывает оба скрипта проверки).
# Запуск: из корня репозитория  ./tools/check-version-source.sh
set -eu
cd "$(dirname "$0")/.."
FAIL=0
say_ok()  { printf 'OK: %s\n' "$1"; }
say_bad() { printf 'FAIL: %s\n' "$1"; FAIL=1; }
say_warn(){ printf 'WARN: %s\n' "$1"; }

[ -f version.json ] || { echo "FAIL: нет version.json в корне репозитория"; exit 2; }
VER="$(node -p "require('./version.json').version")"
case "$VER" in
  *.*.*) say_ok "version.json version=$VER" ;;
  *) say_bad "version.json version='$VER' — не semver X.Y.Z"; exit 1 ;;
esac

PKG_V="$(node -p "require('./src/package.json').version")"
[ "$PKG_V" = "$VER" ] && say_ok "src/package.json version=$PKG_V" || say_bad "src/package.json version=$PKG_V, а version.json — $VER"

if [ -f package.json ]; then
  ROOT_V="$(node -p "require('./package.json').version")"
  [ "$ROOT_V" = "$VER" ] && say_ok "package.json (корень, только инструменты) version=$ROOT_V" || say_bad "package.json (корень) version=$ROOT_V, а version.json — $VER (обновите через bump-version.sh)"
fi

if [ -f src/package-lock.json ]; then
  LOCK_V="$(node -p "require('./src/package-lock.json').version")"
  LOCK_ROOT_V="$(node -p "(require('./src/package-lock.json').packages||{})[''] ? require('./src/package-lock.json').packages[''].version : ''")"
  [ "$LOCK_V" = "$VER" ] && say_ok "src/package-lock.json version=$LOCK_V" || say_bad "src/package-lock.json version=$LOCK_V, а version.json — $VER"
  [ "$LOCK_ROOT_V" = "$VER" ] && say_ok "src/package-lock.json packages[''].version=$LOCK_ROOT_V" || say_bad "src/package-lock.json packages[''].version=$LOCK_ROOT_V, а version.json — $VER"
fi

if grep -Fq "const APP_VERSION = app.getVersion()" src/main.js; then
  say_ok "src/main.js: APP_VERSION читается из package.json (app.getVersion())"
elif grep -Fq "const APP_VERSION = '$VER'" src/main.js; then
  say_ok "src/main.js: APP_VERSION='$VER' (литерал, совпадает)"
else
  ACTUAL="$(grep -o "const APP_VERSION = '[^']*'" src/main.js | head -1 || true)"
  say_bad "src/main.js: APP_VERSION не равен '$VER' (найдено: ${ACTUAL:-не найдено})"
fi

if grep -Eq '!define VERSION "[0-9]+\.[0-9]+\.[0-9]+"' installer.nsi 2>/dev/null; then
  say_bad "installer.nsi: версия захардкожена (!define VERSION \"X.Y.Z\") — только через makensis /DVERSION"
else
  say_ok "installer.nsi: версия только через /DVERSION"
fi

if [ -f src/changelog.json ]; then
  CL_V="$(node -p "JSON.parse(require('node:fs').readFileSync('./src/changelog.json','utf8'))[0].version")"
  [ "$CL_V" = "$VER" ] && say_ok "src/changelog.json — первая запись $CL_V" || say_bad "src/changelog.json: первая запись $CL_V, а version.json — $VER"
else
  say_warn "src/changelog.json отсутствует: CHANGELOG пока живёт в src/main.js (п.99/294 — вынос из бандла не применён, патчи version-source требуют пересборки под живое дерево). Проверку CHANGELOG делает tools/check-version-sync.sh."
fi

exit "$FAIL"
