'use strict';
/* channel-stop-guard232.test.cjs — детектор P2 QC 22 Dec 2026 11:39 CET:
 * устаревший запрос остановки 2.3.1 при канале 2.3.2 не должен ничего
 * останавливать; запрос текущей версии проходит; правка файла workflow
 * раздачу не запускает. Seeded-мутации обязаны краснеть поименно.
 * Запуск: node --test tools/channel-stop-guard232.test.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..');
const ROOT = path.join(SRC, '..');
const G = require('./channel-stop-guard232.cjs');

const LATEST_232 = 'version: 2.3.2\nstagingPercentage: 100\n';
const REQ_231 = 'version: 2.3.1\nreason: owner order 2026-12-22\n';
const REQ_232 = 'version: 2.3.2\nreason: owner order, аварийная остановка\n';

test('запрос чужой версии при канале 2.3.2 — поименный отказ', () => {
  const d = G.decideStop(REQ_231, LATEST_232);
  assert.equal(d.action, 'refuse');
  assert.match(d.message, /2\.3\.1/);
  assert.match(d.message, /2\.3\.2/);
  assert.match(d.message, /не остановлена/);
});

test('legacy-запрос 2.3.1 при канале 2.3.2 — тоже отказ, не пропуск', () => {
  const d = G.decideStop('stop rollout 2.3.1, owner order 2026-12-22\n', LATEST_232);
  assert.equal(d.action, 'refuse');
  assert.match(d.message, /2\.3\.1/);
});

test('запрос текущей версии проходит к остановке', () => {
  const d = G.decideStop(REQ_232, LATEST_232);
  assert.equal(d.action, 'stop');
  assert.match(d.message, /причина/);
});

test('исполненный запрос — поименный no-op, канал не трогаем', () => {
  const d = G.decideStop(REQ_231 + 'status: executed\n', LATEST_232);
  assert.equal(d.action, 'noop');
  assert.match(d.message, /уже исполнен/);
});

test('запрос без версии или без причины — отказ поименно', () => {
  assert.equal(G.decideStop('reason: просто так\n', LATEST_232).action, 'refuse');
  assert.match(G.decideStop('reason: просто так\n', LATEST_232).message, /нет версии/);
  assert.equal(G.decideStop('version: 2.3.2\n', LATEST_232).action, 'refuse');
  assert.match(G.decideStop('version: 2.3.2\n', LATEST_232).message, /нет причины/);
  assert.equal(G.decideStop(REQ_232, 'stagingPercentage: 100\n').action, 'refuse');
});

test('workflow: страж перед остановкой, запуска по правке workflow нет', () => {
  const wfPath = path.join(ROOT, '.github', 'workflows', 'channel-stop.yml');
  if (!fs.existsSync(wfPath)) {
    /* Настольное дерево: workflow живёт в зеркале канала. */
    return;
  }
  const wf = fs.readFileSync(wfPath, 'utf8');
  assert.match(wf, /channel-stop-guard232\.cjs/, 'workflow обязан кликать страж запроса');
  assert.doesNotMatch(
    wf,
    /paths:[\s\S]*?channel-stop\.yml/,
    'правка файла workflow не должна запускать остановку',
  );
  const guardAt = wf.indexOf('run: node src/tools/channel-stop-guard232.cjs');
  const stopAt = wf.indexOf('name: Set stagingPercentage 0');
  assert.ok(guardAt > 0 && stopAt > guardAt, 'страж обязан стоять до шага остановки');
  assert.match(wf, /if: steps\.guard\.outputs\.stop == 'true'/, 'шаги остановки гейтятся стражем');
});

test('дубли полей запроса — поименный отказ, не первое вхождение', () => {
  /* QC 22 Dec 2026 12:33 CET, P3: «executed», затем «pending» раньше
   * давало тихий пропуск остановки при зелёном workflow. */
  const execThenPending = G.decideStop(REQ_232 + 'status: executed\nstatus: pending\n', LATEST_232);
  assert.equal(execThenPending.action, 'refuse');
  assert.match(execThenPending.message, /дублируются поля status/);
  const pendingThenExec = G.decideStop(REQ_232 + 'status: pending\nstatus: executed\n', LATEST_232);
  assert.equal(pendingThenExec.action, 'refuse');
  assert.match(pendingThenExec.message, /дублируются поля status/);
  const dupVersion = G.decideStop(
    'version: 2.3.1\nversion: 2.3.2\nreason: owner order\n',
    LATEST_232,
  );
  assert.equal(dupVersion.action, 'refuse');
  assert.match(dupVersion.message, /дублируются поля version/);
  const dupReason = G.decideStop('version: 2.3.2\nreason: первая\nreason: вторая\n', LATEST_232);
  assert.equal(dupReason.action, 'refuse');
  assert.match(dupReason.message, /дублируются поля reason/);
  assert.deepEqual(G.parseStopRequest(REQ_232).duplicates, []);
});

test('seeded: страж без проверки дублей краснеет на дубле статуса', () => {
  /* Мутация: первое вхождение статуса решает — детектор обязан поймать. */
  const mutated = (req, _latest) => {
    const r = G.parseStopRequest(req);
    return r.status === 'executed' ? { action: 'noop' } : { action: 'stop' };
  };
  const dup = REQ_232 + 'status: executed\nstatus: pending\n';
  assert.equal(mutated(dup, LATEST_232).action, 'noop', 'мутация молча пропускает остановку');
  assert.equal(G.decideStop(dup, LATEST_232).action, 'refuse', 'настоящий страж отклоняет дубль');
});

test('seeded: страж без сверки версии краснеет на чужом запросе', () => {
  /* Мутация: решение без сверки версий — детектор обязан её поймать. */
  const mutated = (req, _latest) => {
    const r = G.parseStopRequest(req);
    return r.version ? { action: 'stop' } : { action: 'refuse' };
  };
  assert.equal(mutated(REQ_231, LATEST_232).action, 'stop', 'мутация пропускает чужую версию');
  assert.equal(
    G.decideStop(REQ_231, LATEST_232).action,
    'refuse',
    'настоящий страж чужую версию отклоняет',
  );
});
