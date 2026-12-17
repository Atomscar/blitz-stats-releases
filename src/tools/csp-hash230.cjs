// csp-hash230.cjs — П25CQ-PZ06: CSP script-src без unsafe-inline в
// renderer/index.html и renderer/toast.html: inline-скрипты покрыты
// sha256-хэшами. Любая правка inline без пересчёта ломает окно,
// поэтому проверка громкая:
//   node tools/csp-hash230.cjs          — проверить meta CSP
//   node tools/csp-hash230.cjs --write  — пересчитать хэши
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const FILES = ['renderer/index.html', 'renderer/toast.html'];

function inlineHashes(html) {
  const out = [];
  const re = /<script(?![^>]*\bsrc=)(?![^>]*ld\+json)[^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of String(html).matchAll(re)) {
    out.push('sha256-' + crypto.createHash('sha256').update(m[1], 'utf8').digest('base64'));
  }
  return out;
}
function processHtml(html, write) {
  const want =
    "script-src 'self'" +
    inlineHashes(html)
      .map((h) => " '" + h + "'")
      .join('');
  const got = (String(html).match(/script-src[^;]*/) || [''])[0];
  const ok = got === want;
  return { ok, text: write && !ok ? String(html).replace(/script-src[^;]*/, want) : html };
}
if (require.main === module) {
  const write = process.argv.includes('--write');
  let bad = 0;
  for (const f of FILES) {
    const file = path.join(ROOT, f);
    const { ok, text } = processHtml(fs.readFileSync(file, 'utf8'), write);
    if (!ok) {
      bad += 1;
      console.log(
        (write ? 'ОБНОВЛЕНО ' : 'FAIL ') +
          f +
          ': script-src устарел. Пересчёт: node tools/csp-hash230.cjs --write',
      );
      if (write) fs.writeFileSync(file, text);
    }
  }
  console.log(bad ? 'CSP hash: ' + bad + ' расхождений' : 'CSP hash: все хэши совпадают');
  process.exit(!write && bad ? 1 : 0);
}
module.exports = { inlineHashes, processHtml };
