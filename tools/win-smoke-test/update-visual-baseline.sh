#!/bin/sh
# Обновление visual baseline (п.20). Запускать ТОЛЬКО на Windows
# (раннер или реальный ПК): linux-снимки не являются эталоном.
set -eu
cd "$(dirname "$0")"
npx playwright test visual.spec.js --config playwright.visual.config.js --update-snapshots
echo "Baseline обновлён: visual-snapshots/*-win32.png — проверьте глазами и закоммитьте."
