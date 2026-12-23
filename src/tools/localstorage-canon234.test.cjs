// localstorage-canon234.test.cjs — П23LS234 (QC 22:04): канон ключей
// localStorage интерфейса поименно; антиспам тренера и метка звука
// гасятся при смене аккаунта.
'use strict';
const test = require('./neighbour-test230.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CANON = new Set([
  'blitz-ideas-lang-v1',
  'blitz-mixer-today-v1',
  'blitz-quiz-state-v1',
  'blitzCoachNotify229',
  'blitzMainTab',
  'blitzPendingDeepLinkTab',
  'blitzPrevDarkUiTheme',
  'blitzSoundSeen:',
  'blitzSoundSeen:battle',
  'blitzSpecsSnapshot230',
  'blitzTankFilter229',
  'blitzTourDone',
  'blitzUiZoom',
  'blitzUpdateDismissedVersion',
  'blitzVehQuery230',
  'blitzVehSort230',
]);

test('П23LS234: ключи localStorage в каноне, тренер/звук гасятся', () => {
  const root = path.join(__dirname, '..');
  const files = [path.join(root, 'renderer', 'index.html')];
  for (const f of fs.readdirSync(path.join(root, 'renderer'))) {
    if (f.endsWith('.js')) files.push(path.join(root, 'renderer', f));
  }
  const found = new Set();
  let html = '';
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    if (file.endsWith('index.html')) html = src;
    for (const m of src.matchAll(/localStorage\.(?:getItem|setItem|removeItem)\('([^']+)'/g)) {
      found.add(m[1]);
    }
  }
  for (const key of found) {
    assert.ok(CANON.has(key), `ключ localStorage вне канона поименно: ${key}`);
  }
  assert.ok(
    html.includes("localStorage.removeItem('blitzCoachNotify229')"),
    'антиспам тренера гасится при смене аккаунта',
  );
  assert.ok(
    html.includes("localStorage.removeItem('blitzSoundSeen:battle')"),
    'метка звука боя гасится при смене аккаунта',
  );
});
