// phase50-frontB-main.test.cjs — фаза 50, фронт B (main/IPC/freshness/trial).
// Buyer #39: скелет загрузки 60 с, шапки нет, [freshness] poll failure
// trial-expired каждую секунду. Класс: первый broadcast мог потеряться
// до загрузки renderer, а повторный тот же отказ broadcast не повторял
// (changed=false) и спамил лог/опрос каждую секунду; бросок getState
// превращался IPC-обёрткой в envelope {ok:false} вместо состояния.
// SEEDED=1 — демонстрационный красный прогон (старое поведение).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
const Fresh = require('../freshness230.js');
const SEEDED = process.env.SEEDED === '1';
const now = Date.parse('2026-12-18T05:11:00+01:00');

test('freshness: повторный trial-expired внутри backoff подавлен, не спам', () => {
  const first = Fresh.pollTickAction(
    { ok: false, reason: 'trial-expired' },
    { now, intervalMs: 1000, failureCount: 0 },
  );
  assert.equal(first.record.reason, 'trial-expired');
  assert.ok(first.retryDelayMs >= 5000, 'userFixable отказ получает backoff, а не null');
  const second = Fresh.pollTickAction(
    { ok: false, reason: 'trial-expired' },
    {
      now: now + 1000,
      intervalMs: 1000,
      failureCount: 1,
      prevReason: 'trial-expired',
      prevAt: now,
    },
  );
  if (SEEDED) {
    // Старый дефект: каждая секунда — новый record (лог+broadcast-кандидат).
    assert.equal(second.record.reason, 'trial-expired');
    assert.equal(second.suppress, undefined);
    return;
  }
  assert.equal(second.record, null);
  assert.equal(second.suppress, true);
  assert.ok(second.retryDelayMs >= 5000);
  // После окна backoff перепроверка снова записывается (trial могли включить).
  const later = Fresh.pollTickAction(
    { ok: false, reason: 'trial-expired' },
    {
      now: now + 61000,
      intervalMs: 1000,
      failureCount: 5,
      prevReason: 'trial-expired',
      prevAt: now,
    },
  );
  assert.equal(later.record.reason, 'trial-expired');
  // Смена причины не подавляется.
  const changed = Fresh.pollTickAction(
    { ok: false, reason: 'no-account' },
    {
      now: now + 1000,
      intervalMs: 1000,
      failureCount: 1,
      prevReason: 'trial-expired',
      prevAt: now,
    },
  );
  assert.equal(changed.record.reason, 'no-account');
  // Успех по-прежнему гасит отказ.
  assert.equal(
    Fresh.pollTickAction({ ok: true }, { now, intervalMs: 1000, failureCount: 3 }).clear,
    true,
  );
});

test('main: broadcast после загрузки окна гарантирован (did-finish-load)', () => {
  assert.match(main, /did-finish-load'[^)]*\)\s*=>\s*\{[^}]*broadcast\(\)/s);
});

test('main: get-state при броске getState отвечает честным минимальным состоянием', () => {
  assert.match(main, /function fallbackState230\(/);
  assert.match(main, /ipcMain\.handle\('get-state'[\s\S]{0,2500}fallbackState230/);
  assert.match(main, /stateError/);
});

test('main: broadcast при броске getState не молчит, а шлёт fallback', () => {
  const i = main.indexOf('function broadcast()');
  const body = main.slice(i, i + 2500);
  assert.match(body, /fallbackState230/);
  assert.doesNotMatch(body, /getState failed[^\n]*return;/);
});

test('main: sendPush не роняет вызывающего на неклонебельном payload', () => {
  const i = main.indexOf('function sendPush(');
  const body = main.slice(i, i + 1200);
  assert.match(body, /try \{[^}]*webContents\.send/);
  assert.match(body, /pushRejectRuntime\.count \+= 1/);
});

test('main: автотик не дёргает опрос каждую секунду при userFixable отказе', () => {
  assert.match(main, /pollFailure\.nextCheckAt/);
  assert.match(main, /notePollTickResult[\s\S]{0,900}nextCheckAt/);
  // Лог poll failure — только при смене причины, не каждую секунду.
  const i = main.indexOf('function notePollTickResult(');
  const body = main.slice(i, i + 1500);
  assert.match(body, /if \(changed\) \{?[^}]*console\.log\('\[freshness\] poll failure/);
});
