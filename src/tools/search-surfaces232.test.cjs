// Детектор П22SRCH232: центральный страж смены владельца гасит все
// тринадцать поисковых и модальных поверхностей одним каноном
// clearSearchSurfaces232 на всех путях смены, очистки и broadcast;
// обработчики дубли списка не держат. Свежий store не нужен: проба
// статическая по рендереру exe, зеркала и web.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const SRC = path.join(__dirname, '..');
const MIRROR = path.join(SRC, '..', '..', 'blitz-stats-release-2.2.4', 'releases-repo', 'src');
const WEB = [
  path.join(SRC, '..', '..', 'blitz-stats-web'),
  path.join(SRC, '..', '..', '..', 'blitz-stats-web'),
].find((d) => fs.existsSync(path.join(d, 'index.html')));

const seg = (src, from, to) => {
  const a = src.indexOf(from);
  const b = src.indexOf(to, a + 1);
  assert.ok(a >= 0 && b > a, 'сегмент не найден: ' + from);
  return src.slice(a, b);
};
const EXE_NEED = [
  'cmpTanksResult = null',
  'cmpResult = null',
  'cmpSearchResults = null',
  'duoSearchResults = null',
  'mainSearchState = null',
  'mainClanMembersState = null',
  'lastClanMembersMain = null',
  'welcomePlayerState = null',
  'welcomeClanState = null',
  'lastClanMembersWelcome = null',
  'clanPreviewWelcome = null',
  'searchFieldState = {}',
  'closeSmartModal()',
  "nextSearchSeq('main')",
  "nextSearchSeq('clan-members-welcome')",
  "nextSearchSeq('preview')",
];
const WEB_NEED = [
  'cmpTanksResultWeb = null',
  'cmpResult = null',
  'cmpSearchResults = null',
  'duoSearchResults = null',
  'mainSearchState = null',
  'mainClanMembersState = null',
  'welcomePlayerState = null',
  'welcomeClanState = null',
  'clanPreview = null',
  'searchFieldState = {}',
  "nextSearchSeqWeb('main')",
  "nextSearchSeqWeb('clan-members-welcome')",
  "nextSearchSeqWeb('preview')",
];
const check = (s, need) => need.every((x) => s.includes(x));

function checkTree(name, html, need) {
  const canon = seg(html, 'function clearSearchSurfaces232()', '\n}\n');
  assert.ok(check(canon, need), name + ': канон неполон');
  for (const x of need)
    assert.strictEqual(check(canon.replace(x, ''), need), false, name + ' seeded ' + x);
  const guard = seg(html, 'function vehResetForAccount(state)', '\n}\n');
  assert.ok(guard.includes('clearSearchSurfaces232()'), name + ': страж не зовёт канон');
  assert.strictEqual(
    guard.replace('clearSearchSurfaces232()', '').includes('clearSearchSurfaces232()'),
    false,
    name + ' seeded страж',
  );
  return canon;
}

test('П22SRCH232 exe и зеркало: канон тринадцати поверхностей, страж зовёт его', (t) => {
  const exe = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  checkTree('exe', exe, EXE_NEED);
  const mirrorFile = path.join(MIRROR, 'renderer', 'index.html');
  if (!fs.existsSync(mirrorFile)) {
    t.skip('зеркало не найдено рядом — сверка только локально');
    return;
  }
  checkTree('mirror', fs.readFileSync(mirrorFile, 'utf8'), EXE_NEED);
});

test('П22SRCH232 web: тот же канон поверхностями web, страж зовёт его', (t) => {
  if (!WEB) {
    t.skip('второе дерево не найдено рядом (blitz-stats-web) — сверка только локально');
    return;
  }
  checkTree('web', fs.readFileSync(path.join(WEB, 'index.html'), 'utf8'), WEB_NEED);
});

test('П22SRCH232 обработчики смены аккаунта зовут канон, дублей списка нет', () => {
  const exe = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  // старые дубли поименно: выбор/чип/вход/очистка больше не держат список
  for (const dup of [
    'if(r.ok){ cmpResult=null; cmpSearchResults=null; duoSearchResults=null; cmpTanksResult=null; cmpTankA=null; cmpTankB=null; mainSearchState=null; mainClanMembersState=null; }',
    'cmpResult=null; cmpSearchResults=null; duoSearchResults=null; cmpTanksResult=null; cmpTankA=null; cmpTankB=null; // BM06',
    'cmpResult=null; cmpTanksResult=null; cmpSearchResults=null; duoSearchResults=null; cmpTankA=null; cmpTankB=null; // П23BV-GO02: экран входа',
    'if(r.ok){ cmpResult=null; cmpSearchResults=null; duoSearchResults=null; cmpTanksResult=null; cmpTankA=null; cmpTankB=null; load(); }',
  ]) {
    assert.ok(!exe.includes(dup), 'дубль обработчика остался: ' + dup.slice(0, 60));
  }
  const calls = exe.split('clearSearchSurfaces232()').length - 1;
  assert.ok(calls >= 6, 'вызовов канона мало: ' + calls);
});
