// renderer-inline-ratchet.cjs — С13 (2.3.0), безопасная часть.
// Полная esbuild-миграция renderer (чанки вместо inline, HMR dev) —
// отдельный пакет с откатом по самой очереди: релизный путь здесь
// НЕ трогаем. Что делаем сейчас: ратчет inline-кода renderer/
// index.html (замер 13 Dec: 1 inline-блок 811 679 байт, 42 внешних
// скрипта) — inline не растёт, новый код идёт внешними модулями под
// линт; инвентарь внешних скриптов печатается для будущей миграции.
// Потолок опускается по мере выноса inline в модули.
// Запуск: node tools/renderer-inline-ratchet.cjs [--check]
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const CEILING_INLINE_BYTES = 1562650; // 22 Dec 2026 ремонт гейта Ф55E: ранний inline-блок (2453 байта) вынесен в renderer/early230.js, inline 1565103->1562650, потолок снижен 1563213->1562650 до факта, дальше только вниз; фаза 53 фронт B, 18 Dec 2026: потолок снижен 1563564->1563213 до факта (ui/layout ремонт + ужатие комментариев), дальше только вниз // замер 17 Dec 2026, фаза 32, решение владельца: факт замороженного дерева (2 блока, 53 внешних скрипта), дальше только вниз; фаза 43 фронт D, 18 Dec 2026: факт 1563927 после sweep фронта A ужат заменами Number(x) на +x в index.html (-182 байта), потолок снижен 1563922->1563745 до факта

function inventory(html) {
  const s = String(html || '');
  let inlineBytes = 0;
  let inlineBlocks = 0;
  for (const m of s.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    inlineBytes += Buffer.byteLength(m[1], 'utf8');
    inlineBlocks++;
  }
  const external = [...s.matchAll(/<script[^>]*\bsrc="([^"]+)"/gi)].map((m) => m[1]);
  return { htmlBytes: Buffer.byteLength(s, 'utf8'), inlineBytes, inlineBlocks, external };
}

if (require.main === module) {
  const file = path.join(__dirname, '..', 'renderer', 'index.html');
  const inv = inventory(fs.readFileSync(file, 'utf8'));
  console.log(
    'renderer/index.html: ' +
      inv.htmlBytes +
      ' байт, inline-блоков ' +
      inv.inlineBlocks +
      ' (' +
      inv.inlineBytes +
      ' байт, потолок ' +
      CEILING_INLINE_BYTES +
      '), внешних скриптов ' +
      inv.external.length,
  );
  if (inv.inlineBytes > CEILING_INLINE_BYTES) {
    console.error(
      '::error::inline-код renderer вырос ' +
        CEILING_INLINE_BYTES +
        ' -> ' +
        inv.inlineBytes +
        ': новый код — внешним модулем (С13), не в inline',
    );
    process.exit(1);
  }
}

module.exports = { inventory, CEILING_INLINE_BYTES };
